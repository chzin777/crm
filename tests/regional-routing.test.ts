import { describe, expect, it } from "vitest";
import { chatScopeRule, nonRegionalQueue, regionFilterWhere, scopeAllows, cepInText, dddOf, decideRegion, keepsRegionalQueue, mentions, readRegionRule, regionalTarget, regionRuleProblems, REGION_RULE_DEFAULTS, TOCANTINS_RULE } from "@/lib/chat/regional-routing";
import { advance, triggerMatches, type EnginePorts, type ExecutionState } from "@/lib/automations/engine";
import { NODE_DEF, outputHandles, sanitizeGraph, validateGraph, type FlowGraph, type FlowNode } from "@/lib/automations/nodes";

const rule = { ...TOCANTINS_RULE, adIds: ["120210000001"] };

describe("regional routing rules (Tocantins as parameters)", () => {
  it("recurring customer wins over every signal except the region DDD", () => {
    expect(decideRegion({ lastPurchaseStoreState: "TO", lastPurchaseStoreName: "LJ 301", phone: "5562999990000" }, rule)).toMatchObject({ region: "in", source: "recorrente" });
    expect(decideRegion({ lastPurchaseStoreState: "GO", contactState: "TO", phone: "5562999990000" }, rule)).toMatchObject({ region: "out", source: "recorrente" });
    expect(decideRegion({ contactStoreState: "TO" }, rule)).toMatchObject({ region: "in", source: "recorrente" });
  });

  it("ad leads by ad id, ad text or the ad's prefilled message", () => {
    expect(decideRegion({ referral: { source_id: "120210000001" }, phone: "5511999990000" }, rule)).toMatchObject({ region: "in", source: "anuncio" });
    expect(decideRegion({ referral: { source_id: "999", headline: "Óculos em Araguaína com 30% off" } }, rule)).toMatchObject({ region: "in", source: "anuncio" });
    expect(decideRegion({ firstMessage: "Olá! Vi o anúncio da loja de Palmas" }, rule)).toMatchObject({ region: "in", source: "anuncio" });
    expect(decideRegion({ firstMessage: "Quero um óculos para ir a Palmas" }, rule).source).not.toBe("anuncio");
    // Expressões de anúncio são parâmetro.
    expect(decideRegion({ firstMessage: "Vim do panfleto de Palmas" }, { ...rule, adMarkers: ["panfleto"] })).toMatchObject({ region: "in", source: "anuncio" });
  });

  it("registration: UF, city and CEP; other UF stops the cascade before the DDD", () => {
    expect(decideRegion({ contactState: "to" }, rule)).toMatchObject({ region: "in", source: "cadastro" });
    expect(decideRegion({ contactCity: "ARAGUAINA" }, rule)).toMatchObject({ region: "in", source: "cadastro" });
    expect(decideRegion({ contactCep: "77015-000" }, rule)).toMatchObject({ region: "in", source: "cadastro" });
    expect(decideRegion({ contactState: "GO", phone: "5562999990000" }, rule)).toMatchObject({ region: "out", source: "cadastro" });
  });

  it("region DDD wins over purchases and registration in another state", () => {
    expect(decideRegion({ contactState: "GO", phone: "5563999990000" }, rule)).toMatchObject({ region: "in", source: "ddd" });
    expect(decideRegion({ lastPurchaseStoreState: "GO", phone: "5563981234567" }, rule)).toMatchObject({ region: "in", source: "ddd" });
  });

  it("DDD signal and each other signal can be turned off", () => {
    expect(decideRegion({ phone: "5563981234567" }, rule)).toMatchObject({ region: "in", source: "ddd" });
    expect(decideRegion({ phone: "5562981234567" }, rule)).toMatchObject({ region: null });
    expect(decideRegion({ phone: "5563981234567" }, { ...rule, useDdd: false }).region).toBeNull();
    expect(decideRegion({ lastPurchaseStoreState: "GO", phone: "5563981234567" }, { ...rule, useRecurring: false })).toMatchObject({ region: "in", source: "ddd" });
    expect(decideRegion({ contactState: "TO" }, { ...rule, useRegistration: false }).region).toBeNull();
  });

  it("works for any region (Goiás example)", () => {
    const go = readRegionRule({ name: "Goiás", uf: "go", queueId: "q-go", cities: "Goiânia, Anápolis", ddds: ["62", "64"], cepFrom: "72800-000", cepTo: "76799-999" });
    expect(go.tag).toBe("Goiás");
    expect(decideRegion({ contactState: "GO" }, go)).toMatchObject({ region: "in" });
    expect(decideRegion({ contactCity: "anapolis" }, go)).toMatchObject({ region: "in" });
    expect(decideRegion({ phone: "5564999990000" }, go)).toMatchObject({ region: "in", source: "ddd" });
    expect(decideRegion({ contactState: "TO" }, go)).toMatchObject({ region: "out" });
  });

  it("triage answers (city or CEP) count only when given", () => {
    expect(decideRegion({ triageText: "sou de porto nacional" }, rule)).toMatchObject({ region: "in", source: "triagem" });
    expect(decideRegion({ triageText: "meu cep é 77818-530" }, rule)).toMatchObject({ region: "in", source: "triagem" });
    expect(decideRegion({ triageText: "moro em Goiânia" }, rule).region).toBeNull();
  });

  it("helpers", () => {
    expect(dddOf("5563999990000")).toBe("63");
    expect(dddOf("123")).toBeNull();
    expect(cepInText("cep 77015000")).toBe("77015000");
    expect(mentions("palmasmart", ["Palmas"])).toBeNull();
    expect(mentions("Sou de ARAGUAÍNA!", ["Araguaína"])).toBe("Araguaína");
  });

  it("falls back to the normal queue without linked or online attendants", () => {
    const base = { rule, queueActive: true, fallbackQueueId: "geral" };
    expect(regionalTarget({ ...base, members: 0, online: 0 })).toMatchObject({ queueId: "geral", routed: false });
    // Padrão: ninguém online, o cliente espera na fila da região (não vaza para outra equipe).
    expect(regionalTarget({ ...base, members: 2, online: 0 })).toMatchObject({ queueId: rule.queueId, routed: true });
    expect(regionalTarget({ ...base, rule: { ...rule, fallbackWhenOffline: true }, members: 2, online: 0 })).toMatchObject({ queueId: "geral", routed: false });
    expect(regionalTarget({ ...base, members: 2, online: 1 })).toMatchObject({ queueId: rule.queueId, routed: true });
    expect(regionalTarget({ ...base, queueActive: false, members: 2, online: 1 })).toMatchObject({ routed: false });
  });

  it("handoff keeps the configured subject queues and named people", () => {
    expect(keepsRegionalQueue({ name: "Vendas", source: "ai" })).toBe(true);
    expect(keepsRegionalQueue({ name: "Atendimento Geral", source: "fallback" })).toBe(true);
    expect(keepsRegionalQueue({ name: "Financeiro", source: "ai" })).toBe(false);
    expect(keepsRegionalQueue({ name: "Pós-venda", source: "fixed" })).toBe(false);
    expect(keepsRegionalQueue({ name: "Vendas", source: "staff" })).toBe(false);
    expect(keepsRegionalQueue({ name: "Vendas", source: "ai" }, ["Vendas"])).toBe(false);
  });

  it("reads node config with safe defaults and validates it", () => {
    const merged = readRegionRule({ name: "Tocantins", ddds: ["(63)", "x"], cepFrom: "77000-000", cepTo: "abc" }, TOCANTINS_RULE);
    expect(merged.botTriage).toBe(false);
    expect(merged.ddds).toEqual(["63"]);
    expect(merged.cepFrom).toBe("77000000");
    expect(merged.cepTo).toBe("77999999");
    expect(regionRuleProblems(readRegionRule({}))).toHaveLength(3);
    expect(regionRuleProblems(TOCANTINS_RULE)).toEqual([]);
    expect(regionRuleProblems(readRegionRule({ name: "X", uf: "TO", queueId: "q", cepFrom: "77000000" }))).toHaveLength(1);
  });
});

