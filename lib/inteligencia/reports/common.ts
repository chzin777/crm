import { query } from "@/lib/inteligencia/db";
import { storeLabeler } from "@/lib/sales-live/live-db";
import type { DataStatus, Region, StoreRef } from "@/lib/inteligencia/types";

/** Categorias de produto de prateleira (lente surfaçada é sob encomenda; serviço não tem estoque). */
export const SHELF_CATEGORIES = ["ARMACAO", "OCULOS SOLAR", "LENTES DE CONTATO", "ACESSORIOS", "LENTE PRONTA"];
export const SERVICE_CATEGORIES = ["SERVICOS"];

export async function dataStatus(from: string, to: string, cmpFrom?: string, cmpTo?: string): Promise<DataStatus> {
  const rows = await query<{ missing: string; missing_cmp: string; first_day: string | null }>(
    `SELECT
       (SELECT count(*) FROM generate_series($1::date, $2::date, interval '1 day') d WHERE NOT EXISTS (SELECT 1 FROM inteligencia.sync_dia s WHERE s.dia = d::date)) AS missing,
       (SELECT count(*) FROM generate_series($3::date, $4::date, interval '1 day') d WHERE NOT EXISTS (SELECT 1 FROM inteligencia.sync_dia s WHERE s.dia = d::date)) AS missing_cmp,
       (SELECT to_char(min(dia), 'YYYY-MM-DD') FROM inteligencia.sync_dia) AS first_day`,
    [from, to, cmpFrom ?? from, cmpTo ?? to],
  );
  const missing = Number(rows[0].missing);
  const missingCmp = cmpFrom ? Number(rows[0].missing_cmp) : 0;
  return { missing, missingCmp, firstDay: rows[0].first_day, complete: missing === 0 && missingCmp === 0 };
}

/** Lojas com o mesmo nome de /vendas/ao-vivo ("Loja 18 · Setor Bueno", "(Encerrada)" quando inativa no cadastro). */
export async function storeRefs(): Promise<Map<number, StoreRef>> {
  const [rows, label] = await Promise.all([
    query<{ codigo: number; rotulo: string; sub: string; regiao: Region }>("SELECT codigo, rotulo, sub, regiao FROM inteligencia.loja ORDER BY codigo"),
    storeLabeler().catch(() => null),
  ]);
  return new Map(rows.map((r) => [r.codigo, { code: r.codigo, label: label ? label(String(r.codigo)) : r.rotulo, sub: label ? "" : r.sub, region: r.regiao }]));
}

/** Só lojas em operação (com estoque): compra, remanejo e gaps não sugerem nada para loja encerrada. */
export async function operatingStoreRefs(): Promise<Map<number, StoreRef>> {
  const [refs, rows] = await Promise.all([storeRefs(), query<{ loja: number }>("SELECT DISTINCT loja FROM inteligencia.estoque")]);
  const operating = new Set(rows.map((r) => r.loja));
  return new Map([...refs].filter(([code]) => operating.has(code)));
}

export async function stockAsOf(): Promise<string | null> {
  const rows = await query<{ valor: string | null }>("SELECT valor FROM inteligencia.sync_estado WHERE chave = 'estoque'");
  const at = Number(rows[0]?.valor);
  return Number.isFinite(at) && at > 0 ? new Date(at).toISOString() : null;
}

export const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export function paginate<T>(items: T[], page: number, size: number) {
  const safeSize = Math.min(Math.max(size, 5), 100);
  const pages = Math.max(1, Math.ceil(items.length / safeSize));
  const safePage = Math.min(Math.max(page, 1), pages);
  return { items: items.slice((safePage - 1) * safeSize, safePage * safeSize), page: safePage, size: safeSize, total: items.length };
}
