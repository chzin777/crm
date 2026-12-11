import { requireModule } from "@/lib/api-auth";
import { report } from "@/lib/inteligencia/api";
import { factorReport } from "@/lib/inteligencia/reports/revenue";

export async function GET(request: Request) {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  const loja = Number(new URL(request.url).searchParams.get("loja"));
  if (!Number.isInteger(loja) || loja <= 0) return Response.json({ error: "Informe a loja." }, { status: 400 });
  return report(request, "fatores", String(loja), async (p) => {
    const result = await factorReport(p, loja);
    if (!result) throw new Error(`loja ${loja} não encontrada`);
    return result;
  });
}
