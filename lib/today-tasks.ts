/** "O que fazer hoje" do Painel: contagens que pedem ação. Regras puras, testadas em tests/today-tasks.test.ts. */
export type TodayCounts = {
  /** null = a pessoa não tem acesso àquela área. */
  returns: { overdue: number; today: number; team: boolean } | null;
  waiting: { queue: number; oldest: string | null; unanswered: number } | null;
  nps: { pending: number } | null;
  rewards: { pending: number } | null;
};

export type TodayTask = { id: keyof TodayCounts; title: string; value: number; hint: string; href: string; urgent: boolean };

const plural = (value: number, one: string, many: string) => `${value.toLocaleString("pt-BR")} ${value === 1 ? one : many}`;

export function elapsedText(since: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  return plural(Math.floor(minutes / 1440), "dia", "dias");
}

/** Cartões na ordem de urgência: quem está esperando agora vem primeiro. Área sem acesso não vira cartão. */
export function todayTasks(counts: TodayCounts, now: number): TodayTask[] {
  const tasks: TodayTask[] = [];
  if (counts.waiting) {
    const { queue, oldest, unanswered } = counts.waiting;
    const parts = [queue && oldest ? `O mais antigo espera há ${elapsedText(oldest, now)}` : "Ninguém na fila"];
    if (unanswered) parts.push(`${plural(unanswered, "cliente", "clientes")} em atendimento sem resposta`);
    tasks.push({ id: "waiting", title: "Clientes esperando na fila", value: queue, hint: parts.join(" · "), href: "/chat", urgent: queue > 0 });
  }
  if (counts.returns) {
    const { overdue, today, team } = counts.returns;
    tasks.push({
      id: "returns",
      title: team ? "Retornos da equipe" : "Seus retornos",
      value: overdue + today,
      hint: overdue + today === 0 ? "Nenhum retorno para hoje" : [overdue ? plural(overdue, "atrasado", "atrasados") : "", today ? `${today.toLocaleString("pt-BR")} ainda hoje` : ""].filter(Boolean).join(" · "),
      href: "/chat/agenda",
      urgent: overdue > 0,
    });
  }
  if (counts.nps) {
    const { pending } = counts.nps;
    tasks.push({ id: "nps", title: "Notas ruins sem contato", value: pending, hint: pending ? "Notas de 0 a 6 nos últimos 30 dias" : "Todas já tiveram contato", href: "/nps", urgent: pending > 0 });
  }
  if (counts.rewards) {
    const { pending } = counts.rewards;
    tasks.push({ id: "rewards", title: "Prêmios a entregar", value: pending, hint: pending ? "Da Indicação Premiada" : "Nenhum prêmio pendente", href: "/indicacoes?aba=premios", urgent: false });
  }
  return tasks;
}
