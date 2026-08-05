-- SPEC-001, 5.1 — mensagens_log passa a guardar o turno completo (papel,
-- tool_calls, tool_call_id, name) em vez de só direção/conteúdo, para que o
-- histórico conversacional possa ser reconstruído e enviado de volta à Groq.

-- CreateEnum
CREATE TYPE "PapelMensagem" AS ENUM ('USUARIO', 'ASSISTENTE', 'FERRAMENTA');

-- AlterTable: adiciona as colunas novas (papel ainda nullable, para dar
-- tempo do backfill abaixo antes de travar a constraint NOT NULL)
ALTER TABLE "mensagens_log"
  ADD COLUMN     "papel" "PapelMensagem",
  ADD COLUMN     "ferramentas_chamadas" JSONB,
  ADD COLUMN     "ferramenta_chamada_id" TEXT,
  ADD COLUMN     "nome_ferramenta" TEXT;

-- Backfill: reclassifica as linhas existentes a partir da direção antiga
-- (ENTRADA = mensagem do usuário, SAIDA = resposta do assistente) — nenhuma
-- linha é descartada.
UPDATE "mensagens_log"
  SET "papel" = CASE "direcao"
    WHEN 'ENTRADA' THEN 'USUARIO'::"PapelMensagem"
    WHEN 'SAIDA' THEN 'ASSISTENTE'::"PapelMensagem"
  END;

-- AlterTable: agora que todas as linhas têm papel, trava a constraint;
-- conteudo passa a aceitar null (mensagem do assistente só com tool_calls)
ALTER TABLE "mensagens_log"
  ALTER COLUMN "papel" SET NOT NULL,
  ALTER COLUMN "conteudo" DROP NOT NULL,
  DROP COLUMN "direcao";

-- DropEnum
DROP TYPE "DirecaoMensagem";

-- CreateIndex
CREATE INDEX "mensagens_log_usuario_id_criado_em_idx" ON "mensagens_log"("usuario_id", "criado_em");

-- AlterTable: resumo rolante da conversa (compactação acima de 40 mensagens)
ALTER TABLE "usuarios" ADD COLUMN     "resumo_conversa" TEXT;
