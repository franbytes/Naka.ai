import { TipoTransacao } from "@prisma/client";
import { prisma } from "../db/client";
import { transacaoDuplicadaRecente } from "./dedupTransacao";

interface RegistrarTransacaoInput {
  tipo: "GASTO" | "RECEITA";
  valor: number;
  categoria: string;
  descricao?: string;
}

export async function registrarTransacao(
  usuarioId: string,
  input: RegistrarTransacaoInput,
): Promise<string> {
  const tipo = input.tipo as TipoTransacao;
  const nomeCategoria = input.categoria.trim().toLowerCase();

  const categoria = await prisma.categoria.upsert({
    where: {
      usuarioId_nome_tipo: {
        usuarioId,
        nome: nomeCategoria,
        tipo,
      },
    },
    update: {},
    create: { usuarioId, nome: nomeCategoria, tipo },
  });

  const acao = tipo === "GASTO" ? "Gasto registrado" : "Receita registrada";

  // Ver dedupTransacao.ts — o modelo já chamou essa ferramenta de novo para
  // uma transação idêntica que tinha sido gravada num turno anterior, e
  // como o create() abaixo não é idempotente, isso dobrou o saldo do
  // usuário silenciosamente. Se já existe algo idêntico há pouco, não grava
  // de novo e avisa isso no retorno em vez de repetir a confirmação normal
  // (que não dava nenhum sinal de que era uma repetição).
  const duplicada = await transacaoDuplicadaRecente({
    usuarioId,
    categoriaId: categoria.id,
    tipo,
    valor: input.valor,
    descricao: input.descricao,
  });
  if (duplicada) {
    return (
      `Não registrei de novo: já existe ${tipo === "GASTO" ? "um gasto" : "uma receita"} idêntico(a) de ` +
      `R$ ${input.valor.toFixed(2)} em "${nomeCategoria}" registrado(a) há poucos minutos. Se for uma ` +
      `transação diferente da anterior, avise o usuário que não deu para diferenciar as duas.`
    );
  }

  await prisma.transacao.create({
    data: {
      usuarioId,
      categoriaId: categoria.id,
      tipo,
      valor: input.valor,
      descricao: input.descricao,
    },
  });

  return `${acao}: R$ ${input.valor.toFixed(2)} em "${nomeCategoria}".`;
}
