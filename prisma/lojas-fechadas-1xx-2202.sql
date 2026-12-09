-- Lojas fechadas (dez/2026): código do VMSet na faixa 1xx (100 a 199) e a loja 2202 ficam inativas.
-- Não apaga nada: vendas, clientes e atendimentos antigos continuam apontando para o código da loja.
-- A sincronização do ERP (/api/stores/sync) não reativa loja inativa; reativar só pela tela /lojas.
-- Idempotente; aplicar com: psql -f prisma/lojas-fechadas-1xx-2202.sql
UPDATE "Store"
SET active = false, "updatedAt" = now()
WHERE active = true
  AND (
    name ~* '\mLJ\s*0*(1[0-9]{2}|2202)([^0-9]|$)'
    OR number BETWEEN 100 AND 199
    OR number = 2202
  );
