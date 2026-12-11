import "server-only";
import { cached, dataVersion } from "@/lib/inteligencia/cache";
import { resolvePeriods, type Periods } from "@/lib/inteligencia/periods";

/** Relatórios ficam 30 min no Redis e são recalculados quando chega dado novo do VMSet (versão muda). */
const TTL = 30 * 60;

export async function report<T>(request: Request, name: string, extraKey: string, build: (p: Periods, params: URLSearchParams) => Promise<T>) {
  const params = new URL(request.url).searchParams;
  const periods = resolvePeriods(params);
  if ("error" in periods) return Response.json({ error: periods.error }, { status: 400 });
  try {
    const version = await dataVersion();
    const key = `${name}:${version}:${periods.from}:${periods.to}:${periods.cmpFrom}:${periods.cmpTo}:${extraKey}`;
    const value = await cached(key, TTL, () => build(periods, params));
    return Response.json(value);
  } catch (error) {
    console.error(`[${name}]`, error);
    return Response.json({ error: "Não foi possível montar o relatório agora. Tente de novo em instantes." }, { status: 503 });
  }
}

export const intParam = (params: URLSearchParams, name: string, fallback: number) => {
  const n = Number(params.get(name));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};
