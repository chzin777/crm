import type { Pair, ReturnReason, ReturnsFactor } from "@/lib/inteligencia/types";

/** Motivos do cadastro do VMSet em português claro; motivo novo aparece com o próprio texto do cadastro. */
const REASON_LABEL: Record<string, string> = {
  "ERRO DE EMISSAO DE PEDIDO": "Erro na emissão do pedido",
  ARREPENDIMENTO: "Arrependimento do cliente",
  "DEFEITO DE FABRICACAO": "Defeito de fabricação",
  "FALTA DE ADAPTACAO": "Cliente não se adaptou",
  "ERRO VENDEDOR": "Erro do vendedor",
  "ERRO MEDICO": "Erro na receita médica",
  "ERRO UNILENTES": "Erro da Unilentes",
  "FALTA PRODUTO NA UNILENTES": "Falta de produto na Unilentes",
  "ERRO MONTAGEM LOCAL": "Erro na montagem local",
  "MORTE DO PACIENTE": "Falecimento do cliente",
  "INSANIDADE DO PACIENTE": "Condição de saúde do cliente",
  "CASOS ESPECIAIS": "Casos especiais",
  GOLPE: "Golpe",
};
export const NO_REASON = "Sem motivo informado";

export function reasonLabel(raw: string | null | undefined) {
  const key = (raw ?? "").trim().toUpperCase();
  if (!key) return NO_REASON;
  return REASON_LABEL[key] ?? key.charAt(0) + key.slice(1).toLowerCase();
}

export type ReturnRow = { motivo: string | null; categoria: string; va: number; vb: number; qa: number; qb: number };
export type ReturnOrdersRow = { motivo: string | null; oa: number; ob: number };

/** Linhas por motivo e categoria → motivos do maior para o menor valor devolvido no período. */
export function returnsFactor(rows: ReturnRow[], orderRows: ReturnOrdersRow[], orders: Pair, gross: Pair): ReturnsFactor {
  const byReason = new Map<string, ReturnReason & { top: number }>();
  const entry = (raw: string | null) => {
    const reason = reasonLabel(raw);
    let item = byReason.get(reason);
    if (!item) byReason.set(reason, (item = { reason, value: { a: 0, b: 0 }, orders: { a: 0, b: 0 }, qty: { a: 0, b: 0 }, topCategory: null, top: 0 }));
    return item;
  };
  for (const row of rows) {
    const item = entry(row.motivo);
    item.value.a += row.va;
    item.value.b += row.vb;
    item.qty.a += row.qa;
    item.qty.b += row.qb;
    if (row.va > item.top) Object.assign(item, { top: row.va, topCategory: row.categoria });
  }
  for (const row of orderRows) {
    const item = entry(row.motivo);
    item.orders.a += row.oa;
    item.orders.b += row.ob;
  }
  const value = rows.reduce((sum, row) => ({ a: sum.a + row.va, b: sum.b + row.vb }), { a: 0, b: 0 });
  const unknownBefore = byReason.get(NO_REASON)?.value.b ?? 0;
  const comparable = value.b === 0 || unknownBefore <= value.b / 2;
  return {
    value,
    orders,
    comparable,
    rate: { a: gross.a > 0 ? value.a / gross.a : 0, b: gross.b > 0 ? value.b / gross.b : 0 },
    reasons: [...byReason.values()]
      .filter((item) => comparable || item.value.a > 0)
      .map(({ reason, value: v, orders: o, qty, topCategory }) => ({ reason, value: v, orders: o, qty, topCategory }))
      .sort((x, y) => y.value.a - x.value.a || y.value.b - x.value.b),
  };
}
