-- Limpeza autorizada (30/11/2026): avaliações de TESTE da cliente DANIELLY RIBEIRO DE ARAUJO NUNES no NPS.
-- Seguro e idempotente: cada linha é copiada para nps_feedback_removed (auditoria/restauração) antes de sair de
-- "NpsFeedback". O contato e as conversas continuam intactos. Aplicar com: psql -v ON_ERROR_STOP=1 -f <arquivo>
BEGIN;

CREATE TABLE IF NOT EXISTS nps_feedback_removed (LIKE "NpsFeedback" INCLUDING DEFAULTS);
ALTER TABLE nps_feedback_removed ADD COLUMN IF NOT EXISTS "removedAt" timestamptz NOT NULL DEFAULT now();
ALTER TABLE nps_feedback_removed ADD COLUMN IF NOT EXISTS "removedReason" text;

-- Nome comparado sem acento e sem diferença de maiúsculas/espaços.
CREATE TEMP TABLE nps_cleanup_target ON COMMIT DROP AS
SELECT f.id
FROM "NpsFeedback" f
JOIN "Contact" c ON c.id = f."contactId"
WHERE regexp_replace(upper(translate(c.name, 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç', 'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc')), '\s+', ' ', 'g')
  = 'DANIELLY RIBEIRO DE ARAUJO NUNES';

INSERT INTO nps_feedback_removed
SELECT f.*, now(), 'Avaliação de teste (DANIELLY RIBEIRO DE ARAUJO NUNES)'
FROM "NpsFeedback" f
WHERE f.id IN (SELECT id FROM nps_cleanup_target)
  AND NOT EXISTS (SELECT 1 FROM nps_feedback_removed r WHERE r.id = f.id);

DELETE FROM "NpsFeedback" WHERE id IN (SELECT id FROM nps_cleanup_target);

COMMIT;
