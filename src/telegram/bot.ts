import { Telegraf } from "telegraf";
import { prisma } from "../db/client";
import { handleIncomingMessage } from "../llm/handleMessage";

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  throw new Error("TELEGRAM_BOT_TOKEN não configurado");
}

export const bot = new Telegraf(token);

bot.start(async (ctx) => {
  const chatId = String(ctx.chat.id);
  const nome = ctx.from?.first_name;

  await prisma.usuario.upsert({
    where: { chatId },
    update: {},
    create: { chatId, nome },
  });

  await ctx.reply(
    "Oi! Eu sou o Naka.ai, sua gestora financeira de bolso. Me conta um gasto, um lembrete ou pergunte seu saldo que eu te ajudo.",
  );
});

bot.on("text", async (ctx) => {
  const chatId = String(ctx.chat.id);
  const texto = ctx.message.text;

  await prisma.mensagemLog.create({
    data: { chatId, direcao: "ENTRADA", conteudo: texto },
  });

  const resposta = await handleIncomingMessage(chatId, texto, ctx.from?.first_name);

  await enviarMensagem(chatId, resposta);
});

/**
 * Envia uma mensagem para o usuário no Telegram e salva o log em mensagens_log.
 */
export async function enviarMensagem(chatId: string, texto: string): Promise<void> {
  await prisma.mensagemLog.create({
    data: { chatId, direcao: "SAIDA", conteudo: texto },
  });

  await bot.telegram.sendMessage(chatId, texto);
}
