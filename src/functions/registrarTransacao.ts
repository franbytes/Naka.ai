import { TipoTransacao } from "@prisma/client";
import { prisma } from "../db/client";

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

  await prisma.transacao.create({
    data: {
      usuarioId,
      categoriaId: categoria.id,
      tipo,
      valor: input.valor,
      descricao: input.descricao,
    },
  });

  const acao = tipo === "GASTO" ? "Gasto registrado" : "Receita registrada";
  return `${acao}: R$ ${input.valor.toFixed(2)} em "${nomeCategoria}".`;
}
