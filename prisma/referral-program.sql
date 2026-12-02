-- Indicação Premiada: campanhas/regras, links por cliente, cliques, indicações (ciclo de vida) e prêmios.
-- Aditivo (expand-only): só cria tabelas/índices novos; nada existente é alterado.

CREATE TABLE IF NOT EXISTS referral_campaigns (
  id                      text PRIMARY KEY,
  name                    text NOT NULL,
  description             text NOT NULL DEFAULT '',
  is_active               boolean NOT NULL DEFAULT false,
  starts_at               date,
  ends_at                 date,
  -- Escopo: 'geral' (qualquer compra) ou 'produtos' (só itens das categorias/marcas/códigos listados).
  scope_type              text NOT NULL DEFAULT 'geral' CHECK (scope_type IN ('geral', 'produtos')),
  scope_categories        text[] NOT NULL DEFAULT '{}',
  scope_brands            text[] NOT NULL DEFAULT '{}',
  scope_product_codes     text[] NOT NULL DEFAULT '{}',
  referrer_benefit_type   text NOT NULL CHECK (referrer_benefit_type IN ('PERCENTUAL_DESCONTO', 'VALOR_FIXO', 'BRINDE_PRODUTO', 'CREDITO_LOJA')),
  referrer_benefit_value  numeric(14, 2),
  referrer_benefit_description text NOT NULL DEFAULT '',
  referrer_benefit_rules  text NOT NULL DEFAULT '',
  referred_benefit_type   text NOT NULL CHECK (referred_benefit_type IN ('BRINDE_OCULOS', 'PERCENTUAL_DESCONTO', 'VALOR_FIXO', 'VOUCHER')),
  referred_benefit_value  numeric(14, 2),
  referred_benefit_description text NOT NULL DEFAULT '',
  referred_eligible_items text NOT NULL DEFAULT '',
  min_purchase_amount     numeric(14, 2) NOT NULL DEFAULT 0,
  -- 'faturado': só pedido com nota/faturamento no VMSet; 'pedido': basta o pedido de venda lançado.
  required_order_status   text NOT NULL DEFAULT 'faturado' CHECK (required_order_status IN ('faturado', 'pedido')),
  validity_days           integer NOT NULL DEFAULT 30 CHECK (validity_days BETWEEN 1 AND 365),
  max_rewards_per_referrer integer CHECK (max_rewards_per_referrer IS NULL OR max_rewards_per_referrer > 0),
  block_self_referral     boolean NOT NULL DEFAULT true,
  -- Libera os prêmios assim que a compra é validada (senão fica aguardando a liberação manual).
  auto_release            boolean NOT NULL DEFAULT true,
  -- 'whatsapp': o link abre o WhatsApp direto; 'formulario': pede nome e telefone antes de abrir o WhatsApp.
  capture_mode            text NOT NULL DEFAULT 'whatsapp' CHECK (capture_mode IN ('whatsapp', 'formulario')),
  welcome_message         text NOT NULL DEFAULT '',
  notify_template_name    text,
  notify_template_language text,
  created_by              text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

-- Um código por cliente indicador em cada campanha.
CREATE TABLE IF NOT EXISTS referral_codes (
  id                  text PRIMARY KEY,
  code                text NOT NULL UNIQUE,
  campaign_id         text NOT NULL REFERENCES referral_campaigns(id) ON DELETE CASCADE,
  referrer_contact_id text NOT NULL REFERENCES "Contact"(id) ON DELETE CASCADE,
  clicks              integer NOT NULL DEFAULT 0,
  last_click_at       timestamptz,
  created_by          text,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS referral_codes_campaign_referrer_uq ON referral_codes (campaign_id, referrer_contact_id);
CREATE INDEX IF NOT EXISTS referral_codes_referrer_idx ON referral_codes (referrer_contact_id);

CREATE TABLE IF NOT EXISTS referral_clicks (
  id          text PRIMARY KEY,
  code_id     text NOT NULL REFERENCES referral_codes(id) ON DELETE CASCADE,
  campaign_id text NOT NULL,
  source      text NOT NULL DEFAULT '',
  user_agent  text NOT NULL DEFAULT '',
  referer     text NOT NULL DEFAULT '',
  host        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS referral_clicks_code_idx ON referral_clicks (code_id, created_at DESC);
CREATE INDEX IF NOT EXISTS referral_clicks_campaign_idx ON referral_clicks (campaign_id, created_at DESC);

CREATE TABLE IF NOT EXISTS referrals (
  id                    text PRIMARY KEY,
  code_id               text NOT NULL REFERENCES referral_codes(id) ON DELETE CASCADE,
  campaign_id           text NOT NULL REFERENCES referral_campaigns(id) ON DELETE CASCADE,
  referrer_contact_id   text NOT NULL,
  referred_contact_id   text,
  referred_name         text NOT NULL DEFAULT '',
  referred_phone        text NOT NULL DEFAULT '',
  conversation_id       text,
  status                text NOT NULL DEFAULT 'CLICADO' CHECK (status IN ('CLICADO', 'LEAD_ATENDIDO', 'AGUARDANDO_COMPRA', 'CONVERTIDO_VALIDADO', 'PREMIO_LIBERADO', 'PREMIO_RESGATADO', 'EXPIRADO', 'CANCELADO')),
  status_reason         text,
  lead_at               timestamptz,
  expires_at            timestamptz,
  converted_at          timestamptz,
  order_reference       text,
  order_store           text,
  order_amount          numeric(14, 2),
  released_at           timestamptz,
  referrer_reward_code  text UNIQUE,
  referrer_reward_note  text,
  referred_reward_code  text UNIQUE,
  referrer_redeemed_at  timestamptz,
  referrer_redeemed_by  text,
  referred_redeemed_at  timestamptz,
  referred_redeemed_by  text,
  notify_status         text,
  notify_error          text,
  notified_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
-- Uma indicação por pessoa indicada em cada campanha (o primeiro link que trouxe o lead vale).
CREATE UNIQUE INDEX IF NOT EXISTS referrals_campaign_referred_uq ON referrals (campaign_id, referred_contact_id) WHERE referred_contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS referrals_status_idx ON referrals (status, created_at DESC);
CREATE INDEX IF NOT EXISTS referrals_referrer_idx ON referrals (referrer_contact_id);
CREATE INDEX IF NOT EXISTS referrals_referred_idx ON referrals (referred_contact_id);
CREATE INDEX IF NOT EXISTS referrals_phone_idx ON referrals (referred_phone);
-- Um pedido do VMSet valida no máximo uma indicação.
CREATE UNIQUE INDEX IF NOT EXISTS referrals_order_uq ON referrals (order_reference) WHERE order_reference IS NOT NULL;
