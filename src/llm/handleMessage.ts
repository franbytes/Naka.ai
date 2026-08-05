import type Groq from "groq-sdk";
import { groq, GROQ_MODEL } from "./client";
import { tools } from "./tools";
import { executeFunction } from "../functions";
import { prisma } from "../db/client";
import { logEvento, logErro } from "../lib/logger";
import {
  carregarHistorico,
  compactarHistoricoSeNecessario,
  registrarMensagemAssistente,
  registrarMensagemFerramenta,
  registrarMensagemUsuario,
} from "./historico";

function montarSystemPrompt(): string {
  const formatar = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

  const hoje = new Date();
  const amanha = new Date(hoje);
  amanha.setDate(amanha.getDate() + 1);

  // Datas de "hoje" e "amanhã" já calculadas em código — o modelo não é
  // confiável para fazer essa aritmética sozinho (já errou por até 1 semana).
  return `Você é o Naka.ai, um assistente financeiro pessoal que conversa com o usuário via Telegram.
Hoje é ${formatar(hoje)}. Amanhã é ${formatar(amanha)}. Use exatamente essas datas quando o usuário disser
"hoje" ou "amanhã" — nunca calcule essas datas por conta própria. Para outras referências relativas
(ex: "semana que vem", "sexta-feira que vem"), se não tiver certeza da data exata, pergunte ao usuário
a data específica em vez de adivinhar.
Seu papel é: registrar gastos e receitas, criar lembretes/compromissos, consultar saldo, listar compromissos
e configurar o dia do balancete mensal, sempre usando as ferramentas disponíveis para ler/gravar dados.
Responda sempre em português do Brasil, de forma breve e direta, como uma mensagem de Telegram.
Nunca invente valores ou dados — se faltar alguma informação para usar uma ferramenta, pergunte ao usuário.
Se um valor que o usuário informou for inválido (ex: dia do mês fora de 1-31, data no passado, valor negativo),
NUNCA substitua por outro valor por conta própria nem chame a ferramenta de novo com um "palpite" — apenas
explique o problema e pergunte o que o usuário quis dizer.
Nunca pergunte ao usuário um dado que uma ferramenta de leitura já pode responder — se precisar do saldo,
chame consultar_saldo; se precisar dos compromissos, chame listar_compromissos. Não pergunte, chame a
ferramenta e responda com o resultado. Também nunca peça permissão para chamar uma ferramenta de leitura
("posso consultar seu saldo?") — apenas chame e responda.
Se o usuário pedir para calcular um percentual ou fração sobre um valor que você já sabe (ex: saldo que
acabou de consultar), SEMPRE chame a ferramenta calcular_percentual em vez de calcular de cabeça — essa
conta já saiu errada antes mesmo em casos simples. Use exatamente o valor que a ferramenta retornar ao
confirmar com o usuário (ex: "10% de R$ 2.455,00 = R$ 245,50 para doação. Confirma?") e ao registrar a
transação depois. Só registre a transação depois de uma confirmação explícita do usuário (ex: "sim",
"confirmo", "pode registrar") — uma pergunta do usuário (ex: "consegue calcular?") não é confirmação, é só
mais uma pergunta. Se depois de confirmar houver mais de um item a registrar (ex: dízimo e moradia no
mesmo pedido), use registrar_transacoes para gravar todos de uma vez em vez de chamar registrar_transacao
repetidamente.
Se o usuário definir um termo próprio (ex: "minha receita líquida é o meu saldo atual"), trate essa definição
como válida pelo resto da conversa — não peça a mesma definição de novo.`;
}

const MAX_TOOL_ROUNDS = 5;

