/**
 * Editor de e-mail marketing (/campanhas/email): blocos → HTML de e-mail (tabelas e estilos inline, que funcionam
 * no Gmail, Outlook e celular). Puro, sem banco: usado no editor (prévia) e no envio. Testado em
 * tests/email-marketing.test.ts.
 */

export type Align = "left" | "center" | "right";

export type EmailTheme = {
  /** Fundo da página (fora do cartão de 600 px). */
  background: string;
  /** Fundo do cartão de conteúdo. */
  contentBackground: string;
  textColor: string;
  linkColor: string;
  fontFamily: string;
  /** Cantos do cartão de conteúdo (px). */
  radius: number;
};

type Base = { id: string; background?: string; paddingY?: number; paddingX?: number };

export type ColumnItem = { image: string; title: string; text: string; buttonLabel: string; buttonHref: string };

export type EmailBlock =
  | (Base & { type: "logo"; src: string; alt: string; width: number; align: Align; href: string })
  | (Base & { type: "heading"; text: string; size: number; align: Align; color: string })
  | (Base & { type: "text"; text: string; size: number; align: Align; color: string })
  | (Base & { type: "image"; src: string; alt: string; href: string; width: number; radius: number })
  | (Base & { type: "button"; label: string; href: string; color: string; textColor: string; align: Align; radius: number; fullWidth: boolean })
  | (Base & { type: "divider"; color: string; thickness: number })
  | (Base & { type: "spacer"; height: number })
  | (Base & { type: "columns"; items: ColumnItem[]; buttonColor: string; buttonTextColor: string })
  | (Base & { type: "social"; instagram: string; facebook: string; whatsapp: string; site: string; align: Align; color: string })
  | (Base & { type: "footer"; text: string; color: string })
  | (Base & { type: "html"; html: string });

export type EmailBlockType = EmailBlock["type"];

export type EmailDesign = { theme: EmailTheme; blocks: EmailBlock[] };

export const BRAND = { navy: "#051647", lime: "#C4D600", blue: "#002187", orange: "#F7915E" } as const;

export const DEFAULT_THEME: EmailTheme = {
  background: "#eef1f6",
  contentBackground: "#ffffff",
  textColor: "#1e293b",
  linkColor: BRAND.blue,
  fontFamily: "Arial, Helvetica, sans-serif",
  radius: 12,
};

export const FONT_OPTIONS = [
  { value: "Arial, Helvetica, sans-serif", label: "Arial" },
  { value: "'Helvetica Neue', Helvetica, Arial, sans-serif", label: "Helvetica" },
  { value: "Verdana, Geneva, sans-serif", label: "Verdana" },
  { value: "'Trebuchet MS', Tahoma, sans-serif", label: "Trebuchet" },
  { value: "Georgia, 'Times New Roman', serif", label: "Georgia" },
] as const;

/** Variáveis trocadas por destinatário no envio (assunto e corpo). */
export const EMAIL_VARIABLES = [
  { key: "{{primeiro_nome}}", label: "Primeiro nome" },
  { key: "{{nome}}", label: "Nome completo" },
  { key: "{{email}}", label: "E-mail" },
  { key: "{{cidade}}", label: "Cidade" },
] as const;

export const UNSUBSCRIBE_PLACEHOLDER = "{{descadastrar_url}}";

const uid = () => Math.random().toString(36).slice(2, 10);

