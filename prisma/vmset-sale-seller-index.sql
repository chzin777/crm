-- Carteira do vendedor no app (reativar, receitas, aniversariantes): busca as vendas pelo nome do vendedor normalizado.
-- Aditivo; aplicar com: psql -f prisma/vmset-sale-seller-index.sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS "VmsetSale_seller_upper_idx" ON "VmsetSale" (upper(trim(seller)), "sourceKey") WHERE type = 'Venda';
