-- Fila "Vendas Tocantins" (id fixo usado pelo roteamento regional) e configuração inicial do roteamento.
-- Aditivo e idempotente; aplicar com: psql -f prisma/vendas-tocantins.sql
-- Os atendentes são vinculados depois em /filas (aba Equipe ou no cartão da fila).
INSERT INTO "ChatQueue" ("id", "name", "description", "color", "order", "createdAt", "updatedAt")
VALUES ('queue-vendas-tocantins', 'Vendas Tocantins', 'Clientes e leads do Tocantins (lojas de Palmas, Araguaína, Gurupi, Porto Nacional e Paraíso)', '#C4D600', 20, now(), now())
ON CONFLICT ("id") DO NOTHING;

-- Roteamento ligado, triagem por IA desligada (sem pergunta extra de cidade), transbordo para a fila normal sem atendente online.
INSERT INTO "CrmWorkspaceData" ("key", "value", "updatedAt")
VALUES ('chat:regional-routing', '{"enabled": true, "botTriage": false, "fallbackWhenOffline": true, "queueId": "queue-vendas-tocantins", "ddds": ["63"], "cepFrom": "77000000", "cepTo": "77999999", "adIds": []}'::jsonb, now())
ON CONFLICT ("key") DO NOTHING;
