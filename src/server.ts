import "dotenv/config";
import express from "express";
import { webhookRouter } from "./webhook/routes";
import { bot } from "./telegram/bot";
import { iniciarJobLembretes } from "./jobs/lembretes";
import { iniciarJobBalancete } from "./jobs/balancete";

const app = express();

// O Telegram envia o payload do webhook como JSON
app.use(express.json());

// Healthcheck — útil para o Railway/Render saber que o app está vivo
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok", service: "naka-ai" });
});

// Rota do webhook do Telegram (recebimento de updates via Telegraf)
app.use("/webhook/telegram", webhookRouter);

const PORT = Number(process.env.PORT) || 3000;

const server = app.listen(PORT, async () => {
  console.log(`🟢 Naka.ai rodando na porta ${PORT}`);

  // Registra o webhook no Telegram uma única vez por deploy (idempotente).
  // Em desenvolvimento local, sem PUBLIC_URL, o bot fica sem receber updates.
  const publicUrl = process.env.PUBLIC_URL;
  if (publicUrl) {
    await bot.telegram.setWebhook(`${publicUrl}/webhook/telegram`, {
      secret_token: process.env.TELEGRAM_WEBHOOK_SECRET,
    });
    console.log(`🔗 Webhook do Telegram registrado em ${publicUrl}/webhook/telegram`);
  } else {
    console.log("⚠️  PUBLIC_URL não definida — webhook do Telegram não foi registrado");
  }

  // node-cron rodando dentro do próprio servidor Express
  iniciarJobLembretes();
  iniciarJobBalancete();
});

// Encerramento gracioso — libera a porta imediatamente (importante para o
// hot-reload local e para deploys que enviam SIGTERM antes de matar o processo).
function shutdown(): void {
  console.log("🔴 Encerrando Naka.ai...");
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
