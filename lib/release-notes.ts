import type { ModuleAccess, ModuleKey } from "@/lib/permissions";

/**
 * Novidades mostradas uma vez para cada usuário ao entrar no CRM. Para anunciar uma nova leva: troque o `id`
 * (data da publicação), a versão e os itens. Cada pessoa só vê o que o cargo dela acessa.
 */
export type ReleaseArt = "busca" | "agenda" | "audio" | "indicacao" | "vendas" | "directs" | "comentarios" | "posts" | "gaps";
export type ReleaseItem = { art: ReleaseArt; module: ModuleKey; title: string; text: string; href: string; action: string; /** O que ainda não está valendo por completo. */ notice?: string };

export const RELEASE = {
  id: "2026-12-21",
  version: "2.48",
  items: [
    { art: "directs", module: "instagram", title: "Instagram dentro do CRM", text: "Os directs ganharam uma tela igual à do WhatsApp, com as mesmas filas e funções.", notice: "Os directs dos clientes ainda não chegam aqui: falta a Meta validar o acesso. Até lá, continue respondendo pelo Instagram.", href: "/instagram", action: "Conhecer a tela" },
    { art: "comentarios", module: "instagram", title: "Responda comentários pelo CRM", text: "Os comentários dos posts já chegam aqui. Responda em público, oculte o que não deve aparecer e veja o que ficou pendente.", href: "/instagram?aba=comentarios", action: "Ver os comentários" },
    { art: "posts", module: "instagram", title: "Posts e stories em um só lugar", text: "Veja todos os posts com curtidas e comentários, e os stories que estão no ar.", notice: "Visualizações, alcance e região do público entram em breve.", href: "/instagram?aba=posts", action: "Ver os posts" },
    { art: "gaps", module: "inteligencia", title: "Gaps e soluções de cada loja", text: "A Inteligência comercial agora mostra o principal problema da rede e de cada loja, com o que fazer para resolver.", href: "/inteligencia", action: "Abrir a Inteligência" },
  ] satisfies ReleaseItem[] as ReleaseItem[],
};

/** Novidades das telas que a pessoa acessa; sem nenhuma em comum, não há o que anunciar. */
export const releaseItemsFor = (modules: Partial<ModuleAccess> | null | undefined, items: ReleaseItem[] = RELEASE.items) =>
  items.filter((item) => modules?.[item.module]);
