-- Instagram: humor de cada comentário (IA), para os painéis. Aditivo e idempotente.
ALTER TABLE "InstagramComment" ADD COLUMN IF NOT EXISTS "sentiment" TEXT;
ALTER TABLE "InstagramComment" ADD COLUMN IF NOT EXISTS "sentimentAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "InstagramComment_sentimentAt_idx" ON "InstagramComment"("sentimentAt");
