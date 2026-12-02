-- Faixa etária do VMSet (TAB_DADOS_DINAMICOS.FAIXA_ETARIA) no cadastro do cliente, para segmentar campanhas.
-- Aditivo e idempotente (blue/green): coluna nova, função de normalização, índice e preenchimento inicial.
-- Valores do VMSet: "04-ENTRE 41 E 50", "ENTRE 41 E 50", "01-ATÉ 20 ANOS", "08-ACIMA DE 80", "09-SEM IDADE".
-- Guardado como código estável: ate_20, 21_30, 31_40, 41_50, 51_60, 61_70, 71_80, 80_mais. Sem idade/vazio = NULL.

CREATE OR REPLACE FUNCTION crm_age_range(raw text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN v IS NULL OR v = '' OR v LIKE '%SEM IDADE%' THEN NULL
    WHEN v ~ '^AT[EÉ] 20' THEN 'ate_20'
    WHEN v LIKE 'ENTRE 21 E 30%' THEN '21_30'
    WHEN v LIKE 'ENTRE 31 E 40%' THEN '31_40'
    WHEN v LIKE 'ENTRE 41 E 50%' THEN '41_50'
    WHEN v LIKE 'ENTRE 51 E 60%' THEN '51_60'
    WHEN v LIKE 'ENTRE 61 E 70%' THEN '61_70'
    WHEN v LIKE 'ENTRE 71 E 80%' THEN '71_80'
    WHEN v LIKE 'ACIMA DE 80%' THEN '80_mais'
    ELSE NULL
  END
  FROM (SELECT upper(btrim(regexp_replace(COALESCE(raw, ''), '^\s*\d+\s*-\s*', ''))) AS v) t
$$;

ALTER TABLE "Contact" ADD COLUMN IF NOT EXISTS "ageRange" text;
CREATE INDEX IF NOT EXISTS "Contact_ageRange_idx" ON "Contact" ("ageRange");

-- Preenchimento inicial: faixa da compra mais recente de cada cliente no histórico importado do VMSet.
WITH latest AS (
  SELECT DISTINCT ON (i."sourceKey") i."sourceKey", crm_age_range(i.data->>'FAIXA_ETARIA') AS v
  FROM "ImportedSale" i
  WHERE crm_age_range(i.data->>'FAIXA_ETARIA') IS NOT NULL
  ORDER BY i."sourceKey", i.data->>'DATA_PEDIDO' DESC NULLS LAST, i.id DESC
)
UPDATE "Contact" c SET "ageRange" = latest.v
FROM latest
WHERE c."sourceKey" = latest."sourceKey" AND c."ageRange" IS DISTINCT FROM latest.v;
