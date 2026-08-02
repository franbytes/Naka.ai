import { prisma } from "../db/client";

interface CriarLembreteInput {
  descricao: string;
  data_hora: string;
}

export async function criarLembrete(usuarioId: string, input: CriarLembreteInput): Promise<string> {
  const dataHora = new Date(input.data_hora);
  if (Number.isNaN(dataHora.getTime())) {
    return `Não consegui entender a data/hora "${input.data_hora}". Pode informar de outra forma?`;
  }

  await prisma.lembrete.create({
    data: {
      usuarioId,
      descricao: input.descricao,
      dataHora,
    },
  });

  return `Lembrete criado: "${input.descricao}" em ${dataHora.toLocaleString("pt-BR")}.`;
}
