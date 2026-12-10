import { describe, expect, it } from "vitest";
import { looksLikeResumeTemplate, pickResumeTemplates, templateLabel } from "@/lib/chat/resume-templates";

const t = (name: string, body: string, category = "MARKETING", status = "APPROVED") => ({ name, body, category, status, language: "pt_BR" });

const PRODUCTION = [
  t("catalogo_celine", "Olá, ficamos felizes com seu interesse na coleção Celine."),
  t("loja_pedido_cancelado_v2", "Olá, {{1}}. Confirmamos o cancelamento do seu pedido #{{2}}", "UTILITY"),
  t("loja_aguardando_pagamento", "Olá, {{1}}! Recebemos seu pedido #{{2}} na loja online", "UTILITY"),
  t("lan_amento_celine", "Um convite especial para você! No dia 09 de dezembro, descubra"),
  t("consultar_informacoes", "Olá, {{1}}. Com base no seu último atendimento nas Óticas Brasil, gostaríamos de lembrar"),
  t("acompanhamento", "Olá, {{1}}. Conforme seu histórico de atendimento na Óticas Brasil, seu último atendimento", "UTILITY"),
  t("atualizacao_cadastro_aniversario", "Olá, {{1}}! Identificamos em nosso cadastro que hoje é o seu aniversário."),
  t("revisao_receita_anual", "Olá, {{1}}! Já faz quase um ano que você fez {{2}} com a gente."),
  t("aniversario", "Feliz aniversário! Que seu novo ciclo seja repleto de saúde"),
  t("nps_atendimento_0_10", "Olá, {{1}}! Obrigado por escolher a Óticas Brasil.", "UTILITY"),
  t("black_friday_27", "Você viu certo: até 70% OFF! Se você ainda não aproveitou a Black Friday"),
  t("fim_de_semana", "Bom dia {{1}} Vi que mandou mensagem no fim de semana, meu nome é Thamyres"),
  t("abertura_conversa", "Olá, {{1}}! Estamos entrando em contato para falar com você sobre um atendimento relacionado ao seu pedido"),
  t("rascunho_saudacao", "Oi", "MARKETING", "PENDING"),
];

describe("modelos de retomada da janela de 24h", () => {
  it("escolha automática fica só com saudação/retomada (sem campanha, cobrança, pedido, NPS ou aniversário)", () => {
    const { templates, source } = pickResumeTemplates(PRODUCTION);
    expect(source).toBe("automatic");
    expect(templates.map((item) => item.name).sort()).toEqual(["abertura_conversa", "acompanhamento", "consultar_informacoes", "fim_de_semana"]);
  });

  it("lista configurada vale sobre a automática e aceita nome|idioma", () => {
    expect(pickResumeTemplates(PRODUCTION, ["revisao_receita_anual"]).templates.map((item) => item.name)).toEqual(["revisao_receita_anual"]);
    expect(pickResumeTemplates(PRODUCTION, ["abertura_conversa|pt_BR"])).toMatchObject({ source: "configured" });
  });

  it("lista configurada sem modelo aprovado cai na automática; nada reconhecido mostra todos os aprovados", () => {
    expect(pickResumeTemplates(PRODUCTION, ["rascunho_saudacao"]).source).toBe("automatic");
    const promos = [t("black_friday_27", "70% OFF"), t("aniversario", "Feliz aniversário")];
    expect(pickResumeTemplates(promos)).toMatchObject({ source: "all", templates: promos });
  });

  it("nome ou texto promocional não passa mesmo com sinal de retomada", () => {
    expect(looksLikeResumeTemplate({ name: "retomada_black", body: "Olá" })).toBe(false);
    expect(looksLikeResumeTemplate({ name: "retorno", body: "Cupom de 20% OFF para você" })).toBe(false);
    expect(looksLikeResumeTemplate({ name: "retorno_atendimento", body: "Olá, {{1}}!" })).toBe(true);
  });

  it("rótulo legível do nome do modelo", () => {
    expect(templateLabel("abertura_conversa")).toBe("Abertura conversa");
  });
});
