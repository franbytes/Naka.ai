import { prisma } from "../db/client";

interface ConsultarSaldoInput {
  mes?: number;
  ano?: number;
}

export async function consultarSaldo(usuarioId: string, input: ConsultarSaldoInput): Promise<string> {
  const agora = new Date();
  const mes = input.mes ?? agora.getMonth() + 1;
  const ano = input.ano ?? agora.getFullYear();

  const inicio = new Date(ano, mes - 1, 1);
  const fim = new Date(ano, mes, 1);

  const transacoes = await prisma.transacao.findMany({
    where: { usuarioId, data: { gte: inicio, lt: fim } },
  });

  let receitas = 0;
  let gastos = 0;
  for (const t of transacoes) {
    const valor = Number(t.valor);
    if (t.tipo === "RECEITA") receitas += valor;
    else gastos += valor;
  }

  const saldo = receitas - gastos;
  return `Saldo de ${mes}/${ano}: R$ ${saldo.toFixed(2)} (receitas: R$ ${receitas.toFixed(2)}, gastos: R$ ${gastos.toFixed(2)}).`;
}
