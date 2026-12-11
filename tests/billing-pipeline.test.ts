import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { groupCustomers, titleEligibility, type BillingFilters, type CallLookup, type CallRecord, type Receivable, type StageRule } from "@/lib/billing/rules";
import {
  buildBillingPipeline, buildConfiguredPipeline, buildTimeline, customerStage, defaultPipelineStages, regularizedFromDispatches, sanitizePipelineStages, stageIndicators, stageShortcuts,
  timelineWarnings, triggerLabel, triggerShortcuts, type DispatchRecord, type PipelineStageConfig,
} from "@/lib/billing/pipeline";
import { filtersFromQuery, defaultFilters } from "@/components/financeiro/shared";

const TODAY = "2026-11-30";
const NOW = new Date("2026-11-30T15:00:00Z");
const call1: StageRule = { callNumber: 1, daysOverdue: 1, minIntervalDays: 0 };
const call2: StageRule = { callNumber: 2, daysOverdue: 15, minIntervalDays: 7 };
const rules = { call1, call2, criticalDays: 60 };

let seq = 0;
const title = (patch: Partial<Receivable>): Receivable => ({
  id: `t${++seq}`, cpf: "11122233344", name: "MARIA DA SILVA", mobile: "(62) 99812-3344", phone: "", number: String(900 + seq), installment: "1", due: "2026-11-10",
  amount: 100, paid: null, store: "LJ 13", storeCode: "13", invoice: "", issuedAt: "2026-05-01", position: "Aberto", ...patch,
});
const filters = (patch: Partial<BillingFilters> = {}): BillingFilters => ({ dueFrom: "2026-01-01", dueTo: "2026-12-31", stage: "any", stores: [], ...patch });
const lookup = (records: Record<string, CallRecord> = {}): CallLookup => (titleId, callNumber) => records[`${titleId}:${callNumber}`];
const sent = (days: number): CallRecord => ({ status: "delivered", sentAt: new Date(NOW.getTime() - days * 86_400_000).toISOString() });

describe("separação da página da régua", () => {
  it("exibe abas dedicadas e mantém cada responsabilidade em painel próprio (sem a antiga aba Chamadas)", () => {
    const page = readFileSync("app/financeiro/regua/page.tsx", "utf8");
    expect(page).toContain('id: "regua"');
    expect(page).not.toContain('id: "chamadas"');
    expect(page).toContain('id: "timeline"');
    expect(page).toContain('role="tabpanel" id="regua-panel-regua"');
    expect(page).not.toContain('id="regua-panel-chamadas"');
    expect(page).toContain('role="tabpanel" id="regua-panel-timeline"');
    // Modelos são criados/editados em /modelos; a etapa só vincula um aprovado.
    expect(page).toContain("function StageMessage(");
    expect(page).toContain('href="/modelos"');
  });

  it("switch da etapa: ligado = Ativo, desligado = Inativo, gravado na hora; excluir em cada etapa", () => {
    const page = readFileSync("app/financeiro/regua/page.tsx", "utf8");
    expect(page).toContain('{checked ? "Ativo" : "Inativo"}');
    expect(page).toContain("async function toggleActive(");
    expect(page).toContain("aria-label={`Excluir ${stage.name}`}");
    expect(page).toContain("/api/financeiro/regua?impact=");
  });

  it("a alternância usa estado comum, preservando o stage carregado em todos os blocos", () => {
    const page = readFileSync("app/financeiro/regua/page.tsx", "utf8");
    expect(page).toContain('const [activeTab, setActiveTab] = useState<ReguaTab>("regua")');
    expect(page).toContain("const [stages, setStages] = useState<Stage[] | null>(null)");
    expect(page).toContain("onClick={() => setActiveTab(tab.id)}");
    expect(page).toContain("setStages((list)");
    // Régua em fluxo vertical guiado: explicação (o que é / faz / não faz), etapas em ordem e editor por etapa.
    expect(page).toContain("function ReguaGuide(");
    expect(page).toContain("function ReguaFlow(");
    expect(page).toContain("function StageEditor(");
    expect(page).toContain("O que não faz");
    expect(page).toContain('aria-label="Momento do disparo"');
    expect(page).not.toContain("function RuleTable(");
    expect(page).toContain("aria-label={`Pré-visualização do WhatsApp do modelo ${label}`}");
    expect(page).toContain("Salvar alterações");
  });

  it("aba Pipeline mostra só o pipeline editável (sem linha do tempo), com filtros só nela", () => {
    const page = readFileSync("app/financeiro/regua/page.tsx", "utf8");
    expect(page).not.toContain("Linha do tempo");
    expect(page).not.toContain("function TimelineStage");
    expect(page).not.toContain("function DueCard");
    expect(page).toContain('{ id: "timeline", label: "Pipeline"');
    expect(page).toContain('aria-label="Pipeline de cobrança"');
    expect(page).toContain("Editar etapas");
    expect(page).toContain('showFilters && activeTab === "timeline"');
    // Pipeline contínuo da esquerda para a direita.
    expect(page).toContain("flex min-w-0 flex-nowrap items-stretch gap-3 overflow-x-auto");
    expect(page).not.toContain("sm:grid-cols-2 2xl:grid-cols-3");
  });
});

