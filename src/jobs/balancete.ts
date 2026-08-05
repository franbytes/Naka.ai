import cron from "node-cron";
import { prisma } from "../db/client";
import { enviarMensagem } from "../telegram/bot";
import { registrarMensagemAssistente } from "../llm/historico";

/**
 * 1x por dia, verifica quais usuários têm dia_envio_balancete igual ao dia
 * de hoje e envia o balancete mensal (resumo de transações por categoria).
 */
export function iniciarJobBalancete(): void {
  // Todo dia às 8h da manhã
  cron.schedule("0 8 * * *", async () => {
    try {
      await enviarBalancetesDoDia();
    } catch (err) {
      console.error("Erro no job de balancete:", err);
    }
  });

  console.log("🗓️  Job de balancete mensal agendado (diariamente às 8h)");
}

export async function enviarBalancetesDoDia(): Promise<void> {
  const hoje = new Date();
  const diaAtual = hoje.getDate();

  const usuarios = await prisma.usuario.findMany({
    where: { diaEnvioBalancete: diaAtual },
  });

  for (const usuario of usuarios) {
    const balancete = await gerarBalanceteMensal(usuario.id);
    await enviarMensagem(usuario.chatId, balancete);
    await registrarMensagemAssistente(usuario.id, usuario.chatId, balancete);
  }
}

async function gerarBalanceteMensal(usuarioId: string): Promise<string> {
  const agora = new Date();
  const inicio = new Date(agora.getFullYear(), agora.getMonth(), 1);
  const fim = new Date(agora.getFullYear(), agora.getMonth() + 1, 1);

  const transacoes = await prisma.transacao.findMany({
    where: { usuarioId, data: { gte: inicio, lt: fim } },
    include: { categoria: true },
  });

  if (transacoes.length === 0) {
    return `📊 Balancete de ${agora.getMonth() + 1}/${agora.getFullYear()}: nenhuma transação registrada.`;
  }

  const porCategoria = new Map<string, { nome: string; tipo: string; total: number }>();
  let receitas = 0;
  let gastos = 0;

  for (const t of transacoes) {
    const valor = Number(t.valor);
    const chave = t.categoriaId ?? `sem-categoria-${t.tipo}`;
    const atual = porCategoria.get(chave) ?? {
      nome: t.categoria?.nome ?? "sem categoria",
      tipo: t.tipo,
      total: 0,
    };
    atual.total += valor;
    porCategoria.set(chave, atual);

    if (t.tipo === "RECEITA") receitas += valor;
    else gastos += valor;
  }

  const linhas = [...porCategoria.values()].map(
    ({ nome, tipo, total }) =>
      `- ${nome}: R$ ${total.toFixed(2)} (${tipo === "GASTO" ? "gasto" : "receita"})`,
  );

  const saldo = receitas - gastos;

  return [
    `📊 Balancete de ${agora.getMonth() + 1}/${agora.getFullYear()}:`,
    ...linhas,
    "",
    `Receitas: R$ ${receitas.toFixed(2)}`,
    `Gastos: R$ ${gastos.toFixed(2)}`,
    `Saldo: R$ ${saldo.toFixed(2)}`,
  ].join("\n");
}
