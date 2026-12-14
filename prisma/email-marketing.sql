-- E-mail marketing (/campanhas/email): campanhas, fila de envio com rastreio e modelos do editor. Só aditivo.
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "emailOptOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "emailOptOutAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "EmailCampaign" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "subject" TEXT NOT NULL DEFAULT '',
  "preheader" TEXT NOT NULL DEFAULT '',
  "fromName" TEXT NOT NULL DEFAULT '',
  "replyTo" TEXT NOT NULL DEFAULT '',
  "mode" TEXT NOT NULL DEFAULT 'blocks',
  "design" JSONB,
  "html" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "audience" JSONB,
  "scheduledAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "note" TEXT,
  "lockedUntil" TIMESTAMP(3),
  "createdById" TEXT,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EmailCampaign_status_idx" ON "EmailCampaign"("status");
CREATE INDEX IF NOT EXISTS "EmailCampaign_createdAt_idx" ON "EmailCampaign"("createdAt");

CREATE TABLE IF NOT EXISTS "EmailSend" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "campaignId" TEXT NOT NULL REFERENCES "EmailCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "contactId" TEXT,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'queued',
  "resendId" TEXT,
  "sentAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "openedAt" TIMESTAMP(3),
  "clickedAt" TIMESTAMP(3),
  "bouncedAt" TIMESTAMP(3),
  "failureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "EmailSend_resendId_key" ON "EmailSend"("resendId");
CREATE UNIQUE INDEX IF NOT EXISTS "EmailSend_campaignId_email_key" ON "EmailSend"("campaignId", "email");
CREATE INDEX IF NOT EXISTS "EmailSend_campaignId_status_idx" ON "EmailSend"("campaignId", "status");
CREATE INDEX IF NOT EXISTS "EmailSend_sentAt_idx" ON "EmailSend"("sentAt");
CREATE INDEX IF NOT EXISTS "EmailSend_contactId_idx" ON "EmailSend"("contactId");

CREATE TABLE IF NOT EXISTS "EmailTemplate" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "subject" TEXT NOT NULL DEFAULT '',
  "preheader" TEXT NOT NULL DEFAULT '',
  "mode" TEXT NOT NULL DEFAULT 'blocks',
  "design" JSONB,
  "html" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
