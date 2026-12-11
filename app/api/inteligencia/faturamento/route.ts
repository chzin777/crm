import { requireModule } from "@/lib/api-auth";
import { report } from "@/lib/inteligencia/api";
import { revenueReport } from "@/lib/inteligencia/reports/revenue";

export async function GET(request: Request) {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  return report(request, "faturamento", "", (p) => revenueReport(p));
}