describe("linha do tempo da régua", () => {
  it("gatilho antes/depois do vencimento e ordem dos marcos", () => {
    expect(triggerLabel(-3)).toBe("3 dias antes do vencimento");
    expect(triggerLabel(0)).toBe("No dia do vencimento");
    expect(triggerLabel(1)).toBe("1 dia após o vencimento");
    const marks = buildTimeline([
      { callNumber: 2, name: "2ª Chamada", daysOverdue: 5, minIntervalDays: 7, isActive: true },
      { callNumber: 1, name: "Lembrete", daysOverdue: -2, minIntervalDays: 0, isActive: true },
    ]);
    expect(marks.map((mark) => mark.label)).toEqual(["Lembrete", "Vencimento", "2ª Chamada"]);
    // 2ª chamada: gatilho 5, mas só depois de 1ª (−2) + 7 dias → dia 5 efetivo; com intervalo maior, empurra.
    expect(marks[2].day).toBe(5);
    expect(buildTimeline([{ callNumber: 1, name: "1ª", daysOverdue: 1, minIntervalDays: 0, isActive: true }, { callNumber: 2, name: "2ª", daysOverdue: 3, minIntervalDays: 10, isActive: true }])[2].day).toBe(11);
  });

  it("avisa quando a 2ª atropelaria a 1ª", () => {
    expect(timelineWarnings([{ callNumber: 1, name: "", daysOverdue: 10, minIntervalDays: 0, isActive: true }, { callNumber: 2, name: "", daysOverdue: 5, minIntervalDays: 0, isActive: true }])).toHaveLength(2);
    expect(timelineWarnings([{ callNumber: 1, name: "", daysOverdue: 1, minIntervalDays: 0, isActive: true }, { callNumber: 2, name: "", daysOverdue: 15, minIntervalDays: 7, isActive: true }])).toEqual([]);
  });

  it("etapas extras: 3ª chamada acumula o intervalo após a 2ª e avisa quando atropela", () => {
    const stages = [
      { callNumber: 1, name: "1ª", daysOverdue: 1, minIntervalDays: 0, isActive: true },
      { callNumber: 2, name: "2ª", daysOverdue: 15, minIntervalDays: 7, isActive: true },
      { callNumber: 3, name: "3ª", daysOverdue: 20, minIntervalDays: 10, isActive: true },
    ];
    expect(buildTimeline(stages).map((mark) => mark.day)).toEqual([0, 1, 15, 25]);
    expect(timelineWarnings(stages)).toEqual([]);
    expect(timelineWarnings([...stages.slice(0, 2), { ...stages[2], daysOverdue: 10 }])).toEqual(["A 3ª chamada dispara no mesmo dia ou antes da 2ª: aumente o gatilho da 3ª."]);
  });

  it("lembrete antes do vencimento: título a vencer fica apto N dias antes", () => {
    const [group] = groupCustomers([title({ due: "2026-12-02" })], filters(), TODAY, lookup());
    expect(group.titles[0].daysFromDue).toBe(-2);
    expect(titleEligibility(group.titles[0], { callNumber: 1, daysOverdue: -3, minIntervalDays: 0 }, NOW)).toBe(true);
    expect(titleEligibility(group.titles[0], { callNumber: 1, daysOverdue: -1, minIntervalDays: 0 }, NOW)).toBe("not_ready");
  });

  it("intervalo entre chamadas: 2ª só depois da 1ª entregue + intervalo", () => {
    const a = title({ due: "2026-11-01" });
    const [group] = groupCustomers([a], filters(), TODAY, lookup({ [`${a.id}:1`]: sent(3) }));
    expect(titleEligibility(group.titles[0], call2, NOW)).toBe("not_ready");
    const [later] = groupCustomers([a], filters(), TODAY, lookup({ [`${a.id}:1`]: sent(8) }));
    expect(titleEligibility(later.titles[0], call2, NOW)).toBe(true);
  });
});

