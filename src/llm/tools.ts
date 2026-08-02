import type Groq from "groq-sdk";

export const tools: Groq.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "registrar_transacao",
      description:
        "Registra um gasto ou receita do usuário. Use quando o usuário mencionar que comprou algo, pagou uma conta, recebeu dinheiro, etc.",
      parameters: {
        type: "object",
        properties: {
          tipo: {
            type: "string",
            enum: ["GASTO", "RECEITA"],
            description: "Se é um gasto (saída) ou receita (entrada) de dinheiro",
          },
          valor: {
            type: "number",
            description: "Valor da transação em reais, sempre positivo",
          },
          categoria: {
            type: "string",
            description: "Categoria da transação, ex: alimentação, transporte, salário, lazer",
          },
          descricao: {
            type: "string",
            description: "Descrição curta e opcional da transação",
          },
        },
        required: ["tipo", "valor", "categoria"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "criar_lembrete",
      description: "Cria um lembrete ou compromisso para o usuário em uma data e hora específicas.",
      parameters: {
        type: "object",
        properties: {
          descricao: {
            type: "string",
            description: "O que o usuário precisa lembrar ou o compromisso a ser cumprido",
          },
          data_hora: {
            type: "string",
            description: "Data e hora do lembrete no formato ISO 8601, ex: 2026-08-01T14:30:00",
          },
        },
        required: ["descricao", "data_hora"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "consultar_saldo",
      description: "Consulta o saldo (receitas menos gastos) do usuário, opcionalmente filtrado por mês/ano.",
      parameters: {
        type: "object",
        properties: {
          mes: {
            type: "integer",
            description: "Mês (1-12) a consultar. Se omitido, usa o mês atual.",
          },
          ano: {
            type: "integer",
            description: "Ano a consultar. Se omitido, usa o ano atual.",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "listar_compromissos",
      description: "Lista os próximos lembretes/compromissos do usuário que ainda não foram enviados.",
      parameters: {
        type: "object",
        properties: {
          limite: {
            type: "integer",
            description: "Quantidade máxima de compromissos a listar. Padrão: 10.",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "configurar_balancete",
      description:
        "Define o dia do mês em que o usuário quer receber o balancete mensal automático via Telegram.",
      parameters: {
        type: "object",
        properties: {
          dia: {
            type: "integer",
            description: "Dia do mês (1 a 31) em que o balancete deve ser enviado",
          },
        },
        required: ["dia"],
      },
    },
  },
];
