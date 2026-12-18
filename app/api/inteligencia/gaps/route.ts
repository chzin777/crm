import { requireModule } from "@/lib/api-auth";
import { report } from "@/lib/inteligencia/api";
import { gapReport } from "@/lib/inteligencia/reports/gaps";

export async function GET(request: Request) {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  return report(request, "gaps", "", (p) => gapReport(p));
}
