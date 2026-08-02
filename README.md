# Naka.ai

Assistente financeiro pessoal em português, que conversa por um bot no
**Telegram**. Funciona como um gestor financeiro de bolso: você manda uma
mensagem em texto livre e ele registra gastos e receitas, cria lembretes,
responde seu saldo e te avisa quando o compromisso ou lembrete chegar.

Bot: [@Nakkaaabot](https://t.me/Nakkaaabot)

## O que ele faz

- **Registra gastos e receitas** a partir de uma frase comum ("gastei 50 reais
  no mercado hoje"), já categorizando automaticamente.
- **Cria lembretes e compromissos** com data e hora, e avisa proativamente
  quando chegar a hora.
- **Consulta o saldo** do mês (ou de um mês/ano específico).
- **Lista os próximos compromissos** ainda não enviados.
- **Envia um balancete mensal automático**, no dia do mês que você escolher,
  com o resumo de gastos e receitas por categoria.

Tudo isso interpretado por uma LLM com function calling — não há menus ou
comandos fixos, você só conversa.

## Como funciona

```
Telegram (bot) --webhook--> Express --> LLM (Groq, function calling)
                                          |
                                          v
                                  Prisma ORM --> PostgreSQL
                                          ^
                                          |
                          node-cron (lembretes a cada minuto,
                          balancete mensal 1x por dia)
```

1. O usuário manda uma mensagem para o bot no Telegram.
2. O webhook (`POST /webhook/telegram`, via [Telegraf](https://telegraf.js.org))
   recebe o update e identifica o usuário pelo `chat.id`.
3. O texto vai para a LLM (Groq), que decide qual função chamar
   (`registrar_transacao`, `criar_lembrete`, `consultar_saldo`,
   `listar_compromissos`, `configurar_balancete`) e lê/grava os dados via
   Prisma no Postgres.
4. A resposta volta para o usuário no Telegram.
5. Em paralelo, dois jobs `node-cron` rodam dentro do próprio servidor: um
   checa lembretes vencidos a cada minuto, outro dispara o balancete mensal
   (`gerar_balancete_mensal`) para quem tiver o dia configurado igual ao dia
   de hoje.

## Stack

- Node.js + TypeScript, Express
- [Telegraf](https://telegraf.js.org) (Telegram Bot API)
- [Groq](https://groq.com) (LLM com function calling)
- PostgreSQL + [Prisma](https://www.prisma.io) (ORM)
- `node-cron` para os agendamentos
- Deploy: Render
