import { Telegraf } from "telegraf";
import { prisma } from "../db/client";
import { handleIncomingMessage } from "../llm/handleMessage";
import { registrarMensagemAssistente } from "../llm/historico";
import { logEvento, logErro } from "../lib/logger";

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  throw new Error("TELEGRAM_BOT_TOKEN não configurado");
}

export const bot = new Telegraf(token);

const SAUDACAO_ONBOARDING =
  "Oi! Eu sou o Naka.ai, seu assistente financeiro pessoal. Me conta um gasto, um lembrete ou pergunte seu saldo que eu te ajudo.";

// Mensagem de erro dedicada — nenhum catch deve responder com a saudação de
// onboarding. Foi exatamente isso que quebrou o teste com o cliente real
// (SPEC-001, P5): um "Sim" sem contexto acabou caindo num fallback genérico
// que reenviava a saudação inicial.
const MENSAGEM_ERRO_GENERICA = "Tive um problema para processar isso agora. Pode repetir?";

/**
 * A saudação de onboarding só pode ser enviada por aqui — uma única vez por
 * usuário, seja via /start ou no primeiro contato por texto livre (sem
 * /start). Nunca deve ser usada como fallback de erro (SPEC-001, 5.3.1).
 */
async function garantirOnboarding(chatId: string, nome?: string) {
  const usuario = await prisma.usuario.upsert({
    where: { chatId },
    update: {},
    create: { chatId, nome },
  });

  if (!usuario.onboardingEnviado) {
    await bot.telegram.sendMessage(chatId, SAUDACAO_ONBOARDING);
    await registrarMensagemAssistente(usuario.id, chatId, SAUDACAO_ONBOARDING);
    await prisma.usuario.update({ where: { id: usuario.id }, data: { onboardingEnviado: true } });
  }

  return usuario;
}

// /start é intencionalmente silencioso — o cliente prefere ir direto pra
// conversa sobre as despesas dele, sem mensagem de boas-vindas. Ainda assim
// marcamos onboarding_enviado aqui para que o primeiro texto livre depois do
// /start também não dispare a saudação (ela só aparece se o usuário começar
// a conversa direto por texto, sem nunca ter usado /start).
bot.start(async (ctx) => {
  const chatId = String(ctx.chat.id);
  const nome = ctx.from?.first_name;

  await prisma.usuario.upsert({
    where: { chatId },
    update: { onboardingEnviado: true },
    create: { chatId, nome, onboardingEnviado: true },
  });
});

bot.on("text", async (ctx) => {
  const chatId = String(ctx.chat.id);
  const texto = ctx.message.text;
  const updateId = ctx.update.update_id;

  const usuario = await garantirOnboarding(chatId, ctx.from?.first_name);

  // A mensagem do usuário é gravada dentro de handleIncomingMessage, junto
  // com o resto do turno (SPEC-001, 5.1) — não duplicar aqui.
  logEvento("update_recebido", { updateId, chatId, texto });

  try {
    const resposta = await handleIncomingMessage(chatId, texto, ctx.from?.first_name, updateId);
    await enviarMensagem(chatId, resposta);
  } catch (err) {
    logErro("update_falhou", err, { updateId, chatId, texto });
    try {
      await enviarMensagem(chatId, MENSAGEM_ERRO_GENERICA);
      await registrarMensagemAssistente(usuario.id, chatId, MENSAGEM_ERRO_GENERICA);
    } catch (errSecundario) {
      logErro("update_falhou_ao_notificar_erro", errSecundario, { updateId, chatId });
    }
  }
});

/**
 * Envia uma mensagem para o usuário no Telegram. Não grava em mensagens_log —
 * quem chama fora do fluxo de handleIncomingMessage (ex: jobs proativos) é
 * responsável por registrar via registrarMensagemAssistente, se quiser que a
 * mensagem entre no histórico conversacional.
 */
export async function enviarMensagem(chatId: string, texto: string): Promise<void> {
  await bot.telegram.sendMessage(chatId, texto);
}
