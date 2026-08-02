-- DropIndex
DROP INDEX "usuarios_telefone_key";

-- AlterTable
ALTER TABLE "mensagens_log" DROP COLUMN "telefone",
ADD COLUMN     "chat_id" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "usuarios" DROP COLUMN "telefone",
ADD COLUMN     "chat_id" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_chat_id_key" ON "usuarios"("chat_id");

