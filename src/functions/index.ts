import { registrarTransacao } from "./registrarTransacao";
import { registrarTransacoes } from "./registrarTransacoes";
import { criarLembrete } from "./criarLembrete";
import { consultarSaldo } from "./consultarSaldo";
import { listarCompromissos } from "./listarCompromissos";
import { configurarBalancete } from "./configurarBalancete";
import { calcularPercentual } from "./calcularPercentual";

type FunctionHandler = (usuarioId: string, input: any) => Promise<string>;

const handlers: Record<string, FunctionHandler> = {
  registrar_transacao: registrarTransacao,
  registrar_transacoes: registrarTransacoes,
  criar_lembrete: criarLembrete,
  consultar_saldo: consultarSaldo,
  listar_compromissos: listarCompromissos,
  configurar_balancete: configurarBalancete,
  calcular_percentual: calcularPercentual,
};

export async function executeFunction(name: string, input: unknown, usuarioId: string): Promise<string> {
  const handler = handlers[name];
  if (!handler) {
    return `Função desconhecida: ${name}`;
  }

  try {
    return await handler(usuarioId, input);
  } catch (err) {
    console.error(`Erro ao executar função ${name}:`, err);
    return "Ocorreu um erro ao processar essa ação. Tente novamente.";
  }
}
