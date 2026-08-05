import type { Prisma, PrismaClient, TipoTransacao } from "@prisma/client";
import { prisma } from "../db/client";

type ClientePrisma = PrismaClient | Prisma.TransactionClient;

// O modelo pode chamar registrar_transacao/registrar_transacoes de novo para
// algo que já foi gravado antes — seja na mesma resposta (dedup em
// handleMessage.ts já cobre isso), numa rodada seguinte do mesmo turno, ou
// (o caso que causou saldo dobrado em produção) num turno inteiramente
// diferente, depois que a Groq "esqueceu" o resultado anterior no meio de
// uma falha/retry. Nenhum desses casos é pego por um Map em memória que só
// existe durante uma resposta — o banco é a única fonte confiável do que já
// foi de fato registrado, então o dedup precisa checar o banco, não o
// histórico de mensagens.
//
// Janela curta o suficiente para não confundir duas compras legítimas e
// idênticas (ex: dois cafés de R$ 8,00 no mesmo dia) com uma duplicata, mas
// longa o suficiente para cobrir os retries/rodadas extras que geraram esse
// bug (segundos a poucos minutos).
const JANELA_DEDUP_MS = 5 * 60 * 1000;

export async function transacaoDuplicadaRecente(
  params: {
    usuarioId: string;
    categoriaId: string;
    tipo: TipoTransacao;
    valor: number;
    descricao?: string | null;
  },
  // Aceita o client de uma transação em andamento (ex: registrarTransacoes,
  // que grava vários itens dentro de um prisma.$transaction) para que a
  // checagem enxergue itens do próprio lote atual, e não só o que já estava
  // commitado antes dele começar. Usa o client default fora de uma transação.
  cliente: ClientePrisma = prisma,
): Promise<boolean> {
  const desde = new Date(Date.now() - JANELA_DEDUP_MS);

  const existente = await cliente.transacao.findFirst({
    where: {
      usuarioId: params.usuarioId,
      categoriaId: params.categoriaId,
      tipo: params.tipo,
      valor: params.valor,
      descricao: params.descricao ?? null,
      criadoEm: { gte: desde },
    },
    select: { id: true },
  });

  return existente !== null;
}
