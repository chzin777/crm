import type { ModuleAccess, ModuleKey } from "@/lib/permissions";

/**
 * Novidades mostradas uma vez para cada usuário ao entrar no CRM. Para anunciar uma nova leva: troque o `id`
 * (data da publicação), a versão e os itens. Cada pessoa só vê o que o cargo dela acessa.
 */
export type ReleaseArt = "busca" | "agenda" | "audio" | "indicacao" | "vendas";
export type ReleaseItem = { art: ReleaseArt; module: ModuleKey; title: string; text: string; href: string; action: string };

export const RELEASE = {
  id: "2026-12-17",
  version: "2.36",
  items: [
    { art: "busca", module: "chat", title: "Busca de conversas mais rápida", text: "Procure por nome, telefone, pedido ou qualquer palavra da conversa sem ficar esperando a lista carregar.", href: "/chat", action: "Abrir o Atendimento" },
    { art: "agenda", module: "chat", title: "Agenda de retornos", text: "Seus retornos agora ficam em um calendário. Crie, reagende e conclua tudo no mesmo lugar.", href: "/chat/agenda", action: "Ver minha agenda" },
    { art: "audio", module: "nps", title: "NPS entende áudio", text: "O cliente respondeu a pesquisa falando? A nota é registrada sozinha. E a mesma compra não gera mais pesquisa repetida.", href: "/nps", action: "Ver as avaliações" },
    { art: "indicacao", module: "indicacoes", title: "Indicação Premiada passo a passo", text: "A página ficou mais simples e mostra o que fazer agora: criar a campanha, enviar os links e entregar os prêmios.", href: "/indicacoes", action: "Conhecer a página" },
    { art: "vendas", module: "vendas", title: "O ano inteiro no Vendas ao vivo", text: "Compare com o ano passado, veja o resultado mês a mês e exporte o relatório em planilha.", href: "/vendas/ao-vivo", action: "Abrir Vendas ao vivo" },
  ] satisfies ReleaseItem[] as ReleaseItem[],
};

/** Novidades das telas que a pessoa acessa; sem nenhuma em comum, não há o que anunciar. */
export const releaseItemsFor = (modules: Partial<ModuleAccess> | null | undefined, items: ReleaseItem[] = RELEASE.items) =>
  items.filter((item) => modules?.[item.module]);
