-- Aditivo: funil de envio das pesquisas NPS (Nota 1 · atendimento 30 min = ATENDIMENTO; Nota 2 · produto 30 dias =
-- PRODUTO_ADAPTACAO). Cada tentativa de envio vira uma linha; o webhook da Meta avança o status (nunca retrocede).
-- Aplicar com: psql -v ON_ERROR_STOP=1 -f prisma/nps-dispatches.sql (idempotente).
CREATE TABLE IF NOT EXISTS nps_dispatches (
  id text PRIMARY KEY,
  "feedbackId" text UNIQUE REFERENCES "NpsFeedback"(id) ON DELETE SET NULL,
  "surveyType" text NOT NULL CHECK ("surveyType" IN ('ATENDIMENTO', 'PRODUTO_ADAPTACAO')),
  source text NOT NULL DEFAULT 'chat',
  "contactId" text REFERENCES "Contact"(id) ON DELETE CASCADE,
  phone text,
  "chatMessageId" text,
  "externalId" text UNIQUE,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sending', 'sent', 'delivered', 'read', 'failed')),
  "failureReason" text,
  "sentAt" timestamptz,
  "deliveredAt" timestamptz,
  "readAt" timestamptz,
  "failedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nps_dispatches_created_idx ON nps_dispatches ("createdAt", "surveyType");

-- Histórico: pesquisas já registradas (escala 0 a 10) ganham a linha do funil a partir da mensagem enviada no chat
-- (a mais próxima do registro na mesma conversa, até 10 min). Status vem do tique da Meta já gravado na mensagem.
-- Respondida = lida (o cliente abriu e tocou na nota), mesmo que o tique da Meta não tenha chegado.
WITH matched AS (
SELECT f.id AS fid, f."surveyType", f.source, f."contactId", f.phone, f.status AS fstatus, f."createdAt" AS fcreated,
  m.id AS mid, m."externalId", m.delivery, m."failureReason", m."createdAt" AS mcreated,
  row_number() OVER (PARTITION BY m."externalId" ORDER BY f."createdAt") AS dup
FROM "NpsFeedback" f
LEFT JOIN LATERAL (
  SELECT cm.id, cm."externalId", cm.delivery, cm."failureReason", cm."createdAt"
  FROM "ChatMessage" cm
  WHERE f."conversationId" IS NOT NULL AND cm."conversationId" = f."conversationId" AND cm.author = 'bot'
    AND cm."createdAt" BETWEEN f."createdAt" - interval '10 minutes' AND f."createdAt" + interval '10 minutes'
  ORDER BY abs(extract(epoch FROM cm."createdAt" - f."createdAt"))
  LIMIT 1
) m ON true
WHERE f.scale = 10
  AND f."surveyType" IN ('ATENDIMENTO', 'PRODUTO_ADAPTACAO')
  AND NOT EXISTS (SELECT 1 FROM nps_dispatches d WHERE d."feedbackId" = f.id)
)
INSERT INTO nps_dispatches (id, "feedbackId", "surveyType", source, "contactId", phone, "chatMessageId", "externalId", status, "failureReason", "sentAt", "failedAt", "createdAt", "updatedAt")
SELECT 'bf_' || fid, fid, "surveyType", source, "contactId", phone, mid,
  CASE WHEN dup = 1 AND NOT EXISTS (SELECT 1 FROM nps_dispatches d WHERE d."externalId" = matched."externalId") THEN "externalId" END,
  CASE WHEN fstatus = 'ANSWERED' THEN 'read' WHEN mid IS NULL THEN 'sent' ELSE COALESCE(NULLIF(delivery::text, 'sending'), 'sent') END,
  CASE WHEN fstatus <> 'ANSWERED' THEN "failureReason" END,
  COALESCE(mcreated, fcreated),
  CASE WHEN fstatus <> 'ANSWERED' AND delivery::text = 'failed' THEN mcreated END,
  fcreated, now()
FROM matched;
