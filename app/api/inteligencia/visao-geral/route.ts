import { requireModule } from "@/lib/api-auth";
import { report } from "@/lib/inteligencia/api";
import { overviewReport } from "@/lib/inteligencia/reports/overview";

const REGIONS = ["GO", "DF", "TO"];

/** Raio X da empresa no período escolhido (tela inicial de /inteligencia), da rede toda ou de uma região. */
export async function GET(request: Request) {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  const asked = new URL(request.url).searchParams.get("regiao") ?? "";
  const region = REGIONS.includes(asked) ? asked : null;
  return report(request, "visao-geral", region ?? "todas", (p) => overviewReport(p, region));
}
