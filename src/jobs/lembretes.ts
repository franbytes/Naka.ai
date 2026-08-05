import cron from "node-cron";
import { prisma } from "../db/client";
import { enviarMensagem } from "../telegram/bot";
import { registrarMensagemAssistente } from "../llm/historico";

/**
 * A cada minuto, verifica se há lembretes cuja data/hora já chegou e ainda
 * não foram enviados, e envia proativamente ao usuário via Telegram.
 */
export function iniciarJobLembretes(): void {
  cron.schedule("* * * * *", async () => {
    try {
      await enviarLembretesPendentes();
    } catch (err) {
      console.error("Erro no job de lembretes:", err);
    }
  });

  console.log("🕐 Job de lembretes agendado (a cada minuto)");
}

export async function enviarLembretesPendentes(): Promise<void> {
  const lembretes = await prisma.lembrete.findMany({
    where: { enviado: false, dataHora: { lte: new Date() } },
    include: { usuario: true },
  });

  for (const lembrete of lembretes) {
    const texto = `⏰ Lembrete: ${lembrete.descricao}`;
    await enviarMensagem(lembrete.usuario.chatId, texto);
    await registrarMensagemAssistente(lembrete.usuarioId, lembrete.usuario.chatId, texto);

    await prisma.lembrete.update({
      where: { id: lembrete.id },
      data: { enviado: true },
    });
  }
}
