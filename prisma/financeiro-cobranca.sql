-- v1.154.0: Financeiro > Régua e Campanhas de Cobrança. Só cria tabelas novas (aditivo, idempotente).

CREATE TABLE IF NOT EXISTS billing_stages (
  id                 TEXT PRIMARY KEY,
  "callNumber"       INTEGER NOT NULL,
  name               TEXT NOT NULL,
  "templateName"     TEXT,
  "templateLanguage" TEXT NOT NULL DEFAULT 'pt_BR',
  "daysOverdue"      INTEGER NOT NULL DEFAULT 1,
  "minIntervalDays"  INTEGER NOT NULL DEFAULT 0,
  variables          JSONB NOT NULL DEFAULT '[]',
  "isActive"         BOOLEAN NOT NULL DEFAULT true,
  "updatedById"      TEXT,
  "createdAt"        TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updatedAt"        TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "billing_stages_callNumber_key" ON billing_stages ("callNumber");

CREATE TABLE IF NOT EXISTS billing_campaigns (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  "callNumber"       INTEGER NOT NULL,
  "templateName"     TEXT NOT NULL,
  "templateLanguage" TEXT NOT NULL DEFAULT 'pt_BR',
  variables          JSONB NOT NULL DEFAULT '[]',
  filters            JSONB NOT NULL DEFAULT '{}',
  "allowSkip"        BOOLEAN NOT NULL DEFAULT false,
  status             TEXT NOT NULL DEFAULT 'sending',
  "pauseReason"      TEXT,
  "createdById"      TEXT,
  "createdByName"    TEXT,
  "createdAt"        TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "startedAt"        TIMESTAMPTZ(6),
  "finishedAt"       TIMESTAMPTZ(6),
  "updatedAt"        TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "billing_campaigns_createdAt_idx" ON billing_campaigns ("createdAt" DESC);

CREATE TABLE IF NOT EXISTS billing_dispatches (
  id             TEXT PRIMARY KEY,
  "campaignId"   TEXT NOT NULL REFERENCES billing_campaigns(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "callNumber"   INTEGER NOT NULL,
  cpf            TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "rawPhone"     TEXT,
  phone          TEXT,
  "storeCode"    TEXT,
  "storeName"    TEXT,
  "titleIds"     TEXT[] NOT NULL DEFAULT '{}',
  "titleRefs"    TEXT,
  amount         DOUBLE PRECISION NOT NULL DEFAULT 0,
  "oldestDue"    TEXT,
  "daysLate"     INTEGER NOT NULL DEFAULT 0,
  params         JSONB NOT NULL DEFAULT '[]',
  "templateName" TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending',
  reason         TEXT,
  "externalId"   TEXT,
  "sentAt"       TIMESTAMPTZ(6),
  "deliveredAt"  TIMESTAMPTZ(6),
  "readAt"       TIMESTAMPTZ(6),
  "failedAt"     TIMESTAMPTZ(6),
  "createdAt"    TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updatedAt"    TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS "billing_dispatches_externalId_key" ON billing_dispatches ("externalId");
CREATE UNIQUE INDEX IF NOT EXISTS "billing_dispatches_campaignId_cpf_key" ON billing_dispatches ("campaignId", cpf);
CREATE INDEX IF NOT EXISTS "billing_dispatches_campaignId_status_idx" ON billing_dispatches ("campaignId", status);
CREATE INDEX IF NOT EXISTS "billing_dispatches_status_createdAt_idx" ON billing_dispatches (status, "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "billing_dispatches_cpf_idx" ON billing_dispatches (cpf);

-- Trava anti-duplicidade: (título, chamada) é chave primária; o CRM grava com ON CONFLICT DO NOTHING.
CREATE TABLE IF NOT EXISTS billing_title_calls (
  "titleId"    TEXT NOT NULL,
  "callNumber" INTEGER NOT NULL,
  "dispatchId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "createdAt"  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY ("titleId", "callNumber")
);
CREATE INDEX IF NOT EXISTS "billing_title_calls_dispatchId_idx" ON billing_title_calls ("dispatchId");

-- Régua inicial (desligada até escolher o modelo aprovado de cada chamada em /financeiro/regua).
INSERT INTO billing_stages (id, "callNumber", name, "daysOverdue", "minIntervalDays", variables, "isActive")
VALUES ('billing-stage-1', 1, '1ª Chamada', 1, 0, '["nome","valor","vencimento","loja"]', false),
       ('billing-stage-2', 2, '2ª Chamada', 15, 7, '["nome","valor","vencimento","loja"]', false)
ON CONFLICT DO NOTHING;