describe("pipeline de cobrança: estágios, contagens e R$", () => {
  const customers = () => {
    const pre = title({ cpf: "1", due: "2026-12-05", amount: 50 });
    const firstNew = title({ cpf: "2", due: "2026-11-25", amount: 200 });
    const waiting = title({ cpf: "3", due: "2026-11-01", amount: 300 });
    const ready2 = title({ cpf: "4", due: "2026-11-01", amount: 400 });
    const got2 = title({ cpf: "5", due: "2026-11-05", amount: 500 });
    const critical = title({ cpf: "6", due: "2026-09-01", amount: 600, mobile: "123" });
    const critical2 = title({ cpf: "6", due: "2026-09-15", amount: 150, mobile: "123" });
    const calls = lookup({ [`${waiting.id}:1`]: sent(2), [`${ready2.id}:1`]: sent(10), [`${got2.id}:1`]: sent(20), [`${got2.id}:2`]: sent(5) });
    return groupCustomers([pre, firstNew, waiting, ready2, got2, critical, critical2], filters(), TODAY, calls);
  };

  it("cada cliente no estágio certo", () => {
    const stage = Object.fromEntries(customers().map((group) => [group.cpf, customerStage(group, rules, NOW)]));
    expect(stage).toEqual({ 1: "pre_due", 2: "call1", 3: "waiting2", 4: "call2", 5: "call2_sent", 6: "critical" });
  });

  it("quantidade de clientes/títulos e soma em aberto por coluna; regularizados na última", () => {
    const paid = regularizedFromDispatches([
      { cpf: "9", customerName: "JOAO", storeCode: "013", storeName: "LJ 13", titleIds: ["x1", "x2"], amount: 250, callNumber: 1, status: "read", sentAt: "2026-11-20T10:00:00Z" },
    ], new Set());
    const columns = buildBillingPipeline(customers(), rules, NOW, paid);
    const byId = Object.fromEntries(columns.map((column) => [column.id, { customers: column.customers, titles: column.titles, amount: column.amount }]));
    expect(byId).toEqual({
      pre_due: { customers: 1, titles: 1, amount: 50 },
      waiting1: { customers: 0, titles: 0, amount: 0 },
      call1: { customers: 1, titles: 1, amount: 200 },
      waiting2: { customers: 1, titles: 1, amount: 300 },
      call2: { customers: 1, titles: 1, amount: 400 },
      call2_sent: { customers: 1, titles: 1, amount: 500 },
      critical: { customers: 1, titles: 2, amount: 750 },
      paid: { customers: 1, titles: 2, amount: 250 },
    });
    const critical = columns.find((column) => column.id === "critical")!.cards[0];
    expect(critical).toMatchObject({ phoneValid: false, daysLate: 90, amount: 750 });
    expect(columns.find((column) => column.id === "call2")!.cards.map((card) => card.cpf)).toEqual(["4"]);
    expect(columns.find((column) => column.id === "call2_sent")!.cards[0].callStatus).toBe("2ª entregue");
  });

  it("separa aguardando gatilho, aptos para a 1ª e clientes com a 2ª chamada registrada", () => {
    const lateButWaiting = title({ cpf: "a", due: "2026-11-29" });
    const firstEligible = title({ cpf: "b", due: "2026-11-25" });
    const firstSent = title({ cpf: "c", due: "2026-11-20" });
    const secondSent = title({ cpf: "d", due: "2026-11-20" });
    const customers = groupCustomers(
      [lateButWaiting, firstEligible, firstSent, secondSent],
      filters(),
      TODAY,
      lookup({
        [`${firstSent.id}:1`]: sent(2),
        [`${secondSent.id}:1`]: sent(20),
        [`${secondSent.id}:2`]: sent(5),
      })
    );
    const thresholds = { call1: { ...call1, daysOverdue: 5 }, call2 };
    const stages = Object.fromEntries(customers.map((group) => [group.cpf, customerStage(group, thresholds, NOW)]));
    expect(stages).toEqual({ a: "waiting1", b: "call1", c: "waiting2", d: "call2_sent" });
    expect(stageShortcuts("waiting1")).toMatchObject({ query: "stage=none&minDaysLate=1", call: null });
    expect(stageShortcuts("call2_sent")).toMatchObject({ query: "stage=call2", call: null });
  });

  it("regularizado: só envio que saiu e cujos títulos saíram do aberto; um por cliente; respeita loja", () => {
    const base: DispatchRecord = { cpf: "1", customerName: "A", storeCode: "13", storeName: "LJ 13", titleIds: ["a"], amount: 10, callNumber: 1, status: "delivered", sentAt: "2026-11-01T00:00:00Z" };
    const list = regularizedFromDispatches([
      base,
      { ...base, callNumber: 2, sentAt: "2026-11-10T00:00:00Z", amount: 12 },
      { ...base, cpf: "2", titleIds: ["open"] },
      { ...base, cpf: "3", status: "failed" },
      { ...base, cpf: "4", storeCode: "7" },
    ], new Set(["open"]), ["13"]);
    expect(list).toEqual([{ cpf: "1", name: "A", store: "LJ 13", amount: 12, titles: 1, callNumber: 2, sentAt: "2026-11-10T00:00:00Z" }]);
  });

  it("indicadores da etapa: aptos, número inválido, já receberam e disparados", () => {
    const indicators = stageIndicators(customers(), call1, NOW, 42);
    // 1 apto (cliente 2), 1 a vencer (fora da régua), 3 já receberam a 1ª, 1 com número inválido.
    expect(indicators).toMatchObject({ found: 6, eligible: 1, invalidPhone: 1, duplicate: 3, notReady: 1, dispatched: 42, amount: 200 });
  });

  it("atalhos do estágio levam o filtro para inadimplentes e a chamada para a campanha", () => {
    expect(stageShortcuts("critical", 60)).toEqual({ query: "minDaysLate=60", call: 2 });
    expect(stageShortcuts("paid")).toEqual({ query: null, call: null });
    const parsed = filtersFromQuery("?stage=call1&minDaysLate=60&store=007&dueFrom=2026-01-01", defaultFilters());
    expect(parsed).toMatchObject({ stage: "call1", minDaysLate: "60", stores: ["007"], dueFrom: "2026-01-01" });
    const page = readFileSync("app/financeiro/regua/page.tsx", "utf8");
    expect(page).toContain("w-[min(272px,82vw)] shrink-0 snap-start");
    expect(page).toContain("/api/financeiro/regua/pipeline");
  });
});

