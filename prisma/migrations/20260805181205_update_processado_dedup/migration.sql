-- CreateTable
CREATE TABLE "updates_processados" (
    "update_id" INTEGER NOT NULL,
    "chat_id" TEXT NOT NULL,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "updates_processados_pkey" PRIMARY KEY ("update_id")
);
