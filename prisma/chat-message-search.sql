-- Busca rápida por texto das mensagens no /chat (aditivo, compatível com o blue/green).
-- Rodar fora de transação (CONCURRENTLY não trava a tabela).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX CONCURRENTLY IF NOT EXISTS "ChatMessage_text_trgm_idx" ON "ChatMessage" USING gin (text gin_trgm_ops);
