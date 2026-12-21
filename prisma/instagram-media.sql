-- Instagram: números dos posts e stories guardados depois das 24h. Aditivo e idempotente.
ALTER TABLE "InstagramMedia" ADD COLUMN IF NOT EXISTS "mediaType" TEXT;
ALTER TABLE "InstagramMedia" ADD COLUMN IF NOT EXISTS "productType" TEXT;
ALTER TABLE "InstagramMedia" ADD COLUMN IF NOT EXISTS "likeCount" INTEGER;
ALTER TABLE "InstagramMedia" ADD COLUMN IF NOT EXISTS "commentsCount" INTEGER;
ALTER TABLE "InstagramMedia" ADD COLUMN IF NOT EXISTS "insights" JSONB;
ALTER TABLE "InstagramMedia" ADD COLUMN IF NOT EXISTS "insightsAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "InstagramMedia_productType_createdAt_idx" ON "InstagramMedia"("productType", "createdAt" DESC);
