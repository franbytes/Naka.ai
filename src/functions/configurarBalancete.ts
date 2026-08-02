import { prisma } from "../db/client";

interface ConfigurarBalanceteInput {
  dia: number;
}

export async function configurarBalancete(usuarioId: string, input: ConfigurarBalanceteInput): Promise<string> {
  if (input.dia < 1 || input.dia > 31) {
    return "O dia precisa estar entre 1 e 31.";
  }

  await prisma.usuario.update({
    where: { id: usuarioId },
    data: { diaEnvioBalancete: input.dia },
  });

  return `Combinado! Vou te enviar o balancete mensal todo dia ${input.dia}.`;
}
