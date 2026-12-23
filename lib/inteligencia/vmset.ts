import "server-only";
/** Só no servidor (o token nunca vai para o navegador). API de leitura do VMSet (scripts/vmset-stock-api.py do CRM). Só GET, nunca escreve no ERP. */
const API_URL = () => (process.env.VMSET_STOCK_URL?.trim() || "http://host.docker.internal:9005").replace(/\/$/, "");
const API_TOKEN = () => process.env.VMSET_STOCK_TOKEN?.trim() ?? "";

async function get<T>(path: string, timeoutMs: number): Promise<T> {
  const response = await fetch(`${API_URL()}${path}`, {
    headers: { "x-api-key": API_TOKEN() },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`VMSet ${path}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** [codigo, descricao, referencia, ean, marca, categoria, subcategoria, ncm, cor, material, aro, ponte, garantia, preco, precoMin, precoMax] */
export type ProductRow = [string, string, string | null, string | null, string | null, string | null, string | null, string | null, string | null, string | null, unknown, unknown, unknown, number | null, number | null, number | null];
/** [codigo, unidade, nomeUnidade, disponivel, reservado] */
export type StockRow = [string, string, string, number, number];
export type SaleItem = {
  id: string | null;
  store: string | null;
  order: string | null;
  date: string | null;
  cpf: string | null;
  brand: string | null;
  description: string | null;
  category: string | null;
  quantity: number;
  amount: number;
  payment: string | null;
};
export type ReturnItem = { store: string | null; order: string | null; date: string | null; amount: number; brand: string | null; category: string | null; description: string | null; quantity: number; /** Motivo informado na nota de devolução (cadastro do VMSet). */ reason?: string | null };

export const fetchProducts = () => get<{ at: number; items: ProductRow[] }>("/catalog/products", 180_000);
export const fetchStock = () => get<{ at: number; items: StockRow[] }>("/catalog/stock", 120_000);
/** Só as devoluções do intervalo, com o motivo (completa o histórico espelhado sem reler as vendas). */
export const fetchReturns = (from: string, to: string) => get<{ items: ReturnItem[] }>(`/returns/range?from=${from}&to=${to}`, 120_000);
/** Vendas e devoluções de um intervalo fechado de datas (YYYY-MM-DD, inclusivo), de toda loja que vendeu (all=1; allStores confirma). */
export const fetchSales = (from: string, to: string) =>
  get<{ at: number; items: SaleItem[]; returns?: ReturnItem[]; allStores?: boolean }>(`/sales/range?from=${from}&to=${to}&all=1`, 300_000);