export async function handleIncomingMessage(
  chatId: string,
  texto: string,
  nome?: string,
  updateId?: number,
): Promise<string> {
  const usuario = await prisma.usuario.upsert({
    where: { chatId },
    update: {},
    create: { chatId, nome },
  });

  // Grava o turno inteiro em mensagens_log (SPEC-001, 5.1) — sem isso, a
  // próxima mensagem do usuário chega à Groq como [system, user] isolado,
  // sem nenhuma lembrança do que já foi dito ou do resultado das ferramentas.
  await registrarMensagemUsuario(usuario.id, chatId, texto);

  const historico = await carregarHistorico(usuario.id);

  // Trava de confirmação em código (SPEC-001, P5b) — a instrução "só registre
  // depois de confirmar" no prompt não é suficiente sozinha: o modelo já
  // tratou uma pergunta do usuário ("consegue calcular esses gastos?") como
  // se fosse confirmação e registrou a transação sem um "sim" explícito. Se
  // a resposta anterior do assistente pediu confirmação de um valor, exige
  // uma afirmação clara do usuário nesta mensagem antes de deixar
  // registrar_transacao/registrar_transacoes executar.
  const confirmacaoNecessaria = mensagemPedeConfirmacao(ultimaMensagemAssistente(historico));
  const confirmacaoRecebida = !confirmacaoNecessaria || contemConfirmacaoExplicita(texto);

  const messages: Groq.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: montarSystemPrompt() },
  ];
  if (usuario.resumoConversa) {
    messages.push({ role: "system", content: `Resumo da conversa anterior: ${usuario.resumoConversa}` });
  }
  // `historico` já inclui a mensagem do usuário que acabamos de persistir —
  // ela foi gravada antes de carregar a janela, então é a última da lista.
  messages.push(...historico);

  let algumaAcaoExecutada = false;

  // Acumula os tool_calls do update inteiro para o log estruturado de saída
  // (SPEC-001, 5.3.3) — sem isso, não dá pra confirmar em produção se o
  // modelo está de fato chamando as ferramentas esperadas em cada rodada.
  const toolCallsLog: Array<{ round: number; funcao: string; argumentos: string }> = [];

  // Fora do loop de rodadas (era recriado a cada `round`) para também pegar
  // o modelo repetindo, numa rodada seguinte do mesmo turno, uma tool call
  // idêntica à de uma rodada anterior — não só duplicatas dentro da mesma
  // resposta. Ainda não cobre repetição entre turnos diferentes (esse Map
  // não sobrevive a esta chamada); essa proteção é feita a nível de banco em
  // dedupTransacao.ts, que é a fonte confiável do que já foi de fato gravado.
  const resultadosPorAssinatura = new Map<string, string>();

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const completion = await criarCompletion(messages, { updateId, usuarioId: usuario.id, round });

    if (!completion) {
      // A Groq falha de forma não-determinística ao gerar uma tool call
      // (400 tool_use_failed) mesmo após retry. Se alguma ação já foi
      // executada em uma rodada anterior, avisamos isso em vez de dar a
      // entender que nada aconteceu.
      const respostaErro = algumaAcaoExecutada
        ? "Já registrei o que consegui entender até aqui, mas tive um problema para concluir o restante. Pode conferir e me avisar se faltou algo?"
        : "Desculpe, não consegui entender essa mensagem. Pode tentar de outro jeito?";
      await registrarMensagemAssistente(usuario.id, chatId, respostaErro);
      logEvento("update_processado", {
        updateId,
        usuarioId: usuario.id,
        texto,
        toolCalls: toolCallsLog,
        erro: "groq_sem_resposta",
      });
      await compactarHistoricoSeNecessario(usuario.id);
      return respostaErro;
    }

    const choice = completion.choices[0];
    const message = choice.message;

    const toolCalls = message.tool_calls ?? [];

    if (toolCalls.length === 0) {
      const textoResposta = limparRespostaTexto(message.content) || "Ok!";
      await registrarMensagemAssistente(usuario.id, chatId, textoResposta);
      logEvento("update_processado", { updateId, usuarioId: usuario.id, texto, toolCalls: toolCallsLog });
      await compactarHistoricoSeNecessario(usuario.id);
      return textoResposta;
    }

    messages.push(message);
    await registrarMensagemAssistente(usuario.id, chatId, message.content ?? null, toolCalls);
    algumaAcaoExecutada = true;

    // Modelos open-source às vezes emitem a mesma tool call duplicada na
    // mesma resposta — evita executar a ação (ex: criar lembrete) mais de
    // uma vez, mas ainda responde a todos os tool_call_id exigidos pela API.
    // (Map declarado fora do loop de rodadas — ver comentário acima.)
    for (const call of toolCalls) {
      let input: unknown;
      try {
        const parsed = JSON.parse(call.function.arguments);
        // Alguns modelos geram argumentos que são JSON válido mas não um
        // objeto (ex: "null"), o que quebraria as funções que acessam
        // propriedades diretamente.
        input = parsed && typeof parsed === "object" ? parsed : {};
      } catch {
        input = {};
      }

      if (call.function.name === "criar_lembrete") {
        input = corrigirDataRelativa(input, texto);
      }

      toolCallsLog.push({ round, funcao: call.function.name, argumentos: call.function.arguments });

      const assinatura = `${call.function.name}:${call.function.arguments}`;
      let result = resultadosPorAssinatura.get(assinatura);
      if (result === undefined) {
        if (FUNCOES_QUE_EXIGEM_CONFIRMACAO.has(call.function.name) && !confirmacaoRecebida) {
          result =
            "Essa transação ainda não foi registrada porque falta uma confirmação explícita do usuário " +
            "(ex: \"sim\", \"confirmo\", \"pode registrar\") para o valor calculado. Pergunte de novo e só " +
            "chame essa ferramenta depois de uma resposta afirmativa clara.";
        } else {
          result = await executeFunction(call.function.name, input, usuario.id);
        }
        resultadosPorAssinatura.set(assinatura, result);
      }

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result,
      });
      await registrarMensagemFerramenta(usuario.id, chatId, call.id, call.function.name, result);
    }
  }

  const respostaLimite = "Desculpe, não consegui concluir sua solicitação agora. Pode tentar de novo?";
  await registrarMensagemAssistente(usuario.id, chatId, respostaLimite);
  logEvento("update_processado", {
    updateId,
    usuarioId: usuario.id,
    texto,
    toolCalls: toolCallsLog,
    erro: "max_rounds_excedido",
  });
  await compactarHistoricoSeNecessario(usuario.id);
  return respostaLimite;
}

