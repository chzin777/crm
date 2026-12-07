-- Desempenho geral: tira varreduras completas que rodavam sem parar e expulsavam do cache do banco os dados das telas.
-- Aditivo; aplicar com: psql -f prisma/performance-indexes.sql

-- Sincronização do VMSet (a cada minuto): último ID de movimento sem ler as 1,6 milhão de linhas do espelho de vendas.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "VmsetSale_itemMovementId_c_idx" ON "VmsetSale" ("itemMovementId" COLLATE "C");

-- Métricas da listagem de /campanhas (contagem por campanha e status) direto do índice.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "CampaignMessage_campaignId_status_idx" ON "CampaignMessage" ("campaignId", status);

-- Vendas ao vivo: clientes com conversa recente (cruzamento pedido → conversa) sem varrer todas as conversas.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "ChatConversation_lastInboundAt_idx" ON "ChatConversation" ("lastInboundAt");
