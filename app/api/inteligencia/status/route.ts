import { requireModule } from "@/lib/api-auth";
import { query } from "@/lib/inteligencia/db";
import { historyStart, todayBR, addDays } from "@/lib/inteligencia/sync";

/** Situação do espelho do VMSet: até quando há vendas, estoque de quando, dias pendentes. */
export async function GET() {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  try {
    const [days, state] = await Promise.all([
      query<{ first: string | null; last: string | null; total: string; last_sync: Date | null }>(
        "SELECT to_char(min(dia), 'YYYY-MM-DD') first, to_char(max(dia), 'YYYY-MM-DD') last, count(*) total, max(sincronizado_em) last_sync FROM inteligencia.sync_dia WHERE dia >= $1",
        [historyStart()],
      ),
      query<{ chave: string; valor: string; atualizado_em: Date }>("SELECT chave, valor, atualizado_em FROM inteligencia.sync_estado"),
    ]);
    const start = historyStart();
    const end = addDays(todayBR(), -1);
    const expected = Math.round((new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime()) / 86_400_000) + 1;
    const stock = state.find((s) => s.chave === "estoque");
    return Response.json({
      salesFrom: days[0].first,
      salesTo: days[0].last,
      pendingDays: Math.max(0, expected - Number(days[0].total)),
      lastSalesSync: days[0].last_sync,
      stockAt: stock ? new Date(Number(stock.valor)).toISOString() : null,
    });
  } catch (error) {
    console.error("[status]", error);
    return Response.json({ error: "Banco indisponível" }, { status: 503 });
  }
}