const node = (id: string, type: FlowNode["type"], config: Record<string, unknown> = {}): FlowNode => ({ id, type, position: { x: 0, y: 0 }, data: { config: { ...NODE_DEF[type].defaults, ...config } } });

describe("automation: Nova conversa → Rotear por região", () => {
  it("trigger matches every new conversation or only ad leads", () => {
    expect(triggerMatches(node("t", "trigger_conversation_opened"), { type: "trigger_conversation_opened", text: "oi", fromAd: false })).toBe(true);
    expect(triggerMatches(node("t", "trigger_conversation_opened", { onlyAds: true }), { type: "trigger_conversation_opened", text: "oi", fromAd: false })).toBe(false);
    expect(triggerMatches(node("t", "trigger_conversation_opened", { onlyAds: true }), { type: "trigger_conversation_opened", text: "oi", fromAd: true })).toBe(true);
  });

  it("route_region has three outputs, keeps its edges and validates the rule", () => {
    expect(outputHandles("route_region", {})?.map((item) => item.id)).toEqual(["routed", "fallback", "other"]);
    const graph: FlowGraph = {
      nodes: [node("t", "trigger_conversation_opened"), node("r", "route_region", TOCANTINS_RULE), node("n", "add_note", { text: "fora" })],
      edges: [{ id: "a", source: "t", target: "r", sourceHandle: null }, { id: "b", source: "r", target: "n", sourceHandle: "other" }],
    };
    expect(sanitizeGraph(graph).edges.find((edge) => edge.id === "b")?.sourceHandle).toBe("other");
    expect(validateGraph(graph)).toEqual([]);
    expect(validateGraph({ ...graph, nodes: [graph.nodes[0], node("r", "route_region")] }).join(" ")).toContain("Rotear por região");
    expect(REGION_RULE_DEFAULTS.botTriage).toBe(false);
  });

  it("engine follows the outcome and exposes {{regiao}} variables", async () => {
    const graph: FlowGraph = {
      nodes: [node("t", "trigger_conversation_opened"), node("r", "route_region", TOCANTINS_RULE), node("ok", "add_tag", { tag: "{{regiao}}" }), node("no", "add_tag", { tag: "fora" })],
      edges: [{ id: "a", source: "t", target: "r", sourceHandle: null }, { id: "b", source: "r", target: "ok", sourceHandle: "routed" }, { id: "c", source: "r", target: "no", sourceHandle: "other" }],
    };
    const tags: string[] = [];
    const ports = {
      now: () => new Date(), isOptedOut: async () => false, log: async () => undefined,
      addTag: async (_state: ExecutionState, tag: string) => { tags.push(tag); return tag; },
      routeRegion: async (_state: ExecutionState, input: { name: string }) => ({ outcome: "routed" as const, message: "ok", region: input.name, reason: "DDD 63", queueName: "Vendas Tocantins" }),
    } as unknown as EnginePorts;
    const state: ExecutionState = { id: "e", flowId: "f", contactId: "c", conversationId: "cv", currentNodeId: null, context: { vars: {}, startedAt: new Date().toISOString() } };
    const result = await advance(graph, state, ports);
    expect(result.status).toBe("completed");
    expect(tags).toEqual(["Tocantins"]);
    expect(result.state.context.vars["regiao.fila"]).toBe("Vendas Tocantins");
  });
});

