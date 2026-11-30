-- v1.155.0: Meta Geral (Rede) em /vendas/metas e /vendas/ao-vivo. Só cria a tabela nova (aditivo, idempotente).
CREATE TABLE IF NOT EXISTS network_goals (
  id              TEXT PRIMARY KEY,
  scope           TEXT NOT NULL DEFAULT 'global',
  "storeId"       TEXT,
  "sellerId"      TEXT,
  "periodType"    TEXT NOT NULL,
  "startDate"     TEXT NOT NULL,
  "endDate"       TEXT NOT NULL,
  amount          NUMERIC(14, 2) NOT NULL,
  "ordersTarget"  INTEGER,
  "ticketTarget"  NUMERIC(14, 2),
  "updatedById"   TEXT,
  "updatedByName" TEXT,
  "createdAt"     TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updatedAt"     TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT network_goals_global_check CHECK (scope <> 'global' OR ("storeId" IS NULL AND "sellerId" IS NULL)),
  CONSTRAINT network_goals_period_check CHECK ("periodType" IN ('day', 'month', 'range', 'daily_default') AND "startDate" <= "endDate"),
  CONSTRAINT network_goals_amount_check CHECK (amount > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "network_goals_scope_periodType_startDate_endDate_key" ON network_goals (scope, "periodType", "startDate", "endDate");
CREATE INDEX IF NOT EXISTS "network_goals_startDate_endDate_idx" ON network_goals ("startDate", "endDate");

-- A Meta do Dia do /vendas/ao-vivo (sem data, valia todo dia) vira a Meta Diária Padrão da rede.
-- A linha antiga em "CrmWorkspaceData" fica intacta (só deixa de ser lida).
INSERT INTO network_goals (id, scope, "periodType", "startDate", "endDate", amount, "updatedByName")
SELECT 'network-goal-daily-default', 'global', 'daily_default', '0001-01-01', '9999-12-31', round((value->>'amount')::numeric, 2), value->>'updatedBy'
FROM "CrmWorkspaceData"
WHERE key = 'sales-live:goal:all' AND (value->>'amount') ~ '^[0-9]+(\.[0-9]+)?$' AND (value->>'amount')::numeric > 0
ON CONFLICT DO NOTHING;
