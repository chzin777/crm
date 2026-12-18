export type Region = "GO" | "DF" | "TO" | "Outros";

export type StoreRef = { code: number; label: string; sub: string; region: Region };

/** Situação dos dados do período: dias ainda não sincronizados impedem conclusões. */
export type DataStatus = { missing: number; missingCmp: number; firstDay: string | null; complete: boolean };

/* ---------- 1. Faturamento ---------- */

export type StoreRevenue = StoreRef & {
  revenue: number;
  revenueCmp: number;
  diff: number;
  /** null quando o período de comparação não teve venda. */
  pct: number | null;
  /** Parte desta loja no total das quedas (só lojas que caíram; soma 100%). */
  dropShare: number | null;
  /** Parte desta loja no total dos crescimentos (só lojas que cresceram). */
  growthShare: number | null;
  orders: number;
  ordersCmp: number;
};

export type RevenueReport = {
  from: string;
  to: string;
  cmpFrom: string;
  cmpTo: string;
  data: DataStatus;
  total: number;
  totalCmp: number;
  totalDrop: number;
  totalGrowth: number;
  stores: StoreRevenue[];
};

/* ---------- 2 e 3. Fatores ---------- */

export type Pair = { a: number; b: number };

export type CategoryFactor = { category: string; qty: Pair; revenue: Pair };
export type ProfileFactor = { profile: string; customers: Pair; revenue: Pair };
export type BrandFactor = {
  brand: string;
  category: string;
  revenue: Pair;
  qty: Pair;
  /** Participação no faturamento de produtos da loja (0–1). */
  share: Pair;
  stock: number;
  /** Dias de estoque pela média de vendas do período; null = sem venda no período (não calculável). */
  coverDays: number | null;
};
export type Substitution = { category: string; lost: { brand: string; pp: number }[]; gained: { brand: string; pp: number }[] };
/** Assunto do fator: separa a leitura em blocos na tela ("geral" fica no resumo do topo). */
export type InsightArea = "geral" | "venda" | "relacionamento" | "estoque" | "devolucao";
export type Insight = { area: InsightArea; kind: "fator" | "oportunidade" | "alerta" | "sem-dados"; text: string };

/** Devoluções do período por motivo informado na nota (valor, pedidos e peças) e a categoria mais devolvida por ele. */
export type ReturnReason = { reason: string; value: Pair; orders: Pair; qty: Pair; topCategory: string | null };
export type ReturnsFactor = { value: Pair; orders: Pair; /** Devoluções ÷ vendas brutas (0–1). */ rate: Pair; reasons: ReturnReason[]; /** Falso quando a maior parte da comparação não tem motivo no VMSet (antes de fev/2026): não dá para comparar motivo a motivo. */ comparable: boolean };

export type FactorReport = {
  store: StoreRef;
  from: string;
  to: string;
  cmpFrom: string;
  cmpTo: string;
  data: DataStatus;
  trend: "queda" | "crescimento" | "estavel";
  revenue: Pair;
  orders: Pair;
  ticket: Pair;
  customers: Pair;
  qty: Pair;
  /** Quanto da variação veio do número de vendas e quanto do ticket médio. */
  volumeEffect: number;
  ticketEffect: number;
  categories: CategoryFactor[];
  newVsReturning: ProfileFactor[];
  payment: ProfileFactor[];
  /** Perfil novo/recorrente precisa de 12 meses de histórico antes do período. */
  profileHistoryOk: boolean;
  brands: BrandFactor[];
  substitutions: Substitution[];
  returns: ReturnsFactor;
  stockAsOf: string | null;
  insights: Insight[];
};

/* ---------- 4. Compras e remanejamento ---------- */

export type TransferLine = { from: number; fromLabel: string; code: string; description: string; qty: number; sameProduct: boolean; fromCoverDays: number | null };
export type BuyLine = { code: string; description: string; qty: number; soldHere: number; price: number };

export type NeedRow = {
  id: string;
  store: StoreRef;
  brand: string;
  category: string;
  stock: number;
  sold: number;
  /** Média de vendas por mês (30 dias). */
  monthly: number;
  coverMonths: number;
  /** Peças para chegar a 4 meses de estoque. */
  need: number;
  transfers: TransferLine[];
  transferQty: number;
  buy: BuyLine[];
  buyQty: number;
  buyValue: number;
};

export type NoSalesRow = { store: StoreRef; brand: string; category: string; stock: number; value: number };

export type ReplenishSummary = {
  from: string;
  to: string;
  days: number;
  targetMonths: number;
  minOriginMonths: number;
  data: DataStatus;
  groups: number;
  need: number;
  transferQty: number;
  buyQty: number;
  buyValue: number;
  noSalesGroups: number;
  noSalesStock: number;
};

export type Page<T> = { items: T[]; page: number; size: number; total: number };

/* ---------- Estoque das lojas ---------- */

export type CatStats = { stock: number; stockValue: number; sold: number; soldValue: number; idle: number; idleValue: number };
export type StoreStock = StoreRef & { cats: Record<string, CatStats> };
export type StockReport = { from: string; to: string; days: number; data: DataStatus; stockAt: string | null; categories: string[]; stores: StoreStock[] };
export type IdleItem = { code: string; description: string; brand: string; category: string; qty: number; value: number; soldRegion: number };

/* ---------- Visão geral (raio X da empresa) ---------- */

export type Totals = { revenue: number; gross: number; returns: number; orders: number; ticket: number; pieces: number; customers: number };
export type DayPoint = { i: number; day: string; dayCmp: string | null; a: number; b: number | null };
export type Slice = { key: string; a: number; b: number };
export type OverviewStock = { pieces: number; value: number; idlePieces: number; idleValue: number; storesWithoutSales: number };

export type OverviewReport = {
  from: string;
  to: string;
  cmpFrom: string;
  cmpTo: string;
  days: number;
  data: DataStatus;
  totals: { a: Totals; b: Totals };
  daily: DayPoint[];
  regions: Slice[];
  categories: Slice[];
  payments: Slice[];
  stores: StoreRevenue[];
  stock: OverviewStock;
  stockAsOf: string | null;
};
