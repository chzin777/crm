import { describe, expect, it } from "vitest";
import { buildResetPasswordEmail } from "@/lib/reset-password-email";

describe("e-mail de redefinição de senha", () => {
  const url = "https://crm.oticasbrasil.com.br/api/auth/reset-password/abc123?callbackURL=%2Fredefinir-senha&x=1";

  it("leva o link no botão e no texto puro", () => {
    const email = buildResetPasswordEmail({ name: "Maria Souza", url });
    expect(email.html).toContain(`href="${url.replace("&", "&amp;")}"`);
    expect(email.text).toContain(url);
    expect(email.html).toContain("Olá, Maria!");
  });

  it("escapa o nome e funciona sem nome", () => {
    expect(buildResetPasswordEmail({ name: "<b>x</b>", url }).html).not.toContain("<b>x</b>");
    expect(buildResetPasswordEmail({ name: " ", url }).html).toContain("Olá!");
  });
});
