/**
 * Clientes sem compra há mais de N meses, por loja (exportação do /contatos, só administrador).
 * A pessoa é o CPF (cadastros repetidos contam como um só): se comprou há pouco em qualquer loja da rede, não entra.
 * Fica na loja da última compra; quem nunca comprou não entra (não há data para contar).
 */
export const INACTIVE_MONTHS = [6, 12, 18, 24, 36] as const;

export type InactiveCustomer = { store: string; name: string; phone: string | null; city: string | null; lastPurchase: string; optOut: boolean };

/** Dia (aaaa-mm-dd) N meses antes de `today`; mês mais curto usa o último dia dele (31/08 − 6 meses = 28/02). */
export function inactiveCutoff(today: string, months: number): string {
  const [year, month, day] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/** Nome da aba: "Loja 01", "Loja 202". */
export const storeSheetName = (code: string) => `Loja ${code.padStart(2, "0")}`;

/** Planilha com uma aba por loja, na ordem dos códigos (loja sem ninguém fica só com o cabeçalho). */
export async function inactiveCustomersFile(rows: InactiveCustomer[], stores: string[], showPhone: (phone: string | null) => string): Promise<ArrayBuffer> {
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  for (const store of [...stores].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }))) {
    const items = rows.filter((row) => row.store === store);
    const sheet = XLSX.utils.aoa_to_sheet([
      ["Nome", "Telefone", "Cidade", "Última compra", "Aceita campanhas"],
      ...items.map((row) => [row.name, showPhone(row.phone), row.city ?? "", { t: "n", v: excelDay(row.lastPurchase), z: "dd/mm/yyyy" }, row.optOut ? "Não" : "Sim"]),
    ]);
    sheet["!cols"] = [{ wch: 38 }, { wch: 20 }, { wch: 24 }, { wch: 15 }, { wch: 17 }];
    sheet["!autofilter"] = { ref: `A1:E${items.length + 1}` };
    XLSX.utils.book_append_sheet(book, sheet, storeSheetName(store));
  }
  return XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

/** Dia aaaa-mm-dd como número de série do Excel (sem depender do fuso do servidor). */
const excelDay = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000) + 25569;