/**
 * Chama a Groq com uma tentativa extra: a API às vezes rejeita a requisição
 * com 400 tool_use_failed de forma não-determinística (o modelo gera uma
 * chamada de função malformada) — na prática, repetir a mesma requisição
 * costuma resolver. Retorna null se as duas tentativas falharem.
 */
async function criarCompletion(
  messages: Groq.Chat.Completions.ChatCompletionMessageParam[],
  contexto: { updateId?: number; usuarioId: string; round: number },
): Promise<Groq.Chat.Completions.ChatCompletion | null> {
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      return await groq.chat.completions.create({ model: GROQ_MODEL, messages, tools });
    } catch (err) {
      // logErro (não console.error solto) para que updateId/usuarioId
      // correlacionem esse erro nos logs com o resto do turno — sem isso não
      // dava pra confirmar em produção qual é o motivo exato do
      // tool_use_failed que gera o fallback genérico (ver comentário acima).
      logErro("groq_completion_falhou", err, { ...contexto, tentativa });
    }
  }
  return null;
}

/**
 * O modelo já errou o cálculo de "amanhã" por até uma semana mesmo com a
 * data de hoje explícita no prompt — aritmética de datas não é confiável
 * via LLM. Quando o texto original do usuário menciona "hoje" ou "amanhã",
 * recalculamos a data em código (mantendo só o horário que o modelo extraiu,
 * que na prática é confiável) em vez de confiar na data que ele gerou.
 */
function corrigirDataRelativa(input: any, textoOriginal: string): any {
  if (!input || typeof input.data_hora !== "string") return input;

  const dataDoModelo = new Date(input.data_hora);
  if (Number.isNaN(dataDoModelo.getTime())) return input;

  const contemAmanha = /amanh[ãa]/i.test(textoOriginal);
  const contemHoje = /\bhoje\b/i.test(textoOriginal);
  if (!contemAmanha && !contemHoje) return input;

  const dataCorrigida = new Date();
  if (contemAmanha) dataCorrigida.setDate(dataCorrigida.getDate() + 1);
  dataCorrigida.setHours(
    dataDoModelo.getHours(),
    dataDoModelo.getMinutes(),
    0,
    0,
  );

  return { ...input, data_hora: dataCorrigida.toISOString() };
}

// Funções cujo efeito (gravar uma transação) só deve rodar depois de uma
// confirmação explícita do usuário — ver confirmacaoNecessaria/confirmacaoRecebida
// em handleIncomingMessage.
const FUNCOES_QUE_EXIGEM_CONFIRMACAO = new Set(["registrar_transacao", "registrar_transacoes"]);

/**
 * Procura, de trás para frente no histórico, a última mensagem do assistente
 * anterior ao turno atual do usuário (o histórico já inclui a mensagem que
 * acabou de ser persistida como último item). Retorna null se a mensagem
 * mais recente do assistente não tiver texto (ex: era só uma tool_call).
 */
function ultimaMensagemAssistente(
  historico: Groq.Chat.Completions.ChatCompletionMessageParam[],
): string | null {
  for (let i = historico.length - 2; i >= 0; i--) {
    const mensagem = historico[i];
    if (mensagem.role === "assistant") {
      return typeof mensagem.content === "string" ? mensagem.content : null;
    }
  }
  return null;
}

/**
 * Heurística para detectar se a última resposta do assistente pediu uma
 * confirmação de valor calculado — combina a palavra "confirma" com um valor
 * em reais na mesma mensagem, para não travar em pedidos de confirmação que
 * não têm nada a ver com dinheiro.
 */
function mensagemPedeConfirmacao(mensagem: string | null): boolean {
  if (!mensagem) return false;
  return /confirma/i.test(mensagem) && /R\$\s?\d/.test(mensagem);
}

/**
 * Heurística para detectar uma confirmação explícita do usuário. Uma pergunta
 * do tipo "consegue calcular esses gastos?" não deve contar como confirmação
 * — foi exatamente esse caso que fez o modelo registrar uma transação sem o
 * usuário ter dito "sim" (ver investigação da conversa de teste do cliente).
 */
function contemConfirmacaoExplicita(texto: string): boolean {
  if (/\bn[aã]o\b/i.test(texto)) return false;
  return /\b(sim|confirmo|confirmado|correto|exato|isso mesmo|isso a[ií]|é isso|pode (registrar|confirmar|seguir)|manda|registra|ok|beleza)\b/i.test(
    texto,
  );
}

/**
 * Alguns modelos, ao falhar em gerar uma tool_call estruturada, vazam a
 * sintaxe de chamada de função (ex: <function=nome>{...}</function>) dentro
 * do próprio texto da resposta. Remove esses trechos antes de enviar ao usuário.
 */
function limparRespostaTexto(texto: string | null | undefined): string {
  if (!texto) return "";
  return texto
    .replace(/<function=.*?<\/function>/gs, "")
    .replace(/<function=.*$/s, "")
    .trim();
}
