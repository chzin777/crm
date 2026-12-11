import { requireModule } from "@/lib/api-auth";
import { report } from "@/lib/inteligencia/api";
import { stockReport } from "@/lib/inteligencia/reports/stock";

export async function GET(request: Request) {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  return report(request, "estoque", "", (p) => stockReport(p.from, p.to, p.days));
}
