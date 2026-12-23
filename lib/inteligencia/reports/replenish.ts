import { query } from "@/lib/inteligencia/db";
import type { BuyLine, NeedRow, NoSalesRow, ReplenishSummary, StoreRef, TransferLine } from "@/lib/inteligencia/types";
import { dataStatus, num, operatingStoreRefs, SHELF_CATEGORIES } from "@/lib/inteligencia/reports/common";

export type ReplenishResult = { summary: ReplenishSummary; rows: NeedRow[]; noSales: NoSalesRow[] };

/** Máximo de peças do mesmo modelo quando a transferência é de outro modelo da mesma marca (variedade). */
const MAX_OTHER_MODEL = 2;

type Product = { description: string; brand: string; category: string; price: number };

/**
 * Pergunta 4: por loja × marca × categoria, cobertura = estoque ÷ média diária de vendas do período.
 * Abaixo da meta (4 meses): necessidade = média × meta − estoque. Primeiro remaneja de outras lojas da mesma região
 * (mesmos códigos que a loja vende; depois outros modelos da mesma marca/categoria), sempre deixando na origem a
 * cobertura mínima; o que faltar vira compra, distribuída pelos modelos que a loja vende.
 */
export async function replenishReport(from: string, to: string, days: number, targetMonths = 4, minOriginMonths = 2): Promise<ReplenishResult> {
  const [refs, stockRows, salesRows, data] = await Promise.all([
    operatingStoreRefs(),
    query<{ loja: number; produto: string; qtd: string; descricao: string; marca: string; categoria: string; preco: string }>(
      `SELECT e.loja, e.produto, e.qtd, p.descricao, p.marca, p.categoria, p.preco
       FROM inteligencia.estoque e JOIN inteligencia.produto p ON p.codigo = e.produto
       WHERE p.categoria = ANY($1)`,
      [SHELF_CATEGORIES],
    ),
    query<{ loja: number; produto: string; qtd: string; descricao: string; marca: string; categoria: string; preco: string }>(
      `SELECT v.loja, v.produto, SUM(v.qtd) qtd, p.descricao, p.marca, p.categoria, p.preco
       FROM inteligencia.venda_item v JOIN inteligencia.produto p ON p.codigo = v.produto
       WHERE v.dia BETWEEN $1 AND $2 AND p.categoria = ANY($3)
       GROUP BY v.loja, v.produto, p.descricao, p.marca, p.categoria, p.preco
       HAVING SUM(v.qtd) > 0`,
      [from, to, SHELF_CATEGORIES],
    ),
    dataStatus(from, to),
  ]);

  const targetDays = targetMonths * 30;
  const minOriginDays = minOriginMonths * 30;
  const products = new Map<string, Product>();
  const stock = new Map<number, Map<string, number>>();
  const sold = new Map<number, Map<string, number>>();
  const groupStock = new Map<string, number>();
  const groupSold = new Map<string, number>();
  const groupValue = new Map<string, number>();
  const groupKey = (store: number, brand: string, category: string) => `${store}|${brand}|${category}`;
  const soldRegion = new Map<string, number>();

  for (const r of stockRows) {
    if (!refs.has(r.loja)) continue;
    products.set(r.produto, { description: r.descricao, brand: r.marca, category: r.categoria, price: num(r.preco) });
    const qty = num(r.qtd);
    const map = stock.get(r.loja) ?? new Map<string, number>();
    map.set(r.produto, qty);
    stock.set(r.loja, map);
    const key = groupKey(r.loja, r.marca, r.categoria);
    groupStock.set(key, (groupStock.get(key) ?? 0) + qty);
    groupValue.set(key, (groupValue.get(key) ?? 0) + qty * num(r.preco));
  }
  for (const r of salesRows) {
    if (!refs.has(r.loja)) continue;
    products.set(r.produto, { description: r.descricao, brand: r.marca, category: r.categoria, price: num(r.preco) });
    const qty = num(r.qtd);
    const map = sold.get(r.loja) ?? new Map<string, number>();
    map.set(r.produto, qty);
    sold.set(r.loja, map);
    const key = groupKey(r.loja, r.marca, r.categoria);
    groupSold.set(key, (groupSold.get(key) ?? 0) + qty);
    const rk = `${refs.get(r.loja)!.region}|${r.produto}`;
    soldRegion.set(rk, (soldRegion.get(rk) ?? 0) + qty);
  }

  // Quanto cada loja ainda pode ceder por grupo (marca/categoria) e por código, mantendo a cobertura mínima.
  const groupAvail = new Map<string, number>();
  const availOfGroup = (key: string) => {
    if (!groupAvail.has(key)) {
      const s = groupStock.get(key) ?? 0;
      const rate = (groupSold.get(key) ?? 0) / days;
      groupAvail.set(key, Math.max(0, Math.floor(s - rate * minOriginDays)));
    }
    return groupAvail.get(key)!;
  };
  const taken = new Map<string, number>();
  const availOfCode = (store: number, code: string) => {
    const qty = stock.get(store)?.get(code) ?? 0;
    const s = sold.get(store)?.get(code) ?? 0;
    const keep = s > 0 ? Math.max(1, Math.ceil((s / days) * minOriginDays)) : 0;
    return Math.max(0, Math.floor(qty - keep - (taken.get(`${store}|${code}`) ?? 0)));
  };
  const coverOf = (key: string) => {
    const s = groupSold.get(key) ?? 0;
    return s > 0 ? (groupStock.get(key) ?? 0) / (s / days) : null;
  };

  // Grupos abaixo da meta (com venda) e grupos sem venda (cobertura não calculável).
  const needs: { key: string; store: StoreRef; brand: string; category: string; stock: number; sold: number; need: number }[] = [];
  const noSales: NoSalesRow[] = [];
  const allKeys = new Set([...groupStock.keys(), ...groupSold.keys()]);
  for (const key of allKeys) {
    const [storeStr, brand, category] = key.split("|");
    const store = refs.get(Number(storeStr))!;
    const s = groupStock.get(key) ?? 0;
    const q = groupSold.get(key) ?? 0;
    if (q <= 0) {
      if (s > 0) noSales.push({ store, brand, category, stock: s, value: groupValue.get(key) ?? 0 });
      continue;
    }
    const rate = q / days;
    if (s / rate >= targetDays) continue;
    const need = Math.ceil(rate * targetDays - s);
    if (need > 0) needs.push({ key, store, brand, category, stock: s, sold: q, need });
  }
  needs.sort((a, b) => b.need - a.need);

  const rows: NeedRow[] = [];
  for (const n of needs) {
    let remaining = n.need;
    const transfers: TransferLine[] = [];
    const destSold = [...(sold.get(n.store.code) ?? [])]
      .filter(([code]) => {
        const p = products.get(code)!;
        return p.brand === n.brand && p.category === n.category;
      })
      .sort((a, b) => b[1] - a[1]);
    // Origens da mesma região, as mais folgadas primeiro.
    // Loja que também está abaixo da meta nessa marca/categoria não cede (evita tirar de uma para depois comprar para ela).
    const origins = [...refs.values()]
      .filter((s) => {
        const gk = groupKey(s.code, n.brand, n.category);
        const cover = coverOf(gk);
        return s.code !== n.store.code && s.region === n.store.region && (cover === null || cover >= targetDays) && availOfGroup(gk) > 0;
      })
      .sort((a, b) => (coverOf(groupKey(b.code, n.brand, n.category)) ?? Infinity) - (coverOf(groupKey(a.code, n.brand, n.category)) ?? Infinity));

    const take = (origin: StoreRef, code: string, max: number, sameProduct: boolean) => {
      const gk = groupKey(origin.code, n.brand, n.category);
      const qty = Math.min(max, availOfCode(origin.code, code), groupAvail.get(gk) ?? availOfGroup(gk), remaining);
      if (qty <= 0) return;
      groupAvail.set(gk, availOfGroup(gk) - qty);
      taken.set(`${origin.code}|${code}`, (taken.get(`${origin.code}|${code}`) ?? 0) + qty);
      remaining -= qty;
      const prev = transfers.find((t) => t.from === origin.code && t.code === code);
      if (prev) prev.qty += qty;
      else transfers.push({ from: origin.code, fromLabel: origin.label, code, description: products.get(code)!.description, qty, sameProduct, fromCoverDays: coverOf(gk) });
    };

    // 1) Os mesmos modelos que a loja vende.
    for (const [code] of destSold) {
      for (const origin of origins) {
        if (remaining <= 0) break;
        take(origin, code, remaining, true);
      }
    }
    // 2) Outros modelos da mesma marca/categoria, os que mais vendem na região primeiro.
    if (remaining > 0) {
      for (const origin of origins) {
        if (remaining <= 0) break;
        const codes = [...(stock.get(origin.code) ?? [])]
          .filter(([code]) => {
            const p = products.get(code)!;
            return p.brand === n.brand && p.category === n.category && !(stock.get(n.store.code)?.get(code));
          })
          .sort((a, b) => (soldRegion.get(`${n.store.region}|${b[0]}`) ?? 0) - (soldRegion.get(`${n.store.region}|${a[0]}`) ?? 0));
        for (const [code] of codes) {
          if (remaining <= 0) break;
          take(origin, code, MAX_OTHER_MODEL, false);
        }
      }
    }

    // 3) O que sobrar: compra, dividida pelos modelos que a loja vende (proporcional às vendas dela).
    const buy: BuyLine[] = [];
    if (remaining > 0 && destSold.length) {
      const total = destSold.reduce((s, [, q]) => s + q, 0);
      const shares = destSold.map(([code, q]) => ({ code, q, exact: (remaining * q) / total }));
      const base = shares.map((s) => ({ ...s, qty: Math.floor(s.exact) }));
      let left = remaining - base.reduce((s, x) => s + x.qty, 0);
      for (const s of [...base].sort((a, b) => b.exact - b.qty - (a.exact - a.qty))) {
        if (left <= 0) break;
        s.qty++;
        left--;
      }
      for (const s of base) {
        if (s.qty <= 0) continue;
        const p = products.get(s.code)!;
        buy.push({ code: s.code, description: p.description, qty: s.qty, soldHere: s.q, price: p.price });
      }
    }
    const transferQty = transfers.reduce((s, t) => s + t.qty, 0);
    const buyQty = buy.reduce((s, b) => s + b.qty, 0);
    const rate = n.sold / days;
    rows.push({
      id: n.key,
      store: n.store,
      brand: n.brand,
      category: n.category,
      stock: n.stock,
      sold: n.sold,
      monthly: rate * 30,
      coverMonths: n.stock / rate / 30,
      need: n.need,
      transfers: transfers.sort((a, b) => Number(b.sameProduct) - Number(a.sameProduct) || b.qty - a.qty),
      transferQty,
      buy: buy.sort((a, b) => b.qty - a.qty),
      buyQty,
      buyValue: buy.reduce((s, b) => s + b.qty * b.price, 0),
    });
  }

  noSales.sort((a, b) => b.value - a.value);
  return {
    summary: {
      from,
      to,
      days,
      targetMonths,
      minOriginMonths,
      data,
      groups: rows.length,
      need: rows.reduce((s, r) => s + r.need, 0),
      transferQty: rows.reduce((s, r) => s + r.transferQty, 0),
      buyQty: rows.reduce((s, r) => s + r.buyQty, 0),
      buyValue: rows.reduce((s, r) => s + r.buyValue, 0),
      noSalesGroups: noSales.length,
      noSalesStock: noSales.reduce((s, r) => s + r.stock, 0),
    },
    rows,
    noSales,
  };
}
