import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("modal de detalhes do atendimento (/atendentes)", () => {
  const dashboard = readFileSync("components/attendants/AttendantDashboard.tsx", "utf8");
  const dialog = readFileSync("components/EntityDialog.tsx", "utf8");

  it("abre centralizado (não como gaveta à direita)", () => {
    const detail = dashboard.slice(dashboard.indexOf('titleId="attendance-detail-title"'), dashboard.indexOf("</EntityDialog>", dashboard.indexOf('titleId="attendance-detail-title"')));
    expect(detail).toContain('size="center"');
    expect(detail).not.toContain('size="drawer"');
    expect(detail).toContain("<DetailTabs key={detail.id} detail={detail} />");
  });

  it("overlay centraliza nos dois eixos com margem simétrica e largura até 768 px", () => {
    expect(dialog).toContain('"justify-center items-center p-2 sm:p-4"');
    expect(dialog).toContain('size === "center" ? `${fixedHeight ? "h-[min(720px,90dvh)] " : ""}max-w-3xl`');
    expect(dialog).toContain("createPortal(dialog, document.body)");
  });
});

describe("modal de detalhes em abas com tamanho fixo", () => {
  const dashboard = readFileSync("components/attendants/AttendantDashboard.tsx", "utf8");

  it("abas Resumo, Pedido VMSet e Conversa com altura fixa e rolagem interna", () => {
    expect(dashboard).toContain('size="center" fixedHeight');
    expect(dashboard).toContain('{ id: "resumo", label: "Resumo"');
    expect(dashboard).toContain('{ id: "pedido", label: "Pedido VMSet"');
    expect(dashboard).toContain('{ id: "conversa", label: "Conversa"');
    expect(dashboard).toContain('role="tabpanel"');
    expect(dashboard).toContain("min-h-0 flex-1 overflow-y-auto");
  });
});