/** Bloco novo com valores padrão (paleta da marca). */
export function createBlock(type: EmailBlockType): EmailBlock {
  const id = uid();
  switch (type) {
    case "logo": return { id, type, src: "", alt: "Óticas Brasil", width: 160, align: "center", href: "https://oticasbrasil.com.br", background: BRAND.navy, paddingY: 24, paddingX: 24 };
    case "heading": return { id, type, text: "Olá, {{primeiro_nome}}!", size: 28, align: "left", color: BRAND.navy, paddingY: 12, paddingX: 32 };
    case "text": return { id, type, text: "Escreva aqui a sua mensagem. Use **negrito**, *itálico* e [links](https://oticasbrasil.com.br).", size: 16, align: "left", color: "", paddingY: 8, paddingX: 32 };
    case "image": return { id, type, src: "", alt: "", href: "", width: 100, radius: 8, paddingY: 12, paddingX: 32 };
    case "button": return { id, type, label: "Quero aproveitar", href: "https://oticasbrasil.com.br", color: BRAND.lime, textColor: BRAND.navy, align: "center", radius: 8, fullWidth: false, paddingY: 16, paddingX: 32 };
    case "divider": return { id, type, color: "#e2e8f0", thickness: 1, paddingY: 16, paddingX: 32 };
    case "spacer": return { id, type, height: 24 };
    case "columns": return {
      id, type, buttonColor: BRAND.navy, buttonTextColor: "#ffffff", paddingY: 12, paddingX: 24,
      items: [
        { image: "", title: "Produto 1", text: "De R$ 499 por R$ 349", buttonLabel: "Ver", buttonHref: "https://oticasbrasil.com.br" },
        { image: "", title: "Produto 2", text: "De R$ 599 por R$ 429", buttonLabel: "Ver", buttonHref: "https://oticasbrasil.com.br" },
      ],
    };
    case "social": return { id, type, instagram: "https://instagram.com/oticasbrasil", facebook: "", whatsapp: "", site: "https://oticasbrasil.com.br", align: "center", color: BRAND.blue, paddingY: 16, paddingX: 32 };
    case "footer": return { id, type, text: "Óticas Brasil · Você recebeu este e-mail porque é nosso cliente.", color: "#64748b", background: "#f8fafc", paddingY: 20, paddingX: 32 };
    case "html": return { id, type, html: "<p style=\"margin:0\">Seu HTML aqui</p>", paddingY: 8, paddingX: 32 };
  }
}

export const BLOCK_LABELS: Record<EmailBlockType, string> = {
  logo: "Logo / cabeçalho",
  heading: "Título",
  text: "Texto",
  image: "Imagem",
  button: "Botão",
  divider: "Linha",
  spacer: "Espaço",
  columns: "Colunas / produtos",
  social: "Redes sociais",
  footer: "Rodapé",
  html: "HTML livre",
};

export const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Só http(s), mailto, tel e variáveis {{...}}: bloqueia javascript: e afins nos links do editor. */
export function safeUrl(value: string) {
  const url = value.trim();
  if (!url) return "";
  if (/^(https?:|mailto:|tel:)/i.test(url) || /^\{\{[a-z_]+\}\}$/i.test(url)) return url;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(url)) return `https://${url}`;
  return "";
}

const color = (value: string | undefined, fallback: string) => (value && /^#[0-9a-f]{3,8}$|^[a-z]+$|^rgba?\([\d\s.,%]+\)$/i.test(value.trim()) ? value.trim() : fallback);
const num = (value: unknown, min: number, max: number, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : fallback;
};
const alignOf = (value: string | undefined): Align => (value === "center" || value === "right" ? value : "left");

/** Texto do editor → HTML: escapa tudo e aceita **negrito**, *itálico*, [texto](url) e quebras de linha. */
export function formatInline(text: string, linkColor: string) {
  let html = escapeHtml(text);
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, href: string) => {
    const url = safeUrl(href.replace(/&amp;/g, "&"));
    return url ? `<a href="${escapeHtml(url)}" style="color:${linkColor};text-decoration:underline">${label}</a>` : label;
  });
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return html.replace(/\r?\n/g, "<br>");
}

function wrapLink(inner: string, href: string) {
  const url = safeUrl(href);
  return url ? `<a href="${escapeHtml(url)}" target="_blank" style="text-decoration:none">${inner}</a>` : inner;
}

function placeholderImage(label: string, height: number) {
  return `<div style="background:#e2e8f0;color:#64748b;font-size:13px;line-height:${height}px;height:${height}px;text-align:center;border-radius:8px">${escapeHtml(label)}</div>`;
}

