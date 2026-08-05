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
      name: "registrar_transacoes",
      description:
        "Registra várias transações (gastos e/ou receitas) de uma vez só. Use quando o usuário pedir para " +
        "dividir ou derivar um valor em mais de uma categoria na mesma mensagem (ex: '10% para dízimo e 45% " +
        "para moradia') — evita chamar registrar_transacao repetidamente para cada item.",
      parameters: {
        type: "object",
        properties: {
          transacoes: {
            type: "array",
            description: "Lista de transações a registrar nessa mesma chamada",
            items: {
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
                data: {
                  type: "string",
                  description: "Data da transação no formato ISO 8601. Se omitido, usa a data atual.",
                },
              },
              required: ["tipo", "valor", "categoria"],
            },
          },
        },
        required: ["transacoes"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calcular_percentual",
      description:
        "Calcula um percentual sobre um valor base (ex: 10% de R$ 2.455,00). Use SEMPRE que precisar aplicar " +
        "um percentual ou fração sobre um valor conhecido (ex: saldo consultado) em vez de calcular de cabeça " +
        "— essa conta já saiu errada antes mesmo em casos simples.",
      parameters: {
        type: "object",
        properties: {
          base: {
            type: "number",
            description: "Valor base em reais sobre o qual o percentual será aplicado",
          },
          percentual: {
            type: "number",
            description: "Percentual a aplicar, ex: 10 para 10%, 45 para 45%",
          },
        },
        required: ["base", "percentual"],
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
