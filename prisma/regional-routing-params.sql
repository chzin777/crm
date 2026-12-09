-- Roteamento por região 100% parametrizado (v2.7.0): passos "Rotear por região" antigos ganham as listas novas
-- (UFs, faixas de CEP, canais do WhatsApp, campanhas/etiquetas e fila de fallback) a partir de uf/cepFrom/cepTo.
-- Aditivo e idempotente (só preenche chaves que faltam; nada é apagado). Aplicar com: psql -f prisma/regional-routing-params.sql
UPDATE "AutomationFlow" f
SET nodes = sub.nodes, "updatedAt" = now()
FROM (
  SELECT id, jsonb_agg(
    CASE WHEN node->>'type' = 'route_region' AND NOT (node->'data'->'config' ? 'ufs') THEN
      jsonb_set(node, '{data,config}', (node->'data'->'config') || jsonb_build_object(
        'ufs', CASE WHEN coalesce(node->'data'->'config'->>'uf', '') ~ '^[A-Za-z]{2}$' THEN jsonb_build_array(upper(node->'data'->'config'->>'uf')) ELSE '[]'::jsonb END,
        'cepRanges', CASE WHEN coalesce(node->'data'->'config'->>'cepFrom', '') ~ '^[0-9]{8}$' AND coalesce(node->'data'->'config'->>'cepTo', '') ~ '^[0-9]{8}$'
          THEN jsonb_build_array((node->'data'->'config'->>'cepFrom') || '-' || (node->'data'->'config'->>'cepTo')) ELSE '[]'::jsonb END,
        'channelIds', coalesce(node->'data'->'config'->'channelIds', '[]'::jsonb),
        'campaignTags', coalesce(node->'data'->'config'->'campaignTags', '[]'::jsonb),
        'fallbackQueueId', coalesce(node->'data'->'config'->'fallbackQueueId', '""'::jsonb)
      ))
    ELSE node END ORDER BY ordinality) AS nodes
  FROM "AutomationFlow", jsonb_array_elements(nodes) WITH ORDINALITY AS t(node, ordinality)
  WHERE jsonb_typeof(nodes) = 'array'
  GROUP BY id
) sub
WHERE f.id = sub.id
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(f.nodes) n WHERE n->>'type' = 'route_region' AND NOT (n->'data'->'config' ? 'ufs'));
