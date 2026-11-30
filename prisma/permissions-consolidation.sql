-- v1.153.0: consolidação do catálogo de permissões (/permissoes). Aditivo e idempotente.
-- 1) Cópia de segurança dos cargos antes da mudança.
-- 2) Chaves antigas: cargos -> permissoes, disparos -> campanhas (removidas depois de migradas).
-- 3) Telas que abriam "por tabela" (regra antiga do menu) ficam marcadas explicitamente: ninguém perde acesso,
--    e a partir de agora desmarcar em /permissoes bloqueia de verdade.
-- 4) Ações novas (recurso.acao) gravadas com o mesmo acesso que já davam, só se ainda não existirem.

CREATE TABLE IF NOT EXISTS role_permissions_backup_20261130 AS
  SELECT id, name, permissions, now() AS saved_at FROM "Role";

WITH flags AS (
  SELECT
    id,
    permissions AS raw,
    coalesce(permissions->>'painel', '') = 'true' AS painel,
    coalesce(permissions->>'pipelines', '') = 'true' AS pipelines,
    coalesce(permissions->>'contatos', '') = 'true' AS contatos,
    coalesce(permissions->>'campanhas', '') = 'true' AS campanhas,
    coalesce(permissions->>'disparos', '') = 'true' AS disparos,
    coalesce(permissions->>'metricas', '') = 'true' AS metricas,
    coalesce(permissions->>'lojas', '') = 'true' AS lojas,
    coalesce(permissions->>'usuarios', '') = 'true' AS usuarios,
    coalesce(permissions->>'metas', '') = 'true' AS metas,
    coalesce(permissions->>'brasil_points', '') = 'true' AS brasil_points,
    coalesce(permissions->>'chat', '') = 'true' AS chat,
    coalesce(permissions->>'filas', '') = 'true' AS filas,
    coalesce(permissions->>'configuracoes', '') = 'true' AS configuracoes,
    coalesce(permissions->>'cargos', '') = 'true' AS cargos,
    coalesce(permissions->>'chat.close', '') = 'true' AS chat_close,
    coalesce(permissions->>'chat.viewAll', '') = 'true' AS chat_view_all
  FROM "Role"
)
UPDATE "Role" r
SET permissions = (f.raw - 'cargos' - 'disparos') || jsonb_strip_nulls(jsonb_build_object(
  -- chaves antigas
  'permissoes', CASE WHEN f.cargos THEN true END,
  'campanhas', CASE WHEN f.disparos THEN true END,
  -- telas que já abriam por tabela
  'ia', CASE WHEN f.configuracoes THEN true END,
  'respostas', CASE WHEN f.chat OR f.filas OR f.configuracoes THEN true END,
  'produtos', CASE WHEN f.chat OR f.pipelines OR f.contatos THEN true END,
  'vendas', CASE WHEN f.painel OR f.campanhas OR f.metricas THEN true END,
  'metas', CASE WHEN f.lojas OR f.usuarios THEN true END,
  'premiacoes', CASE WHEN f.metas OR f.lojas OR f.usuarios THEN true END,
  'brasil_points', CASE WHEN f.metas OR f.usuarios THEN true END,
  'atendentes', CASE WHEN f.metricas OR f.chat THEN true END,
  -- ações novas (só se ainda não gravadas)
  'chat.reopen', CASE WHEN f.raw ? 'chat.reopen' THEN NULL ELSE to_jsonb(f.chat_close) END,
  'chat.vmset', CASE WHEN f.raw ? 'chat.vmset' THEN NULL ELSE to_jsonb(f.chat) END,
  'vendas.metaEditar', CASE WHEN f.raw ? 'vendas.metaEditar' THEN NULL ELSE to_jsonb(f.metas) END,
  'atendentes.auditar', CASE WHEN f.raw ? 'atendentes.auditar' THEN NULL ELSE to_jsonb(f.chat_view_all) END,
  'atendentes.configurar', CASE WHEN f.raw ? 'atendentes.configurar' THEN NULL ELSE to_jsonb(f.chat_view_all) END,
  'brasil_points.regras', CASE WHEN f.raw ? 'brasil_points.regras' THEN NULL ELSE to_jsonb(f.brasil_points OR f.metas OR f.usuarios) END,
  'brasil_points.lancar', CASE WHEN f.raw ? 'brasil_points.lancar' THEN NULL ELSE to_jsonb(f.brasil_points OR f.metas OR f.usuarios) END,
  'brasil_points.resgates', CASE WHEN f.raw ? 'brasil_points.resgates' THEN NULL ELSE to_jsonb(f.brasil_points OR f.metas OR f.usuarios) END,
  'presenca.configurar', CASE WHEN f.raw ? 'presenca.configurar' THEN NULL ELSE to_jsonb(f.configuracoes) END,
  'usuarios.vmset', CASE WHEN f.raw ? 'usuarios.vmset' THEN NULL ELSE to_jsonb(f.usuarios) END
)),
"updatedAt" = now()
FROM flags f
WHERE r.id = f.id;
