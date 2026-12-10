-- Número de WhatsApp da empresa (phone_number_id) que recebeu a última mensagem do cliente.
-- A janela de 24h da Meta é por número: a resposta precisa sair pelo mesmo número (senão erro 131047).
ALTER TABLE "ChatConversation" ADD COLUMN IF NOT EXISTS "channelId" TEXT;
