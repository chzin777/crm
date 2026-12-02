import { requireModule } from "@/lib/api-auth";
import { birthdayRows, brTodayParts } from "@/lib/birthdays-db";
import { BIRTHDAY_RANGES, BIRTHDAY_STATUS_FILTERS, birthdayKpis, filterBirthdays, parseBirthdayPeriod, type BirthdayRange, type BirthdayStatusFilter } from "@/lib/birthdays";

const PAGE_SIZES = [20, 50, 100];
/** Teto da seleção "todos do recorte" (um envio em massa por vez). */
const MAX_SELECT = 2000;

/**
 * /aniversariantes: KPIs (dia, semana, mês e período escolhido), lista do recorte com busca, loja e situação, paginada.
 * `range=periodo&from=AAAA-MM-DD&to=AAAA-MM-DD`: data específica (from = to) ou período de até 366 dias.
 * `ids=1`: só os aptos do recorte filtrado (seleção em lote), até 2.000.
 */
export async function GET(request: Request) {
  const guard = await requireModule("aniversariantes", "campanhas");
  if (guard.response) return guard.response;
  const params = new URL(request.url).searchParams;
  const range: BirthdayRange = BIRTHDAY_RANGES.find((item) => item === params.get("range")) ?? "dia";
  const status: BirthdayStatusFilter = BIRTHDAY_STATUS_FILTERS.find((item) => item === params.get("status")) ?? "todos";
  const search = (params.get("search") ?? "").slice(0, 80);
  const store = params.get("store") ?? "";
  const period = params.has("from") ? parseBirthdayPeriod(params.get("from"), params.get("to")) : null;
  if (range === "periodo" && !period) return Response.json({ error: "Período inválido: escolha datas válidas (fim depois do início, até 366 dias)." }, { status: 400 });
  try {
    const today = brTodayParts();
    const rows = await birthdayRows(today, period);
    const filtered = filterBirthdays(rows, { range, search, store, status });
    if (params.get("ids") === "1") {
      const aptos = filtered.filter((row) => row.status === "apto");
      return Response.json({ data: aptos.slice(0, MAX_SELECT).map((row) => ({ id: row.id, nome: row.nome, telefone: row.telefone })), total: aptos.length, limit: MAX_SELECT });
    }
    const pageSize = PAGE_SIZES.includes(Number(params.get("pageSize"))) ? Number(params.get("pageSize")) : PAGE_SIZES[0];
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const page = Math.min(totalPages, Math.max(1, Math.floor(Number(params.get("page")) || 1)));
    const stores = [...new Set(rows.filter((row) => row.ranges[range] && row.loja).map((row) => row.loja))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    return Response.json({
      today: `${String(today.day).padStart(2, "0")}/${String(today.month).padStart(2, "0")}/${today.year}`,
      kpis: birthdayKpis(rows),
      data: filtered.slice((page - 1) * pageSize, page * pageSize).map((row) => ({ id: row.id, nome: row.nome, telefone: row.telefone, aniversario: row.aniversario, idade: row.idade, loja: row.loja, status: row.status, enviadoEm: row.enviadoEm })),
      pagination: { page, pageSize, total: filtered.length, totalPages, aptos: filtered.filter((row) => row.status === "apto").length },
      stores,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[aniversariantes] falha ao listar:", error);
    return Response.json({ error: "Não foi possível carregar os aniversariantes." }, { status: 500 });
  }
}