function buttonHtml(label: string, href: string, background: string, textColor: string, radius: number, fullWidth: boolean, font: string) {
  const url = safeUrl(href) || "#";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"${fullWidth ? ' width="100%"' : ""} style="border-collapse:separate${fullWidth ? ";width:100%" : ""}"><tr><td align="center" bgcolor="${background}" style="background:${background};border-radius:${radius}px"><a href="${escapeHtml(url)}" target="_blank" style="display:${fullWidth ? "block" : "inline-block"};padding:14px 28px;font-family:${font};font-size:16px;font-weight:bold;line-height:20px;color:${textColor};text-decoration:none;border-radius:${radius}px">${escapeHtml(label)}</a></td></tr></table>`;
}

/** HTML de um bloco (uma linha <tr> do cartão de 600 px). */
export function renderBlock(block: EmailBlock, theme: EmailTheme): string {
  const font = theme.fontFamily;
  const textColor = color(theme.textColor, DEFAULT_THEME.textColor);
  const linkColor = color(theme.linkColor, DEFAULT_THEME.linkColor);
  const py = num(block.paddingY, 0, 120, 0);
  const px = num(block.paddingX, 0, 80, 0);
  const bg = block.background ? color(block.background, "") : "";
  const cell = (inner: string, align: Align = "left") =>
    `<tr><td align="${align}" style="padding:${py}px ${px}px;${bg ? `background:${bg};` : ""}font-family:${font};color:${textColor}">${inner}</td></tr>`;

  switch (block.type) {
    case "logo": {
      const width = num(block.width, 40, 560, 160);
      const img = block.src.trim()
        ? `<img src="${escapeHtml(block.src.trim())}" alt="${escapeHtml(block.alt)}" width="${width}" style="display:inline-block;width:${width}px;max-width:100%;height:auto;border:0">`
        : `<span style="font-family:${font};font-size:22px;font-weight:bold;color:${bg ? "#ffffff" : BRAND.navy}">${escapeHtml(block.alt || "Sua marca")}</span>`;
      return cell(wrapLink(img, block.href), alignOf(block.align));
    }
    case "heading": {
      const size = num(block.size, 14, 56, 28);
      return cell(`<h1 style="margin:0;font-family:${font};font-size:${size}px;line-height:1.25;font-weight:bold;color:${color(block.color, textColor)}">${formatInline(block.text, linkColor)}</h1>`, alignOf(block.align));
    }
    case "text": {
      const size = num(block.size, 11, 28, 16);
      return cell(`<div style="margin:0;font-family:${font};font-size:${size}px;line-height:1.6;color:${color(block.color, textColor)};text-align:${alignOf(block.align)}">${formatInline(block.text, linkColor)}</div>`, alignOf(block.align));
    }
    case "image": {
      const pct = num(block.width, 10, 100, 100);
      const maxPx = Math.round(((600 - px * 2) * pct) / 100);
      const img = block.src.trim()
        ? `<img src="${escapeHtml(block.src.trim())}" alt="${escapeHtml(block.alt)}" width="${maxPx}" style="display:block;width:100%;max-width:${maxPx}px;height:auto;border:0;border-radius:${num(block.radius, 0, 40, 0)}px;margin:0 auto">`
        : placeholderImage("Imagem", 180);
      return cell(wrapLink(img, block.href), "center");
    }
    case "button":
      return cell(buttonHtml(block.label, block.href, color(block.color, BRAND.lime), color(block.textColor, BRAND.navy), num(block.radius, 0, 40, 8), block.fullWidth, font), alignOf(block.align));
    case "divider":
      return cell(`<div style="height:0;border-top:${num(block.thickness, 1, 10, 1)}px solid ${color(block.color, "#e2e8f0")};line-height:0;font-size:0">&nbsp;</div>`);
    case "spacer": {
      const height = num(block.height, 4, 160, 24);
      return `<tr><td style="height:${height}px;line-height:${height}px;font-size:0;${bg ? `background:${bg}` : ""}">&nbsp;</td></tr>`;
    }
    case "columns": {
      const items = block.items.slice(0, 3);
      if (items.length === 0) return "";
      const width = Math.floor(100 / items.length);
      const btnBg = color(block.buttonColor, BRAND.navy);
      const btnText = color(block.buttonTextColor, "#ffffff");
      const columns = items.map((item) => {
        const img = item.image.trim()
          ? `<img src="${escapeHtml(item.image.trim())}" alt="${escapeHtml(item.title)}" width="100%" style="display:block;width:100%;height:auto;border:0;border-radius:8px">`
          : placeholderImage("Imagem", 140);
        const title = item.title ? `<p style="margin:12px 0 4px;font-family:${font};font-size:16px;font-weight:bold;color:${textColor}">${formatInline(item.title, linkColor)}</p>` : "";
        const text = item.text ? `<p style="margin:0 0 12px;font-family:${font};font-size:14px;line-height:1.5;color:${textColor}">${formatInline(item.text, linkColor)}</p>` : "";
        const button = item.buttonLabel ? buttonHtml(item.buttonLabel, item.buttonHref, btnBg, btnText, 6, true, font) : "";
        // display:inline-block + width%: lado a lado no desktop e empilha em telas estreitas.
        return `<!--[if mso]><td valign="top" width="${Math.floor(((600 - px * 2) * width) / 100)}"><![endif]--><div class="col" style="display:inline-block;vertical-align:top;width:${width}%;min-width:160px;max-width:100%"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:8px">${wrapLink(img, item.buttonHref)}${title}${text}${button}</td></tr></table></div><!--[if mso]></td><![endif]-->`;
      }).join("");
      return `<tr><td style="padding:${py}px ${px}px;${bg ? `background:${bg};` : ""}font-size:0;text-align:center"><!--[if mso]><table role="presentation" width="100%"><tr><![endif]-->${columns}<!--[if mso]></tr></table><![endif]--></td></tr>`;
    }
    case "social": {
      const linkStyle = `font-family:${font};font-size:14px;font-weight:bold;color:${color(block.color, BRAND.blue)};text-decoration:none;margin:0 10px`;
      const whatsapp = block.whatsapp.replace(/\D/g, "");
      const links = [
        block.instagram && safeUrl(block.instagram) ? `<a href="${escapeHtml(safeUrl(block.instagram))}" target="_blank" style="${linkStyle}">Instagram</a>` : "",
        block.facebook && safeUrl(block.facebook) ? `<a href="${escapeHtml(safeUrl(block.facebook))}" target="_blank" style="${linkStyle}">Facebook</a>` : "",
        whatsapp ? `<a href="https://wa.me/${whatsapp}" target="_blank" style="${linkStyle}">WhatsApp</a>` : "",
        block.site && safeUrl(block.site) ? `<a href="${escapeHtml(safeUrl(block.site))}" target="_blank" style="${linkStyle}">Site</a>` : "",
      ].filter(Boolean).join(`<span style="color:#cbd5e1">·</span>`);
      return links ? cell(links, alignOf(block.align)) : "";
    }
    case "footer":
      return cell(`<div style="font-family:${font};font-size:12px;line-height:1.6;color:${color(block.color, "#64748b")};text-align:center">${formatInline(block.text, linkColor)}</div>`, "center");
    case "html":
      return cell(block.html);
  }
}

