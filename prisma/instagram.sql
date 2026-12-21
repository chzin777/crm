-- Instagram (/instagram): directs e comentários de posts. Aditivo e idempotente.
CREATE TABLE IF NOT EXISTS "InstagramAccount" (
  "id" TEXT PRIMARY KEY,
  "igUserId" TEXT NOT NULL,
  "pageId" TEXT NOT NULL,
  "username" TEXT NOT NULL DEFAULT '',
  "pictureUrl" TEXT,
  "tokenEnc" TEXT NOT NULL,
  "connectedByName" TEXT NOT NULL DEFAULT '',
  "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastWebhookAt" TIMESTAMP(3),
  "lastSyncAt" TIMESTAMP(3),
  "lastError" TEXT
);

CREATE TABLE IF NOT EXISTS "InstagramThread" (
  "id" TEXT PRIMARY KEY,
  "username" TEXT NOT NULL DEFAULT '',
  "name" TEXT NOT NULL DEFAULT '',
  "pictureUrl" TEXT,
  "profileAt" TIMESTAMP(3),
  "preview" TEXT NOT NULL DEFAULT '',
  "unread" INTEGER NOT NULL DEFAULT 0,
  "lastMessageAt" TIMESTAMP(3) NOT NULL,
  "lastInboundAt" TIMESTAMP(3)
);
CREATE INDEX IF NOT EXISTS "InstagramThread_lastMessageAt_idx" ON "InstagramThread"("lastMessageAt" DESC);

CREATE TABLE IF NOT EXISTS "InstagramMessage" (
  "id" TEXT PRIMARY KEY,
  "threadId" TEXT NOT NULL REFERENCES "InstagramThread"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "inbound" BOOLEAN NOT NULL,
  "text" TEXT NOT NULL DEFAULT '',
  "attachments" JSONB,
  "deleted" BOOLEAN NOT NULL DEFAULT false,
  "sentByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "InstagramMessage_threadId_createdAt_idx" ON "InstagramMessage"("threadId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "InstagramMedia" (
  "id" TEXT PRIMARY KEY,
  "caption" TEXT NOT NULL DEFAULT '',
  "permalink" TEXT,
  "imageUrl" TEXT,
  "createdAt" TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS "InstagramComment" (
  "id" TEXT PRIMARY KEY,
  "mediaId" TEXT NOT NULL,
  "parentId" TEXT,
  "fromId" TEXT,
  "username" TEXT NOT NULL DEFAULT '',
  "text" TEXT NOT NULL DEFAULT '',
  "hidden" BOOLEAN NOT NULL DEFAULT false,
  "handledAt" TIMESTAMP(3),
  "handledByName" TEXT,
  "replyText" TEXT,
  "privateReplyText" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "InstagramComment_handledAt_createdAt_idx" ON "InstagramComment"("handledAt", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "InstagramComment_createdAt_idx" ON "InstagramComment"("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "InstagramComment_parentId_idx" ON "InstagramComment"("parentId");
