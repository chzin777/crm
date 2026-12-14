-- Log de atividades (/logs): quem fez o quê e quando, uma linha por ação que altera dados (POST/PUT/PATCH/DELETE).
CREATE TABLE IF NOT EXISTS "AuditLog" (
  "id"        TEXT PRIMARY KEY,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "userId"    TEXT,
  "userName"  TEXT NOT NULL DEFAULT '',
  "userEmail" TEXT NOT NULL DEFAULT '',
  "method"    TEXT NOT NULL,
  "path"      TEXT NOT NULL,
  "area"      TEXT NOT NULL DEFAULT '',
  "action"    TEXT NOT NULL,
  "details"   JSONB,
  "ip"        TEXT
);
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog" ("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "AuditLog_userId_createdAt_idx" ON "AuditLog" ("userId", "createdAt" DESC);
