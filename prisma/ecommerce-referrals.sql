-- Indicações feitas na loja virtual (Indique e ganhe): uma linha por compra com código de indicação.
-- A loja calcula e paga o crédito; aqui fica só o acompanhamento. Tabela nova, nada existente é alterado.
CREATE TABLE IF NOT EXISTS "ecommerce_referrals" (
  "order_id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL,
  "referrer_contact_id" TEXT,
  "referrer_name" TEXT NOT NULL DEFAULT '',
  "referred_contact_id" TEXT,
  "referred_name" TEXT NOT NULL DEFAULT '',
  "referred_phone_digits" TEXT NOT NULL DEFAULT '',
  "products" TEXT[] NOT NULL DEFAULT '{}',
  "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "discount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "reward_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "reward_code" TEXT,
  "reward_released_at" TIMESTAMPTZ(6),
  "reward_expires_at" TIMESTAMPTZ(6),
  "reward_used_at" TIMESTAMPTZ(6),
  "ordered_at" TIMESTAMPTZ(6) NOT NULL,
  "paid_at" TIMESTAMPTZ(6),
  "sent_at" TIMESTAMPTZ(6) NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "ecommerce_referrals_ordered_at_idx" ON "ecommerce_referrals" ("ordered_at" DESC);
CREATE INDEX IF NOT EXISTS "ecommerce_referrals_referred_contact_id_idx" ON "ecommerce_referrals" ("referred_contact_id");
CREATE INDEX IF NOT EXISTS "ecommerce_referrals_referred_phone_digits_idx" ON "ecommerce_referrals" ("referred_phone_digits");
