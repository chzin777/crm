-- Directs do Instagram como conversas do atendimento (mesmas filas e funções do /chat). Aditivo e idempotente:
-- pode rodar de novo depois do deploy para trazer o que a versão anterior gravou durante a virada.
ALTER TABLE "ChatConversation" ADD COLUMN IF NOT EXISTS "channel" TEXT NOT NULL DEFAULT 'whatsapp';
ALTER TABLE "ChatConversation" ADD COLUMN IF NOT EXISTS "channelHandle" TEXT;
ALTER TABLE "InstagramAccount" ADD COLUMN IF NOT EXISTS "directsPendingAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "ChatConversation_instagram_idx" ON "ChatConversation" ("lastMessageAt") WHERE "channel" = 'instagram';

-- PARTE 2 (depois do deploy): a versão antiga mostraria estas conversas no /chat.
-- Directs já recebidos (InstagramThread/InstagramMessage) entram no atendimento; as tabelas antigas ficam intactas.
INSERT INTO "Contact" ("id", "sourceKey", "name", "updatedAt")
SELECT 'ig-' || t."id", 'instagram:' || t."id", COALESCE(NULLIF(t."name", ''), NULLIF('@' || t."username", '@'), 'Cliente do Instagram'), CURRENT_TIMESTAMP
FROM "InstagramThread" t
ON CONFLICT ("sourceKey") DO NOTHING;

INSERT INTO "ChatConversation" ("id", "contactId", "phone", "openKey", "queueId", "status", "channel", "channelHandle", "unreadCount", "waitingSince", "lastMessageAt", "lastInboundAt", "createdAt", "updatedAt")
SELECT 'ig-' || t."id", c."id", 'ig:' || t."id", 'ig:' || t."id",
  (SELECT q."id" FROM "ChatQueue" q WHERE q."archivedAt" IS NULL ORDER BY q."order", q."createdAt" LIMIT 1),
  -- Só espera na fila quem escreveu por último.
  (CASE WHEN t."lastInboundAt" >= t."lastMessageAt" THEN 'waiting' ELSE 'in_progress' END)::"ChatStatus",
  'instagram', NULLIF(t."username", ''), t."unread", CASE WHEN t."lastInboundAt" >= t."lastMessageAt" THEN t."lastInboundAt" END, t."lastMessageAt", t."lastInboundAt",
  COALESCE((SELECT min(m."createdAt") FROM "InstagramMessage" m WHERE m."threadId" = t."id"), t."lastMessageAt"), CURRENT_TIMESTAMP
FROM "InstagramThread" t
JOIN "Contact" c ON c."sourceKey" = 'instagram:' || t."id"
WHERE NOT EXISTS (SELECT 1 FROM "ChatConversation" cc WHERE cc."phone" = 'ig:' || t."id")
ON CONFLICT DO NOTHING;

INSERT INTO "ChatMessage" ("id", "conversationId", "author", "authorName", "text", "delivery", "externalId", "createdAt")
SELECT 'ig-' || md5(m."id"), cc."id",
  (CASE WHEN m."inbound" THEN 'customer' ELSE 'agent' END)::"ChatAuthor",
  CASE WHEN m."inbound" THEN NULL ELSE COALESCE(m."sentByName", 'Instagram do aparelho') END,
  CASE WHEN m."deleted" THEN 'Mensagem apagada pelo cliente' WHEN m."text" = '' THEN 'Anexo' ELSE m."text" END,
  CASE WHEN m."inbound" THEN NULL ELSE 'sent'::"ChatDelivery" END,
  m."id", m."createdAt"
FROM "InstagramMessage" m
JOIN LATERAL (SELECT x."id" FROM "ChatConversation" x WHERE x."phone" = 'ig:' || m."threadId" ORDER BY x."createdAt" DESC LIMIT 1) cc ON true
ON CONFLICT DO NOTHING;
