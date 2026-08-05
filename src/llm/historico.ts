import type Groq from "groq-sdk";
import type { MensagemLog, Prisma } from "@prisma/client";
import { prisma } from "../db/client";
import { groq, GROQ_MODEL } from "./client";

type ChatMessage = Groq.Chat.Completions.ChatCompletionMessageParam;
type ToolCall = Groq.Chat.Completions.ChatCompletionMessageToolCall;

const TAMANHO_JANELA = 20;
const LIMITE_COMPACTACAO = 40;
// Margem de busca acima da janela de 20 — precisa ser grande o suficiente
// para sempre conseguir recuar até o assistant(tool_calls) correspondente
// quando o corte cair no meio de um par (SPEC-001, 5.1 — regra de integridade).
const BUSCA_BRUTA = 60;

export async function registrarMensagemUsuario(usuarioId: string, chatId: string, texto: string): Promise<void> {
  await prisma.mensagemLog.create({
    data: { usuarioId, chatId, papel: "USUARIO", conteudo: texto },
  });
}

export async function registrarMensagemAssistente(
  usuarioId: string,
  chatId: string,
  conteudo: string | null,
  toolCalls?: ToolCall[],
): Promise<void> {
  await prisma.mensagemLog.create({
    data: {
      usuarioId,
      chatId,
      papel: "ASSISTENTE",
      conteudo,
      ferramentasChamadas:
        toolCalls && toolCalls.length > 0 ? (toolCalls as unknown as Prisma.InputJsonValue) : undefined,
    },
  });
}

export async function registrarMensagemFerramenta(
  usuarioId: string,
  chatId: string,
  toolCallId: string,
  nomeFerramenta: string,
  resultado: string,
): Promise<void> {
  await prisma.mensagemLog.create({
    data: {
      usuarioId,
      chatId,
      papel: "FERRAMENTA",
      conteudo: resultado,
      ferramentaChamadaId: toolCallId,
      nomeFerramenta,
    },
  });
}

/**
 * Carrega as últimas mensagens do usuário no formato esperado pela Groq.
 * Nunca retorna uma janela que comece com uma resposta de ferramenta órfã —
 * se o corte de 20 cair no meio de um par assistant(tool_calls)/tool, recua
 * até o assistant correspondente (SPEC-001, 5.1).
 */
export async function carregarHistorico(usuarioId: string): Promise<ChatMessage[]> {
  const linhas = await prisma.mensagemLog.findMany({
    where: { usuarioId },
    orderBy: { criadoEm: "desc" },
    take: BUSCA_BRUTA,
  });
  linhas.reverse();

  let inicio = Math.max(0, linhas.length - TAMANHO_JANELA);
  while (inicio > 0 && linhas[inicio].papel === "FERRAMENTA") {
    inicio--;
  }

  return linhas.slice(inicio).map(paraChatMessage);
}

function paraChatMessage(linha: MensagemLog): ChatMessage {
  if (linha.papel === "USUARIO") {
    return { role: "user", content: linha.conteudo ?? "" };
  }

  if (linha.papel === "FERRAMENTA") {
    return {
      role: "tool",
      tool_call_id: linha.ferramentaChamadaId ?? "",
      content: linha.conteudo ?? "",
    };
  }

  const toolCalls = linha.ferramentasChamadas as unknown as ToolCall[] | null;
  if (toolCalls && toolCalls.length > 0) {
    return { role: "assistant", content: linha.conteudo, tool_calls: toolCalls };
  }
  return { role: "assistant", content: linha.conteudo ?? "" };
}

/**
 * Acima de 40 mensagens cruas, resume as mais antigas (mantendo só as 20
 * últimas) num resumo rolante guardado em `usuarios.resumo_conversa`. Falha
 * de forma silenciosa (loga e tenta de novo no próximo turno) — compactação
 * não pode derrubar o fluxo principal de resposta ao usuário.
 */
export async function compactarHistoricoSeNecessario(usuarioId: string): Promise<void> {
  const total = await prisma.mensagemLog.count({ where: { usuarioId } });
  if (total <= LIMITE_COMPACTACAO) return;

  const antigas = await prisma.mensagemLog.findMany({
    where: { usuarioId },
    orderBy: { criadoEm: "asc" },
    take: total - TAMANHO_JANELA,
  });
  if (antigas.length === 0) return;

  const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId } });

  const transcricao = antigas
    .map((m) => `${m.papel}: ${m.conteudo ?? `[chamou ${m.nomeFerramenta ?? "ferramenta"}]`}`)
    .join("\n");

  const prompt = [
    "Resuma a conversa abaixo em até 5 frases curtas, preservando fatos e decisões",
    "relevantes (valores, categorias, definições que o usuário deu para termos próprios).",
    usuario?.resumoConversa ? `Resumo anterior: ${usuario.resumoConversa}` : "",
    "Conversa:",
    transcricao,
  ]
    .filter(Boolean)
    .join("\n");

  let resumo: string;
  try {
    const completion = await groq.chat.completions.create({
      model: GROQ_MODEL,
      messages: [{ role: "user", content: prompt }],
    });
    resumo = completion.choices[0]?.message?.content?.trim() || usuario?.resumoConversa || "";
  } catch (err) {
    console.error("Erro ao gerar resumo da conversa:", err);
    return;
  }

  await prisma.$transaction([
    prisma.usuario.update({ where: { id: usuarioId }, data: { resumoConversa: resumo } }),
    prisma.mensagemLog.deleteMany({ where: { id: { in: antigas.map((m) => m.id) } } }),
  ]);
}
