import { Router } from "express";
import { bot } from "../telegram/bot";

/**
 * POST /webhook/telegram — recebimento de updates do Telegram.
 *
 * O Telegraf já responde 200 e processa a atualização de forma assíncrona.
 * O `secretToken` valida o header `X-Telegram-Bot-Api-Secret-Token`, que o
 * Telegram só envia se o mesmo valor tiver sido passado em `setWebhook`
 * (ver src/server.ts) — equivalente ao antigo `Client-Token` da Z-API.
 */
export const webhookRouter = Router();

webhookRouter.use(
  bot.webhookCallback("/", { secretToken: process.env.TELEGRAM_WEBHOOK_SECRET }),
);
