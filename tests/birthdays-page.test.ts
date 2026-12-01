import { describe, expect, it } from "vitest";
import { birthdayDispatchName, birthdayKpis, birthdayStatus, filterBirthdays, hasValidPhone, toBirthdayRow, type BirthdayContact } from "@/lib/birthdays";

// Terça, 01/12/2026: semana de 30/11 (seg) a 06/12 (dom).
const today = { year: 2026, month: 12, day: 1 };
const contact = (id: string, birthDate: string, extra: Partial<BirthdayContact> = {}): BirthdayContact => ({ id, name: `Cliente ${id}`, phone: "11987654321", store: "Loja 4", birthDate, marketingOptOut: false, invalidWhatsApp: false, ...extra });
const row = (item: BirthdayContact, extra: { blocked?: boolean; sentAt?: string | null } = {}) => toBirthdayRow(item, today, { blocked: extra.blocked ?? false, sentAt: extra.sentAt ?? null });

describe("aniversariantes (/aniversariantes)", () => {
  it("separa dia, semana (que pode cruzar o mês) e mês nos formatos de data da base", () => {
    expect(row(contact("a", "1980-12-01"))?.ranges).toEqual({ dia: true, semana: true, mes: true });
    expect(row(contact("b", "30/11/1990"))?.ranges).toEqual({ dia: false, semana: true, mes: false });
    expect(row(contact("c", "Fri Dec 25 1970 00:00:00 GMT+0000 (Coordinated Universal Time)"))?.ranges).toEqual({ dia: false, semana: false, mes: true });
    expect(row(contact("d", "1980-07-10"))).toBeNull();
    expect(row(contact("e", ""))).toBeNull();
    expect(row(contact("a", "1980-12-01"))).toMatchObject({ aniversario: "01/12", idade: 46, loja: "Loja 4", status: "apto" });
  });

  it("situação: telefone, bloqueio, descadastro, sem WhatsApp e trava de já parabenizado", () => {
    expect(hasValidPhone("5511987654321")).toBe(true);
    expect(hasValidPhone("1133334444")).toBe(true);
    expect(hasValidPhone("12345")).toBe(false);
    const base = { phone: "11987654321", marketingOptOut: false, invalidWhatsApp: false, blocked: false, sentAt: null };
    expect(birthdayStatus(base)).toBe("apto");
    expect(birthdayStatus({ ...base, phone: null })).toBe("sem_telefone");
    expect(birthdayStatus({ ...base, blocked: true, marketingOptOut: true })).toBe("bloqueado");
    expect(birthdayStatus({ ...base, marketingOptOut: true })).toBe("descadastrado");
    expect(birthdayStatus({ ...base, invalidWhatsApp: true })).toBe("sem_whatsapp");
    expect(birthdayStatus({ ...base, sentAt: "2026-11-30T12:00:00Z" })).toBe("enviado");
  });

  it("KPIs por recorte e filtros de busca, loja e situação em ordem de calendário", () => {
    const rows = [
      row(contact("a", "1980-12-01", { name: "Ana Souza" })),
      row(contact("b", "1990-11-30", { name: "Bruno Lima", store: "Loja 18" }), { sentAt: "2026-11-30T12:00:00Z" }),
      row(contact("c", "1970-12-25", { name: "Carla Dias" }), { blocked: true }),
      row(contact("d", "1985-12-01", { name: "Davi", phone: null })),
    ].filter((item): item is NonNullable<typeof item> => item !== null);
    expect(birthdayKpis(rows)).toEqual({ dia: { total: 2, aptos: 1, enviados: 0 }, semana: { total: 3, aptos: 1, enviados: 1 }, mes: { total: 3, aptos: 1, enviados: 0 } });
    expect(filterBirthdays(rows, { range: "semana" }).map((item) => item.id)).toEqual(["b", "a", "d"]);
    expect(filterBirthdays(rows, { range: "mes", status: "indisponivel" }).map((item) => item.id)).toEqual(["d", "c"]);
    expect(filterBirthdays(rows, { range: "semana", store: "Loja 18" }).map((item) => item.id)).toEqual(["b"]);
    expect(filterBirthdays(rows, { range: "mes", search: "ana" }).map((item) => item.id)).toEqual(["a"]);
    expect(filterBirthdays(rows, { range: "mes", search: "4321" }).map((item) => item.id)).toEqual(["a", "c"]);
    expect(birthdayDispatchName("dia", today)).toBe("Aniversariantes do dia · 01/12");
  });
});