/** Rodapé obrigatório com o link de descadastro (LGPD), usado quando o HTML não traz {{descadastrar_url}}. */
export function unsubscribeFooter(font = DEFAULT_THEME.fontFamily) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:16px 24px;font-family:${font};font-size:12px;line-height:1.6;color:#94a3b8">Não quer mais receber nossos e-mails? <a href="${UNSUBSCRIBE_PLACEHOLDER}" target="_blank" style="color:#64748b;text-decoration:underline">Descadastrar</a></td></tr></table>`;
}

/** CSS do <head> do e-mail; a tela de edição usa o mesmo, para desenhar igual ao que é enviado. */
export const emailBaseCss = (theme: EmailTheme) => `img{border:0;outline:none;text-decoration:none}a{color:${color(theme.linkColor, DEFAULT_THEME.linkColor)}}`;
export const EMAIL_MOBILE_CSS = ".container{width:100%!important;border-radius:0!important}.col{width:100%!important;display:block!important}";

/** Destinatário de exemplo das prévias. */
export const SAMPLE_RECIPIENT: Personalization = { nome: "Maria Souza", email: "maria@exemplo.com", cidade: "Palmas", unsubscribeUrl: "#" };

/** Documento completo do e-mail a partir do design (prévia e envio). */
export function renderEmailHtml(design: EmailDesign, options: { preheader?: string; title?: string } = {}) {
  const theme = { ...DEFAULT_THEME, ...design.theme };
  const background = color(theme.background, DEFAULT_THEME.background);
  const content = color(theme.contentBackground, DEFAULT_THEME.contentBackground);
  const radius = num(theme.radius, 0, 32, 12);
  const rows = design.blocks.map((block) => renderBlock(block, theme)).join("\n");
  const preheader = options.preheader?.trim()
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${background}">${escapeHtml(options.preheader.trim())}${"&#847;&zwnj;&nbsp;".repeat(40)}</div>`
    : "";
  return `<!DOCTYPE html>
<html lang="pt-BR" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<title>${escapeHtml(options.title ?? "")}</title>
<style>
  body{margin:0;padding:0;width:100%!important;-webkit-text-size-adjust:100%}
  ${emailBaseCss(theme)}
  @media (max-width:620px){${EMAIL_MOBILE_CSS}}
</style>
</head>
<body style="margin:0;padding:0;background:${background}">
${preheader}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${background}">
<tr><td align="center" style="padding:24px 8px">
<table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:${content};border-radius:${radius}px;overflow:hidden">
${rows}
</table>
${unsubscribeFooter(theme.fontFamily)}
</td></tr>
</table>
</body>
</html>`;
}

