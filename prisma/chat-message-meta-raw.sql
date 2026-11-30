-- Payload bruto da Meta para tipos fora do comum (unsupported, reação, pedido, etc.): diagnóstico do que chegou.
-- Aditivo e nulo (blue/green: a versão anterior ignora a coluna).
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "metaRaw" JSONB;
