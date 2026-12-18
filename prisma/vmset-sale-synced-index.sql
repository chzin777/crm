-- Atribuição de vendas às automações (a cada 5 min): acha as vendas sincronizadas nos últimos dias sem varrer o espelho inteiro.
-- Aditivo; aplicar com: psql -f prisma/vmset-sale-synced-index.sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS "VmsetSale_syncedAt_idx" ON "VmsetSale" ("syncedAt");