describe("pipeline editável: etapas e gatilhos de entrada automática", () => {
  const ruleMap = new Map<number, StageRule>([[1, call1], [2, call2]]);
  const groups = () => {
    const pre = title({ cpf: "p", due: "2026-12-05", amount: 50 });
    const late10 = title({ cpf: "l", due: "2026-11-20", amount: 100 });
    const late90 = title({ cpf: "c", due: "2026-09-01", amount: 900 });
    const got1 = title({ cpf: "s", due: "2026-11-25", amount: 70 });
    return groupCustomers([pre, late10, late90, got1], filters(), TODAY, lookup({ [`${got1.id}:1`]: sent(1) }));
  };

  it("padrão: classificação igual à do pipeline fixo e contagens/R$ por coluna", () => {
    const { columns, unassigned } = buildConfiguredPipeline(groups(), defaultPipelineStages(60), ruleMap, NOW);
    expect(unassigned).toBe(0);
    expect(columns.map((column) => [column.id, column.customers])).toEqual([["pre_due", 1], ["waiting1", 0], ["call1", 1], ["waiting2", 1], ["call2", 0], ["call2_sent", 0], ["critical", 1], ["paid", 0]]);
    expect(columns.find((column) => column.id === "critical")).toMatchObject({ amount: 900, hint: "Atraso de 60 dia(s) ou mais" });
  });

  it("renomear, nova etapa no meio, gatilho próprio e etapa desligada", () => {
    const stages: PipelineStageConfig[] = [
      { id: "a", title: "A vencer", trigger: { kind: "due", maxDaysLate: 0 }, auto: true, campaignCall: null },
      { id: "b", title: "Atrasados", trigger: { kind: "late", minDays: 1 }, auto: true, campaignCall: 1 },
      { id: "x", title: "Atraso 30+", trigger: { kind: "late", minDays: 30 }, auto: true, campaignCall: 2 },
      { id: "d", title: "Já cobrados", trigger: { kind: "sent", call: 1 }, auto: false, campaignCall: null },
    ];
    const { columns, unassigned } = buildConfiguredPipeline(groups(), stages, ruleMap, NOW);
    expect(columns.map((column) => [column.title, column.customers])).toEqual([["A vencer", 1], ["Atrasados", 2], ["Atraso 30+", 1], ["Já cobrados", 0]]);
    expect(unassigned).toBe(0);
    expect(triggerShortcuts(stages[2])).toEqual({ query: "minDaysLate=30", call: 2 });
  });

  it("remover etapa reclassifica pelos gatilhos restantes e avisa quem ficou de fora", () => {
    const stages: PipelineStageConfig[] = [{ id: "c", title: "Crítico", trigger: { kind: "late", minDays: 60 }, auto: true, campaignCall: 2 }];
    const { columns, unassigned } = buildConfiguredPipeline(groups(), stages, ruleMap, NOW);
    expect(columns[0].customers).toBe(1);
    expect(unassigned).toBe(3);
  });

  it("validação da configuração", () => {
    expect(sanitizePipelineStages([])).toEqual({ ok: false, error: "O pipeline precisa de pelo menos uma etapa." });
    expect(sanitizePipelineStages([{ title: " ", trigger: { kind: "late", minDays: 1 } }])).toMatchObject({ ok: false });
    expect(sanitizePipelineStages([{ title: "R1", trigger: { kind: "regularized" } }, { title: "R2", trigger: { kind: "regularized" } }])).toMatchObject({ ok: false, error: "Só uma etapa pode receber os regularizados." });
    const ok = sanitizePipelineStages([{ id: "a", title: "Apto 3ª", trigger: { kind: "eligible", call: 9 }, auto: true }, { id: "a", title: "Dup", trigger: { kind: "late", minDays: 0 } }], 3);
    expect(ok).toMatchObject({ ok: true });
    if (ok.ok) {
      expect(ok.stages[0].trigger).toEqual({ kind: "eligible", call: 3 });
      expect(ok.stages[1].id).not.toBe("a");
      expect(ok.stages[1].trigger).toEqual({ kind: "late", minDays: 1 });
    }
  });
});