describe("regional queue isolation in /chat", () => {
  const regional = ["queue-vendas-tocantins"];
  const thamyres = { id: "t", isAdmin: false, viewAll: true, queueIds: ["geral", "vendas"] };
  const jullyana = { id: "j", isAdmin: false, viewAll: true, queueIds: ["queue-vendas-tocantins"] };
  const admin = { id: "a", isAdmin: true, viewAll: true, queueIds: ["financeiro"] };
  const sees = (actor: typeof thamyres, conversation: { queueId: string | null; assigneeId: string | null }) => scopeAllows(chatScopeRule(actor, regional), actor, conversation);

  it("Tocantins attendant sees only her queue and her own conversations, even with view-all", () => {
    expect(sees(jullyana, { queueId: "queue-vendas-tocantins", assigneeId: null })).toBe(true);
    expect(sees(jullyana, { queueId: "geral", assigneeId: null })).toBe(false);
    expect(sees(jullyana, { queueId: null, assigneeId: null })).toBe(false);
    expect(sees(jullyana, { queueId: "vendas", assigneeId: "j" })).toBe(true);
  });

  it("other attendants with view-all never see the Tocantins queue; admin sees everything", () => {
    expect(sees(thamyres, { queueId: "queue-vendas-tocantins", assigneeId: null })).toBe(false);
    expect(sees(thamyres, { queueId: "financeiro", assigneeId: null })).toBe(true);
    expect(sees(thamyres, { queueId: null, assigneeId: null })).toBe(true);
    expect(sees(thamyres, { queueId: "queue-vendas-tocantins", assigneeId: "t" })).toBe(true);
    expect(sees(admin, { queueId: "queue-vendas-tocantins", assigneeId: null })).toBe(true);
    expect(chatScopeRule({ ...thamyres, viewAll: false }, regional)).toEqual({ mode: "own", team: false });
  });

  it("seller without view-all sees her own and unassigned queue conversations, never another seller's", () => {
    const seller = { ...jullyana, viewAll: false };
    expect(sees(seller, { queueId: "queue-vendas-tocantins", assigneeId: null })).toBe(true);
    expect(sees(seller, { queueId: "queue-vendas-tocantins", assigneeId: "j" })).toBe(true);
    expect(sees(seller, { queueId: "queue-vendas-tocantins", assigneeId: "other" })).toBe(false);
    expect(sees(jullyana, { queueId: "queue-vendas-tocantins", assigneeId: "other" })).toBe(true);
  });

  it("regional queue chosen for an out-of-region customer becomes the general equivalent", () => {
    const queues = [{ id: "geral", name: "Atendimento Geral" }, { id: "vendas", name: "Vendas" }, { id: "queue-vendas-tocantins", name: "Vendas Tocantins" }];
    expect(nonRegionalQueue(queues, regional, "Vendas Tocantins")?.id).toBe("vendas");
    expect(nonRegionalQueue(queues, regional, null)?.id).toBe("geral");
  });
});

