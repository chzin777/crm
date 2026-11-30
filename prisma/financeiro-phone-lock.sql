-- Trava anti-duplicidade de cobrança por telefone normalizado (E.164 canônico) e etapa (callNumber).
-- Garante que o mesmo número nunca receba a mesma chamada 2 vezes, mesmo em títulos ou campanhas diferentes.

CREATE TABLE IF NOT EXISTS billing_phone_calls (
  phone        TEXT NOT NULL,
  "callNumber" INTEGER NOT NULL,
  "dispatchId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "createdAt"  TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (phone, "callNumber")
);

CREATE INDEX IF NOT EXISTS "billing_phone_calls_dispatchId_idx" ON billing_phone_calls ("dispatchId");
CREATE INDEX IF NOT EXISTS "billing_dispatches_phone_callNumber_status_idx" ON billing_dispatches (phone, "callNumber", status);

-- Backfill idempotente a partir dos envios já existentes (pendentes, enviados ou entregues)
INSERT INTO billing_phone_calls (phone, "callNumber", "dispatchId", "campaignId", "createdAt")
SELECT phone, "callNumber", id, "campaignId", "createdAt"
FROM billing_dispatches
WHERE phone IS NOT NULL AND phone <> '' AND status IN ('pending', 'sending', 'sent', 'delivered', 'read')
ON CONFLICT (phone, "callNumber") DO NOTHING;
