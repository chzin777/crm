import { describe, expect, it } from "vitest";
import { DEFAULT_CHAT_SETTINGS, mergeChatSettings } from "@/lib/chat/settings";

describe("intervalo mínimo entre pesquisas NPS", () => {
  it("usa 7 dias quando não configurado", () => {
    expect(DEFAULT_CHAT_SETTINGS.npsCooldownDays).toBe(7);
    expect(mergeChatSettings({}).npsCooldownDays).toBe(7);
  });

  it("respeita o valor salvo, inclusive 0 (sem sugestão)", () => {
    expect(mergeChatSettings({ npsCooldownDays: 15 }).npsCooldownDays).toBe(15);
    expect(mergeChatSettings({ npsCooldownDays: 0 }).npsCooldownDays).toBe(0);
  });

  it("descarta valor inválido", () => {
    expect(mergeChatSettings({ npsCooldownDays: -1 }).npsCooldownDays).toBe(7);
    expect(mergeChatSettings({ npsCooldownDays: "x" }).npsCooldownDays).toBe(7);
    expect(mergeChatSettings({ npsCooldownDays: 500 }).npsCooldownDays).toBe(7);
  });
});
