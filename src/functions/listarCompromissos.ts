import { prisma } from "../db/client";

interface ListarCompromissosInput {
  limite?: number;
}

export async function listarCompromissos(usuarioId: string, input: ListarCompromissosInput): Promise<string> {
  const limite = input.limite ?? 10;

  const lembretes = await prisma.lembrete.findMany({
    where: { usuarioId, enviado: false, dataHora: { gte: new Date() } },
    orderBy: { dataHora: "asc" },
    take: limite,
  });

  if (lembretes.length === 0) {
    return "Você não tem nenhum compromisso agendado.";
  }

  const linhas = lembretes.map(
    (l) => `- ${l.dataHora.toLocaleString("pt-BR")}: ${l.descricao}`,
  );
  return `Seus próximos compromissos:\n${linhas.join("\n")}`;
}
