import { escapeHtml } from "@/lib/email-marketing/blocks";

const LOGO_URL = "https://crm.oticasbrasil.com.br/logos/logo-login-oticas-brasil.png";
const COLOR = { navy: "#061748", blue: "#4156b8", lime: "#C4D600", ink: "#0b1736", text: "#4a5671", muted: "#6b7590", line: "#e9ecf2", soft: "#f5f7fb", page: "#eef1f6" };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

/** E-mail de redefinição de senha: tabelas e estilo inline para abrir igual no Gmail, Outlook e celular. */
export function buildResetPasswordEmail({ name, url }: { name?: string | null; url: string }) {
  const firstName = name?.trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Olá, ${firstName}!` : "Olá!";
  const href = escapeHtml(url);

  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><meta name="color-scheme" content="light only"><title>Redefinição de senha</title>
<style>@media (max-width:600px){.pad{padding-left:24px!important;padding-right:24px!important}.title{font-size:23px!important}.btn{width:100%!important}.btn a{display:block!important;text-align:center!important}}</style></head>
<body style="margin:0;padding:0;background:${COLOR.page};-webkit-font-smoothing:antialiased;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Crie uma nova senha para entrar no CRM. O link vale por 1 hora.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLOR.page};"><tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
<tr><td class="pad" bgcolor="${COLOR.navy}" style="background:${COLOR.navy};border-radius:18px 18px 0 0;padding:28px 40px;">
  <img src="${LOGO_URL}" width="156" alt="Óticas Brasil" style="display:block;width:156px;height:auto;border:0;color:#ffffff;font:700 20px ${FONT};">
</td></tr>
<tr><td bgcolor="${COLOR.lime}" style="height:4px;background:${COLOR.lime};line-height:4px;font-size:0;">&nbsp;</td></tr>
<tr><td class="pad" bgcolor="#ffffff" style="background:#ffffff;padding:40px 40px 36px;">
  <h1 class="title" style="margin:0 0 20px;font:800 27px/1.25 ${FONT};letter-spacing:-0.4px;color:${COLOR.ink};">Crie uma nova senha</h1>
  <p style="margin:0 0 8px;font:600 16px/1.6 ${FONT};color:${COLOR.ink};">${escapeHtml(greeting)}</p>
  <p style="margin:0 0 28px;font:400 16px/1.6 ${FONT};color:${COLOR.text};">Recebemos um pedido para redefinir a senha da sua conta no CRM Óticas Brasil. Clique no botão abaixo para escolher a nova senha.</p>
  <table role="presentation" class="btn" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${COLOR.navy}" style="background:${COLOR.navy};border-radius:12px;">
    <a href="${href}" target="_blank" style="display:inline-block;padding:17px 34px;font:700 16px/1 ${FONT};color:#ffffff;text-decoration:none;border-radius:12px;">Criar nova senha</a>
  </td></tr></table>
  <p style="margin:16px 0 30px;font:400 14px/1.5 ${FONT};color:${COLOR.muted};">O link vale por <strong style="color:${COLOR.ink};">1 hora</strong>.</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${COLOR.soft}" style="background:${COLOR.soft};border-radius:12px;padding:18px 20px;font:400 14px/1.6 ${FONT};color:${COLOR.text};">
    <strong style="color:${COLOR.ink};">Não foi você?</strong><br>Se você não fez esse pedido, ignore este e-mail. Sua senha continua a mesma.
  </td></tr></table>
</td></tr>
<tr><td class="pad" bgcolor="#ffffff" style="background:#ffffff;border-top:1px solid ${COLOR.line};border-radius:0 0 18px 18px;padding:22px 40px 26px;font:400 12px/1.6 ${FONT};color:${COLOR.muted};">
  O botão não abriu? Copie e cole este endereço no navegador:<br>
  <a href="${href}" target="_blank" style="color:${COLOR.blue};text-decoration:underline;word-break:break-all;">${href}</a>
</td></tr>
<tr><td align="center" style="padding:22px 24px 0;font:400 12px/1.6 ${FONT};color:${COLOR.muted};">Óticas Brasil · E-mail automático do CRM</td></tr>
</table></td></tr></table></body></html>`;

  const text = `${greeting}

Recebemos um pedido para redefinir a senha da sua conta no CRM Óticas Brasil.

Crie uma nova senha neste link (vale por 1 hora):
${url}

Se você não fez esse pedido, ignore este e-mail. Sua senha continua a mesma.

Óticas Brasil`;

  return { subject: "Redefinição de senha - CRM Óticas Brasil", html, text };
}
