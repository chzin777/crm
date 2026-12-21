-- Cliente com Instagram: @ e id da pessoa, para ligar os directs ao cadastro. Aditivo e idempotente.
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "instagram" TEXT;
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "instagramId" TEXT;
CREATE INDEX IF NOT EXISTS "Contact_instagram_idx" ON "Contact"("instagram") WHERE "instagram" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "Contact_instagramId_idx" ON "Contact"("instagramId") WHERE "instagramId" IS NOT NULL;
