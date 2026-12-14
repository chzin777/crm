import { describe, expect, it } from "vitest";
import { createBlock, ensureUnsubscribe, formatInline, htmlToText, isValidEmail, parseDesign, personalize, renderEmailHtml, safeUrl, UNSUBSCRIBE_PLACEHOLDER } from "@/lib/email-marketing/blocks";
import { computeUsage, estimateDays } from "@/lib/email-marketing/limits";
import { EMAIL_STARTERS } from "@/lib/email-marketing/starters";

describe("e-mail marketing: blocos", () => {
  it("escapa HTML do texto e aceita negrito, itálico e links seguros", () => {
    const html = formatInline("<script>x</script> **oi** *ok* [site](https://a.com) [mal](javascript:alert(1))", "#00f");
    expect(html).not.toContain("<script>");
    expect(html).toContain("<strong>oi</strong>");
    expect(html).toContain("<em>ok</em>");
    expect(html).toContain('href="https://a.com"');
    expect(html).not.toContain("javascript:");
  });

  it("bloqueia javascript: e completa domínio sem protocolo", () => {
    expect(safeUrl("javascript:alert(1)")).toBe("");
    expect(safeUrl("oticasbrasil.com.br/ofertas")).toBe("https://oticasbrasil.com.br/ofertas");
    expect(safeUrl("{{descadastrar_url}}")).toBe("{{descadastrar_url}}");
  });

  it("todo modelo pronto gera documento completo com link de descadastro", () => {
    for (const starter of EMAIL_STARTERS) {
      const html = renderEmailHtml(starter.design(), { preheader: starter.preheader, title: starter.subject });
      expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
      expect(html).toContain(UNSUBSCRIBE_PLACEHOLDER);
    }
  });

  it("HTML à mão ganha o rodapé de descadastro só quando falta", () => {
    expect(ensureUnsubscribe("<html><body><p>oi</p></body></html>")).toMatch(/Descadastrar<\/a><\/td><\/tr><\/table><\/body>/);
    const own = `<a href="${UNSUBSCRIBE_PLACEHOLDER}">sair</a>`;
    expect(ensureUnsubscribe(own)).toBe(own);
  });

  it("troca variáveis escapando no corpo e mantém desconhecidas", () => {
    const data = { nome: "MARIA <b>SOUZA</b>", email: "m@x.com", unsubscribeUrl: "https://crm/e/sair?t=1" };
    expect(personalize("Oi {{primeiro_nome}} {{nome}} {{outra}}", data, true)).toBe("Oi Maria MARIA &lt;b&gt;SOUZA&lt;/b&gt; {{outra}}");
    expect(personalize("{{primeiro_nome}}, oferta", { ...data, nome: "" }, false)).toBe("cliente, oferta");
  });

  it("valida e-mails e lê design salvo com tolerância", () => {
    expect(isValidEmail("a@b.com")).toBe(true);
    expect(isValidEmail("a@b")).toBe(false);
    expect(isValidEmail("sem email")).toBe(false);
    const design = parseDesign({ blocks: [createBlock("text"), { type: "inexistente" }, null] });
    expect(design.blocks).toHaveLength(1);
    expect(design.theme.background).toBeTruthy();
  });

  it("gera versão em texto com os links", () => {
    expect(htmlToText('<p>Oi <a href="https://a.com">aqui</a></p><br>fim')).toBe("Oi aqui (https://a.com)\n\nfim");
  });
});

describe("e-mail marketing: cota", () => {
  it("desconta a reserva do sistema e respeita o menor limite", () => {
    const usage = computeUsage(900, 10, new Date("2026-12-14T12:00:00Z"));
    expect(usage.availableMonth).toBe(1000 - 20 - 900);
    expect(usage.availableToday).toBe(90);
    expect(usage.available).toBe(80);
  });

  it("estima os dias pelo limite diário", () => {
    const usage = computeUsage(0, 0, new Date("2026-12-01T12:00:00Z"));
    expect(estimateDays(50, usage, new Date("2026-12-01T12:00:00Z"))).toBe(1);
    expect(estimateDays(250, usage, new Date("2026-12-01T12:00:00Z"))).toBe(3);
  });
});
