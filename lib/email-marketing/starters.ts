import { BRAND, DEFAULT_THEME, createBlock, type EmailBlock, type EmailDesign } from "@/lib/email-marketing/blocks";

/** Pontos de partida prontos do editor (paleta oficial), para não começar da folha em branco. */
type Starter = { id: string; name: string; description: string; subject: string; preheader: string; design: () => EmailDesign };

const block = <T extends EmailBlock["type"]>(type: T, patch: Partial<Extract<EmailBlock, { type: T }>> = {}) =>
  ({ ...createBlock(type), ...patch }) as EmailBlock;

export const EMAIL_STARTERS: Starter[] = [
  {
    id: "blank",
    name: "Em branco",
    description: "Só o cabeçalho e o rodapé, para montar do zero",
    subject: "",
    preheader: "",
    design: () => ({ theme: { ...DEFAULT_THEME }, blocks: [block("logo"), block("text"), block("footer")] }),
  },
  {
    id: "promo",
    name: "Promoção",
    description: "Oferta com destaque, produtos em colunas e botão",
    subject: "{{primeiro_nome}}, separamos uma oferta para você",
    preheader: "Condições especiais por tempo limitado nas Óticas Brasil",
    design: () => ({
      theme: { ...DEFAULT_THEME },
      blocks: [
        block("logo"),
        block("heading", { text: "Ofertas da semana", size: 32, align: "center", background: BRAND.lime, color: BRAND.navy, paddingY: 28 }),
        block("text", { text: "Oi, {{primeiro_nome}}! Selecionamos armações e óculos de sol com **até 40% de desconto** nas nossas lojas e no site.", align: "center", paddingY: 20 }),
        block("image", { paddingY: 8 }),
        block("columns"),
        block("button", { label: "Ver todas as ofertas", fullWidth: true }),
        block("text", { text: "*Ofertas válidas enquanto durarem os estoques.*", size: 12, align: "center", color: "#64748b" }),
        block("social"),
        block("footer"),
      ],
    }),
  },
  {
    id: "news",
    name: "Novidades",
    description: "Lançamento de coleção com imagem grande e texto",
    subject: "Chegou coleção nova nas Óticas Brasil",
    preheader: "Confira os modelos que acabaram de chegar",
    design: () => ({
      theme: { ...DEFAULT_THEME },
      blocks: [
        block("logo"),
        block("image", { paddingX: 0, paddingY: 0, radius: 0 }),
        block("heading", { text: "Nova coleção, {{primeiro_nome}}", align: "center", paddingY: 24 }),
        block("text", { text: "Modelos que acabaram de chegar, com as marcas que você ama. Passe na loja mais perto de você ou compre pelo site.", align: "center" }),
        block("button", { label: "Conhecer a coleção", color: BRAND.navy, textColor: "#ffffff" }),
        block("divider"),
        block("social"),
        block("footer"),
      ],
    }),
  },
  {
    id: "birthday",
    name: "Aniversário",
    description: "Parabéns com presente/cupom para o cliente",
    subject: "Feliz aniversário, {{primeiro_nome}}!",
    preheader: "Tem um presente esperando por você",
    design: () => ({
      theme: { ...DEFAULT_THEME, background: "#fff7ed" },
      blocks: [
        block("logo"),
        block("heading", { text: "Feliz aniversário, {{primeiro_nome}}!", align: "center", size: 30, paddingY: 28 }),
        block("text", { text: "Para comemorar, você ganhou um **presente especial** para usar em qualquer loja Óticas Brasil este mês.", align: "center" }),
        block("heading", { text: "CUPOM: NIVER10", size: 24, align: "center", background: BRAND.orange, color: "#ffffff", paddingY: 18 }),
        block("button", { label: "Usar meu presente", color: BRAND.navy, textColor: "#ffffff" }),
        block("footer"),
      ],
    }),
  },
];
