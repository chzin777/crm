import { z } from "zod";
import { getUserAccess, requireApiSession } from "@/lib/api-auth";
import { auditAction } from "@/lib/audit-log";
import { brDay } from "@/lib/br-time";
import { formatPhone } from "@/lib/chat/phone";
import { inactiveCustomersFile, inactiveCutoff, INACTIVE_MONTHS } from "@/lib/inactive-customers";
import { loadInactiveCustomers, salesStoreOptions } from "@/lib/inactive-customers-db";

export const maxDuration = 120;

const schema = z.object({
  stores: z.array(z.string().regex(/^[1-9]\d{0,5}$/)).min(1).max(200),
  months: z.number().refine((value) => (INACTIVE_MONTHS as readonly number[]).includes(value)),
});

/** Exportação em massa de dados de clientes: só administrador (não há permissão de cargo que libere). */
async function requireAdmin() {
  const user = await requireApiSession();
  if (!user) return { response: Response.json({ error: "Não autenticado." }, { status: 401 }) };
  const access = await getUserAccess(user.id);
  if (!access?.isAdmin) return { response: Response.json({ error: "Só administradores podem exportar clientes." }, { status: 403 }) };
  return { user };
}

/** Lojas que podem ser escolhidas na exportação. */
export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  return Response.json({ data: await salesStoreOptions() });
}

/** Planilha .xlsx dos clientes sem compra há mais de N meses, uma aba por loja. */
export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const input = schema.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Escolha pelo menos uma loja e o período." }, { status: 400 });
  const stores = [...new Set(input.data.stores)];
  const { months } = input.data;
  const rows = await loadInactiveCustomers(stores, inactiveCutoff(brDay(), months));
  await auditAction(guard.user, `Exportou ${rows.length} clientes sem compra há mais de ${months} meses`, { lojas: stores.join(", "), meses: months, clientes: rows.length });
  if (!rows.length) return Response.json({ error: "Nenhum cliente encontrado com esses filtros." }, { status: 404 });
  const file = await inactiveCustomersFile(rows, stores, (phone) => (phone ? formatPhone(phone) : ""));
  return new Response(file, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="clientes-sem-compra-${months}-meses.xlsx"`,
      "Cache-Control": "no-store",
      "X-Total-Clientes": String(rows.length),
    },
  });
}
