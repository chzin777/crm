import { describe, expect, it } from "vitest";
import { elapsedText, todayTasks, type TodayCounts } from "@/lib/today-tasks";

const now = new Date("2026-12-17T15:00:00Z").getTime();
const none: TodayCounts = { returns: null, waiting: null, nps: null, rewards: null };

describe("O que fazer hoje", () => {
  it("não mostra área sem acesso", () => {
    expect(todayTasks(none, now)).toEqual([]);
    expect(todayTasks({ ...none, nps: { pending: 2 } }, now).map((task) => task.id)).toEqual(["nps"]);
  });

  it("marca como urgente só o que está parado", () => {
    const tasks = todayTasks({ returns: { overdue: 0, today: 3, team: false }, waiting: { queue: 2, oldest: "2026-12-17T13:00:00Z", unanswered: 1 }, nps: { pending: 0 }, rewards: { pending: 4 } }, now);
    expect(tasks.map((task) => [task.id, task.value, task.urgent])).toEqual([["waiting", 2, true], ["returns", 3, false], ["nps", 0, false], ["rewards", 4, false]]);
    expect(tasks[0].hint).toBe("O mais antigo espera há 2 h · 1 cliente em atendimento sem resposta");
    expect(tasks[1].hint).toBe("3 ainda hoje");
  });

  it("diz que é da equipe para quem vê a equipe", () => {
    const [task] = todayTasks({ ...none, returns: { overdue: 1, today: 0, team: true } }, now);
    expect(task).toMatchObject({ title: "Retornos da equipe", value: 1, hint: "1 atrasado", href: "/chat/agenda", urgent: true });
  });

  it("escreve o tempo de espera em palavras simples", () => {
    expect(elapsedText("2026-12-17T14:45:00Z", now)).toBe("15 min");
    expect(elapsedText("2026-12-16T13:00:00Z", now)).toBe("1 dia");
  });
});