/** Garante o link de descadastro em HTML escrito à mão (antes de </body>, ou no fim). */
export function ensureUnsubscribe(html: string) {
  if (html.includes(UNSUBSCRIBE_PLACEHOLDER)) return html;
  const footer = unsubscribeFooter();
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${footer}</body>`) : `${html}${footer}`;
}

export type Personalization = { nome: string; email: string; cidade?: string; unsubscribeUrl: string };

export function firstNameOf(name: string) {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first ? first.charAt(0).toLocaleUpperCase("pt-BR") + first.slice(1).toLocaleLowerCase("pt-BR") : "";
}

/** Troca as variáveis por destinatário. `html` = valores escapados (corpo); senão texto puro (assunto). */
export function personalize(template: string, data: Personalization, html: boolean) {
  const values: Record<string, string> = {
    primeiro_nome: firstNameOf(data.nome) || "cliente",
    nome: data.nome.trim() || "cliente",
    email: data.email,
    cidade: data.cidade?.trim() ?? "",
    descadastrar_url: data.unsubscribeUrl,
  };
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (match, key: string) => {
    const value = values[key.toLowerCase()];
    if (value === undefined) return match;
    return html ? escapeHtml(value) : value;
  });
}

/** Texto puro (versão alternativa do e-mail, melhora a entrega). */
export function htmlToText(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => `${label.replace(/<[^>]+>/g, "").trim()} (${href})`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|h3|tr|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#847;|&zwnj;/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

export const EMAIL_PATTERN = /^[^\s@<>(),;:"[\]]+@[^\s@<>(),;:"[\]]+\.[a-z]{2,}$/i;
export const normalizeEmail = (value: string) => value.trim().toLowerCase();
export const isValidEmail = (value: string) => value.length <= 254 && EMAIL_PATTERN.test(value);

/** Lê o design salvo (JSON do banco) com tolerância a campos faltando. */
export function parseDesign(value: unknown): EmailDesign {
  const raw = (value && typeof value === "object" ? value : {}) as Partial<EmailDesign>;
  const blocks = Array.isArray(raw.blocks) ? raw.blocks.filter((block): block is EmailBlock => !!block && typeof block === "object" && typeof (block as EmailBlock).type === "string" && (block as EmailBlock).type in BLOCK_LABELS) : [];
  return { theme: { ...DEFAULT_THEME, ...(raw.theme ?? {}) }, blocks };
}
