interface CalcularPercentualInput {
  base: number;
  percentual: number;
}

/**
 * Calcula um percentual sobre um valor base em código, em vez de deixar o
 * modelo fazer a conta de cabeça — a LLM já errou esse tipo de aritmética
 * mesmo em casos simples (ex: 45% de R$ 2.455,00 virou R$ 1.105,75 em vez de
 * R$ 1.104,75), o mesmo problema que motivou calcular datas relativas em
 * código (ver corrigirDataRelativa em handleMessage.ts).
 */
export async function calcularPercentual(
  _usuarioId: string,
  input: CalcularPercentualInput,
): Promise<string> {
  const { base, percentual } = input;

  if (typeof base !== "number" || Number.isNaN(base)) {
    return "Não consegui entender o valor base para calcular o percentual. Pode informar de novo?";
  }
  if (typeof percentual !== "number" || Number.isNaN(percentual)) {
    return "Não consegui entender o percentual a aplicar. Pode informar de novo?";
  }

  const bruto = (base * percentual) / 100;
  const valor = Math.round(bruto * 100) / 100;

  return `${percentual}% de R$ ${base.toFixed(2)} = R$ ${valor.toFixed(2)}.`;
}
