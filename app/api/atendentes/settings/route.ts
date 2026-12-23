import { requireModule } from "@/lib/api-auth";
import { canConfigureAttendance } from "@/lib/attendants/access";
import { readAttendanceSettings } from "@/lib/attendants/service";
import { equivalentPercent, rewardError } from "@/lib/attendants/reward";
import { GENERAL_BLOCK, saveBlock } from "@/lib/attendants/reward-store";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const guard = await requireModule("atendentes");
  if (guard.response) return guard.response;
  try {
    return Response.json({ settings: await readAttendanceSettings() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[atendentes] falha ao carregar regras:", error);
    return Response.json({ error: "Não foi possível carregar as regras de apuração." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const guard = await requireModule("atendentes");
  if (guard.response) return guard.response;
  if (!(await canConfigureAttendance(guard.user.id))) {
    return Response.json({ error: "Sem permissão para alterar as regras (Permissões: Configurar metas e regras)." }, { status: 403 });
  }

  let body: { attributionWindowDays?: unknown; commissionMode?: unknown; commissionValue?: unknown; commissionStep?: unknown };
  try {
    body = await request.json() as typeof body;
  } catch {
    return Response.json({ error: "Corpo da solicitação inválido." }, { status: 400 });
  }
  const windowDays = body.attributionWindowDays;
  const mode = body.commissionMode;
  const value = body.commissionValue;
  if (windowDays !== undefined && windowDays !== 7 && windowDays !== 15) {
    return Response.json({ error: "A janela de atribuição deve ser de 7 ou 15 dias." }, { status: 400 });
  }
  if (mode !== undefined && mode !== "sale" && mode !== "percentage" && mode !== "block") {
    return Response.json({ error: "Regra de premiação inválida." }, { status: 400 });
  }
  if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1_000_000)) {
    return Response.json({ error: "Informe um valor de premiação válido." }, { status: 400 });
  }
  if (mode === "percentage" && typeof value === "number" && value > 100) {
    return Response.json({ error: "A comissão percentual não pode exceder 100%." }, { status: 400 });
  }
  if (windowDays === undefined && mode === undefined && value === undefined) {
    return Response.json({ error: "Informe ao menos uma regra para atualizar." }, { status: 400 });
  }

  try {
    const existing = await readAttendanceSettings();
    const rule = {
      mode: mode === undefined ? existing.commissionMode : mode,
      value: value === undefined ? existing.commissionValue : value,
      step: typeof body.commissionStep === "number" ? body.commissionStep : existing.commissionStep,
    };
    const invalid = rewardError(rule.mode, rule.value, rule.step);
    if (invalid) return Response.json({ error: invalid.error }, { status: 400 });
    const block = rule.mode === "block" && rule.step ? { value: rule.value, step: rule.step } : null;
    await prisma.$transaction([
      prisma.attendanceSaleSetting.update({
        where: { id: "default" },
        data: {
          attributionWindowDays: windowDays === undefined ? existing.attributionWindowDays : windowDays,
          commissionMode: block ? "percentage" : rule.mode,
          commissionValue: block ? equivalentPercent(block) : rule.value,
          lastSyncAt: null,
        },
      }),
      saveBlock(GENERAL_BLOCK, block),
    ]);
    return Response.json({ settings: await readAttendanceSettings() });
  } catch (error) {
    console.error("[atendentes] falha ao salvar regras:", error);
    return Response.json({ error: "Não foi possível salvar as regras de apuração." }, { status: 500 });
  }
}
