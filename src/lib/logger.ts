/**
 * Log estruturado (JSON em uma linha) para instrumentar o processamento de
 * updates do Telegram — ver SPEC-001, item 5.3.3. Sem isso, confirmar a causa
 * raiz de bugs como o P5 (saudação de onboarding disparada por engano) depende
 * de suposição em vez de evidência.
 */

export function logEvento(evento: string, dados: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ evento, ...dados, timestamp: new Date().toISOString() }));
}

export function logErro(evento: string, erro: unknown, dados: Record<string, unknown> = {}): void {
  console.error(
    JSON.stringify({ evento, ...dados, erro: serializarErro(erro), timestamp: new Date().toISOString() }),
  );
}

function serializarErro(erro: unknown): { message: string; stack?: string } {
  if (erro instanceof Error) {
    return { message: erro.message, stack: erro.stack };
  }
  return { message: String(erro) };
}
