import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("modal de detalhes do atendimento (/atendentes)", () => {
  const dashboard = readFileSync("components/attendants/AttendantDashboard.tsx", "utf8");
  const dialog = readFileSync("components/EntityDialog.tsx", "utf8");

  it("abre centralizado (não como gaveta à direita)", () => {
    const detail = dashboard.slice(dashboard.indexOf('titleId="attendance-detail-title"'), dashboard.indexOf("</EntityDialog>", dashboard.indexOf('titleId="attendance-detail-title"')));
    expect(detail).toContain('size="center"');
    expect(detail).not.toContain('size="drawer"');
    expect(detail).toContain("overflow-y-auto");
  });

  it("overlay centraliza nos dois eixos com margem simétrica e largura até 768 px", () => {
    expect(dialog).toContain('"justify-center items-center p-2 sm:p-4"');
    expect(dialog).toContain('size === "center" ? "max-w-3xl"');
    expect(dialog).toContain("createPortal(dialog, document.body)");
  });
});
