import { TipoTransacao } from "@prisma/client";
import { prisma } from "../db/client";
import { transacaoDuplicadaRecente } from "./dedupTransacao";

interface ItemTransacao {
  tipo: "GASTO" | "RECEITA";
  valor: number;
  categoria: string;
  descricao?: string;
  data?: string;
}

interface RegistrarTransacoesInput {
  transacoes: ItemTransacao[];
}

/**
 * Versão em lote de registrarTransacao (SPEC-001, 5.5) — registra N itens
 * numa única chamada de ferramenta, em vez de forçar o usuário a repetir o
 * pedido item por item (ex: "10% para dízimo e 45% para moradia" viram duas
 * transações numa tacada só). Roda numa transação do banco: ou grava tudo,
 * ou nada.
 */
export async function registrarTransacoes(
  usuarioId: string,
  input: RegistrarTransacoesInput,
): Promise<string> {
  const itens = input.transacoes;
  if (!Array.isArray(itens) || itens.length === 0) {
    return "Nenhuma transação foi informada para registrar.";
  }

  const linhas: string[] = [];

  await prisma.$transaction(async (tx) => {
    for (const item of itens) {
      const tipo = item.tipo as TipoTransacao;
      const nomeCategoria = item.categoria.trim().toLowerCase();

      const categoria = await tx.categoria.upsert({
        where: { usuarioId_nome_tipo: { usuarioId, nome: nomeCategoria, tipo } },
        update: {},
        create: { usuarioId, nome: nomeCategoria, tipo },
      });

      const data = item.data ? new Date(item.data) : undefined;
      const acao = tipo === "GASTO" ? "gasto" : "receita";

      // Ver dedupTransacao.ts / registrarTransacao.ts — mesma proteção contra
      // o modelo repetir um lote inteiro que já tinha sido gravado num turno
      // anterior. Passa `tx` para também pegar itens duplicados dentro do
      // próprio lote atual (ex: o modelo listou "dízimo" duas vezes no mesmo
      // pedido), já que eles ainda não estariam visíveis fora dessa transação.
      const duplicado = await transacaoDuplicadaRecente(
        { usuarioId, categoriaId: categoria.id, tipo, valor: item.valor, descricao: item.descricao },
        tx,
      );
      if (duplicado) {
        linhas.push(`${acao} de R$ ${item.valor.toFixed(2)} em "${nomeCategoria}" (ignorado: já registrado há pouco)`);
        continue;
      }

      await tx.transacao.create({
        data: {
          usuarioId,
          categoriaId: categoria.id,
          tipo,
          valor: item.valor,
          descricao: item.descricao,
          ...(data && !Number.isNaN(data.getTime()) ? { data } : {}),
        },
      });

      linhas.push(`${acao} de R$ ${item.valor.toFixed(2)} em "${nomeCategoria}"`);
    }
  });

  return `Registrado com sucesso: ${linhas.join("; ")}.`;
}
