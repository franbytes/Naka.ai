-- SPEC-001, 5.3.1 — controla a saudação de onboarding para que ela só seja
-- enviada uma vez por usuário (via /start ou primeiro contato por texto).

-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "onboarding_enviado" BOOLEAN NOT NULL DEFAULT false;
