-- Busca do /chat pelo número da OS/pedido do VMSet: acha o cliente (sourceKey) pelo número sem varrer o espelho de vendas.
-- Aditivo; aplicar com: psql -f prisma/vmset-sale-order-index.sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS "VmsetSale_orderNumber_idx" ON "VmsetSale" ("orderNumber", "sourceKey");
