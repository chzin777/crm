-- Financeiro: 2 modelos por chamada (Óticas Brasil e Zeis) + qual deles vai ao cliente; campanhas da régua automática.
-- Aditivo (expand-only): a versão anterior continua funcionando com estas colunas.
ALTER TABLE billing_stages ADD COLUMN IF NOT EXISTS "zeisTemplateName" TEXT;
ALTER TABLE billing_stages ADD COLUMN IF NOT EXISTS "zeisTemplateLanguage" TEXT NOT NULL DEFAULT 'pt_BR';
ALTER TABLE billing_stages ADD COLUMN IF NOT EXISTS "zeisVariables" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE billing_stages ADD COLUMN IF NOT EXISTS brand TEXT NOT NULL DEFAULT 'oticas';
ALTER TABLE billing_campaigns ADD COLUMN IF NOT EXISTS brand TEXT;
ALTER TABLE billing_campaigns ADD COLUMN IF NOT EXISTS automatic BOOLEAN NOT NULL DEFAULT false;
