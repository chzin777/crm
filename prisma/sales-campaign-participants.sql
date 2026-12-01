-- Quem disputa a campanha individual: vendedores (VMSet), atendentes (vendas atribuídas ao atendimento no WhatsApp) ou ambos.
-- Aditivo (expand-only): campanhas existentes continuam só com vendedores.
ALTER TABLE "SalesCampaign" ADD COLUMN IF NOT EXISTS "participants" text NOT NULL DEFAULT 'VENDEDORES';
