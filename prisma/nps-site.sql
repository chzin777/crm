-- Aditivo: pesquisa NPS da compra no site (surveyType ECOMMERCE) no funil de envios.
-- Só amplia a lista de tipos aceitos; a versão no ar durante o blue/green continua gravando os tipos antigos.
-- Aplicar com: psql -v ON_ERROR_STOP=1 -f prisma/nps-site.sql (idempotente).
ALTER TABLE nps_dispatches DROP CONSTRAINT IF EXISTS "nps_dispatches_surveyType_check";
ALTER TABLE nps_dispatches ADD CONSTRAINT "nps_dispatches_surveyType_check" CHECK ("surveyType" IN ('ATENDIMENTO', 'PRODUTO_ADAPTACAO', 'ECOMMERCE'));
