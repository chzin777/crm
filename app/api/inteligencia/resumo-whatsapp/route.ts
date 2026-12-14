import { requireModule } from "@/lib/api-auth";
import { auditAction } from "@/lib/audit-log";
import { normalizePhone } from "@/lib/meta-whatsapp";
import { buildSummary, createSummaryTemplate, getSummarySettings, saveSummarySettings, sendSummary, templateStatus } from "@/lib/inteligencia/daily-summary";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Configuração do resumo diário + situação do modelo na Meta + prévia com os números de ontem. */
export async function GET() {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  const [settings, template, preview] = await Promise.all([
    getSummarySettings(),
    templateStatus().catch((error) => ({ status: null, error: errorText(error) })),
    buildSummary().catch((error) => {
      console.error("[inteligencia/resumo] prévia:", error);
      return null;
    }),
  ]);
  return Response.json({ settings, template, preview });
}

/** Salva horário, números e se o envio automático está ligado. */
export async function PUT(request: Request) {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  const body = (await request.json().catch(() => null)) as { enabled?: unknown; hour?: unknown; phones?: unknown } | null;
  const hour = Number(body?.hour);
  if (!Number.isInteger(hour) || hour < 5 || hour > 22) return Response.json({ error: "Escolha um horário entre 5h e 22h." }, { status: 400 });
  const raw = Array.isArray(body?.phones) ? body.phones.map(String) : [];
  const phones: string[] = [];
  for (const phone of raw) {
    if (!phone.trim()) continue;
    try {
      const normalized = normalizePhone(phone);
      if (normalized.length < 12 || normalized.length > 13) throw new Error();
      if (!phones.includes(normalized)) phones.push(normalized);
    } catch {
      return Response.json({ error: `Número inválido: ${phone}` }, { status: 400 });
    }
  }
  if (phones.length > 10) return Response.json({ error: "Até 10 números." }, { status: 400 });
  if (body?.enabled === true && phones.length === 0) return Response.json({ error: "Informe pelo menos um número para ligar o envio." }, { status: 400 });
  return Response.json({ settings: await saveSummarySettings({ enabled: body?.enabled === true, hour, phones }) });
}

/** ?acao=modelo envia o modelo para aprovação da Meta; ?acao=teste manda o resumo agora para os números salvos. */
export async function POST(request: Request) {
  const guard = await requireModule("inteligencia");
  if (guard.response) return guard.response;
  const action = new URL(request.url).searchParams.get("acao");
  if (action === "modelo" || action === "teste") await auditAction(guard.user, action === "modelo" ? "Enviou o modelo do resumo diário para aprovação da Meta" : "Enviou o resumo diário de teste no WhatsApp");
  try {
    if (action === "modelo") {
      const result = await createSummaryTemplate();
      return Response.json({ template: { status: result.status } });
    }
    if (action === "teste") {
      const settings = await getSummarySettings();
      if (settings.phones.length === 0) return Response.json({ error: "Salve pelo menos um número antes do teste." }, { status: 400 });
      const template = await templateStatus();
      if (template.status !== "APPROVED") return Response.json({ error: "O modelo ainda não foi aprovado pela Meta." }, { status: 409 });
      const { sent, failed } = await sendSummary(settings.phones);
      return Response.json({ sent, failed });
    }
    return Response.json({ error: "Ação desconhecida." }, { status: 400 });
  } catch (error) {
    console.error("[inteligencia/resumo]", error);
    return Response.json({ error: `Não foi possível concluir: ${errorText(error)}` }, { status: 502 });
  }
}
