-- Aditivo: meta mensal individual do atendente (/atendentes). Aplicar com: psql -f prisma/attendant-goals.sql
CREATE TABLE IF NOT EXISTS attendant_goals (
  id text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  month text NOT NULL CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
  "salesTarget" integer CHECK ("salesTarget" IS NULL OR "salesTarget" >= 0),
  "revenueTarget" numeric(14, 2) CHECK ("revenueTarget" IS NULL OR "revenueTarget" >= 0),
  "rewardMode" text CHECK ("rewardMode" IS NULL OR "rewardMode" IN ('sale', 'percentage')),
  "rewardValue" numeric(14, 4) CHECK ("rewardValue" IS NULL OR "rewardValue" >= 0),
  "updatedById" text REFERENCES "user"(id) ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("userId", month)
);
CREATE INDEX IF NOT EXISTS attendant_goals_month_idx ON attendant_goals (month);
