-- Busca de cliente pelo nome exato sem espaços/maiúsculas (atribuição de vendas dos atendentes). Aditivo, compatível com o blue/green.
-- Rodar fora de transação (CONCURRENTLY não trava a tabela).
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Contact_name_normalized_idx" ON "Contact" (lower(btrim(name)));
