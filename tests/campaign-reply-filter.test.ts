import { describe, expect, it } from "vitest";
import { filterReplies, groupReplies, hasReplyFilter, isNegativeReply } from "@/lib/campaign-reply-filter";

const now = Date.parse("2026-12-09T12:00:00Z");
const recent = new Date(now - 3_600_000).toISOString();
const old = new Date(now - 3 * 86_400_000).toISOString();
const items = [
  { contactId: "a", reply: "Sim", lastInboundAt: recent },
  { contactId: "b", reply: "sim!!", lastInboundAt: old },
  { contactId: "c", reply: "Quero saber mais", lastInboundAt: recent },
  { contactId: "d", reply: "Quero saber mais", lastInboundAt: old },
  { contactId: "e", reply: "SAIR", lastInboundAt: recent },
  { contactId: "f", reply: "Não tenho interesse", lastInboundAt: old },
  { contactId: "g", reply: "Tem armação da Ray-Ban em promoção?", lastInboundAt: recent },
  { contactId: "h", reply: "[mídia enviada]", lastInboundAt: recent },
];

describe("campaign reply filters", () => {
  it("groups the most frequent answers ignoring accents, case and punctuation", () => {
    const groups = groupReplies(items);
    expect(groups.map((group) => [group.key, group.count])).toEqual([["QUERO SABER MAIS", 2], ["SIM", 2]]);
    expect(groups.find((group) => group.key === "SIM")?.label).toBe("Sim");
  });

  it("detects refusals and opt-out commands", () => {
    expect(isNegativeReply("SAIR")).toBe(true);
    expect(isNegativeReply("não tenho interesse")).toBe(true);
    expect(isNegativeReply("Cancelar recebimento")).toBe(true);
    expect(isNegativeReply("Sim")).toBe(false);
  });

  it("filters by group, keyword, negatives and 24h window", () => {
    expect(filterReplies(items, { group: "sim" }, now).map((item) => item.contactId)).toEqual(["a", "b"]);
    expect(filterReplies(items, { text: "rayban" }, now).map((item) => item.contactId)).toEqual(["g"]);
    expect(filterReplies(items, { text: "armacao" }, now).map((item) => item.contactId)).toEqual(["g"]);
    expect(filterReplies(items, { excludeNegative: true }, now).map((item) => item.contactId)).toEqual(["a", "b", "c", "d", "g", "h"]);
    expect(filterReplies(items, { group: "quero saber mais", window: "inside" }, now).map((item) => item.contactId)).toEqual(["c"]);
    expect(filterReplies(items, { group: "quero saber mais", window: "outside" }, now).map((item) => item.contactId)).toEqual(["d"]);
    expect(hasReplyFilter({ window: "all" })).toBe(false);
  });
});