describe("store and state filters in /chat", () => {
  it("store filter matches the VMSet store code of the contact", () => {
    expect(regionFilterWhere("13", null)).toEqual([{ contact: { store: "13" } }]);
    expect(regionFilterWhere(null, null)).toEqual([]);
  });

  it("state filter uses the routing tag, the registration UF and, without UF, the store and then the DDD", () => {
    const [where] = regionFilterWhere(null, { uf: "TO", storeCodes: ["301", "307"], ddds: ["63"], tags: ["Tocantins"] });
    const json = JSON.stringify(where);
    expect(json).toContain('"hasSome":["Tocantins"]');
    expect(json).toContain('"equals":"TO"');
    expect(json).toContain('"in":["301","307"]');
    expect(json).toContain('"startsWith":"5563"');
  });
});

describe("regional routing fully parameterized (any state, any team)", () => {
  const multi = readRegionRule({
    name: "Norte", ufs: "TO, ma", queueId: "q-norte", tag: "Norte", ddds: ["63", "99"],
    cepRanges: ["77000-000 a 77999-999", "65000000-65999999", "invalido"],
    channelIds: ["1234567890"], campaignTags: ["TO -"], fallbackQueueId: "q-vendas",
  });

  it("reads lists of UFs, CEP ranges, channels, campaigns and the fallback queue", () => {
    expect(multi.ufs).toEqual(["TO", "MA"]);
    expect(multi.cepRanges).toEqual(["77000000-77999999", "65000000-65999999"]);
    expect(multi.channelIds).toEqual(["1234567890"]);
    expect(multi.fallbackQueueId).toBe("q-vendas");
    expect(regionRuleProblems(multi)).toEqual([]);
    // Configuração antiga (uf + CEP inicial/final) continua valendo.
    expect(readRegionRule({ uf: "TO", cepFrom: "77000000", cepTo: "77999999" })).toMatchObject({ ufs: ["TO"], cepRanges: ["77000000-77999999"] });
  });

  it("decides by channel, campaign, any listed UF and any CEP range", () => {
    expect(decideRegion({ channelId: "1234567890", contactState: "GO" }, multi)).toMatchObject({ region: "in", source: "canal" });
    expect(decideRegion({ campaignName: "TO - Black Friday" }, multi)).toMatchObject({ region: "in", source: "campanha" });
    expect(decideRegion({ conversationTags: ["to -"] }, multi)).toMatchObject({ region: "in", source: "campanha" });
    expect(decideRegion({ contactState: "MA" }, multi)).toMatchObject({ region: "in", source: "cadastro" });
    expect(decideRegion({ contactCep: "65010-000" }, multi)).toMatchObject({ region: "in", source: "cadastro" });
    expect(decideRegion({ contactState: "GO", phone: "5562999990000" }, multi)).toMatchObject({ region: "out" });
    expect(decideRegion({ contactState: "GO", phone: "5563999990000" }, multi)).toMatchObject({ region: "in", source: "ddd" });
  });

  it("uses the configured fallback queue when the region queue cannot attend", () => {
    expect(regionalTarget({ rule: { ...multi, fallbackWhenOffline: true }, queueActive: true, members: 1, online: 0, fallbackQueueId: "atual" })).toMatchObject({ queueId: "q-vendas", routed: false });
    expect(regionalTarget({ rule: { ...multi, fallbackQueueId: "" }, queueActive: true, members: 0, online: 0, fallbackQueueId: "atual" })).toMatchObject({ queueId: "atual" });
  });
});
