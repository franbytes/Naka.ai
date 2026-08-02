import type Groq from "groq-sdk";
import { groq, GROQ_MODEL } from "./client";
import { tools } from "./tools";
import { executeFunction } from "../functions";
import { prisma } from "../db/client";

function montarSystemPrompt(): string {
  const formatar = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

  const hoje = new Date();
  const amanha = new Date(hoje);
  amanha.setDate(amanha.getDate() + 1);

  // Datas de "hoje" e "amanhã" já calculadas em código — o modelo não é
  // confiável para fazer essa aritmética sozinho (já errou por até 1 semana).
  return `Você é o Naka.ai, uma assistente financeira pessoal que conversa com o usuário via Telegram.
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
explique o problema e pergunte o que o usuário quis dizer.`;
}

const MAX_TOOL_ROUNDS = 5;

export async function handleIncomingMessage(chatId: string, texto: string, nome?: string): Promise<string> {
  const usuario = await prisma.usuario.upsert({
    where: { chatId },
    update: {},
    create: { chatId, nome },
  });

  const messages: Groq.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: montarSystemPrompt() },
    { role: "user", content: texto },
  ];

  let algumaAcaoExecutada = false;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const completion = await criarCompletion(messages);

    if (!completion) {
      // A Groq falha de forma não-determinística ao gerar uma tool call
      // (400 tool_use_failed) mesmo após retry. Se alguma ação já foi
      // executada em uma rodada anterior, avisamos isso em vez de dar a
      // entender que nada aconteceu.
      return algumaAcaoExecutada
        ? "Já registrei o que consegui entender até aqui, mas tive um problema para concluir o restante. Pode conferir e me avisar se faltou algo?"
        : "Desculpe, não consegui entender essa mensagem. Pode tentar de outro jeito?";
    }

    const choice = completion.choices[0];
    const message = choice.message;

    const toolCalls = message.tool_calls ?? [];

    if (toolCalls.length === 0) {
      const texto = limparRespostaTexto(message.content);
      return texto || "Ok!";
    }

    messages.push(message);
    algumaAcaoExecutada = true;

    // Modelos open-source às vezes emitem a mesma tool call duplicada na
    // mesma resposta — evita executar a ação (ex: criar lembrete) mais de
    // uma vez, mas ainda responde a todos os tool_call_id exigidos pela API.
    const resultadosPorAssinatura = new Map<string, string>();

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

      const assinatura = `${call.function.name}:${call.function.arguments}`;
      let result = resultadosPorAssinatura.get(assinatura);
      if (result === undefined) {
        result = await executeFunction(call.function.name, input, usuario.id);
        resultadosPorAssinatura.set(assinatura, result);
      }

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result,
      });
    }
  }

  return "Desculpe, não consegui concluir sua solicitação agora. Pode tentar de novo?";
}

/**
 * Chama a Groq com uma tentativa extra: a API às vezes rejeita a requisição
 * com 400 tool_use_failed de forma não-determinística (o modelo gera uma
 * chamada de função malformada) — na prática, repetir a mesma requisição
 * costuma resolver. Retorna null se as duas tentativas falharem.
 */
async function criarCompletion(
  messages: Groq.Chat.Completions.ChatCompletionMessageParam[],
): Promise<Groq.Chat.Completions.ChatCompletion | null> {
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try {
      return await groq.chat.completions.create({ model: GROQ_MODEL, messages, tools });
    } catch (err) {
      console.error(`Erro ao chamar a LLM (tentativa ${tentativa}/2):`, err);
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
