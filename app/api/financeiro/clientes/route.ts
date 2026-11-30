import { requireModule } from "@/lib/api-auth";
import { billingErrorResponse } from "@/lib/billing/api";
import { getCustomers } from "@/lib/billing/service";
import { paginate, parseFilters, parsePagination, pickBillingPhone } from "@/lib/billing/rules";

/**
 * Inadimplentes e a vencer (VMSet), agrupados por cliente, com etapa da régua e validade do telefone.
 * Paginado: `page` / `pageSize` (ou `limit`, teto 100) no corpo ou na query, aplicados DEPOIS de todos os filtros.
 * Os totais (`totals`) são da base filtrada inteira, não só da página.
 */
export async function POST(request: Request) {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = parseFilters(body.filters);
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
    const query = new URL(request.url).searchParams;
    const pagination = parsePagination({
      page: body.page ?? query.get("page") ?? undefined,
      pageSize: body.pageSize ?? query.get("pageSize") ?? undefined,
      limit: body.limit ?? query.get("limit") ?? undefined,
    });
    const { groups, stores } = await getCustomers(parsed.filters, { fresh: body.fresh === true });
    const phones = groups.map((group) => pickBillingPhone(group.mobile, group.phone));
    const totals = {
      customers: groups.length,
      titles: groups.reduce((sum, group) => sum + group.titles.length, 0),
      amount: Math.round(groups.reduce((sum, group) => sum + group.amount, 0) * 100) / 100,
      invalidPhones: phones.filter((phone) => !phone.ok).length,
    };
    const page = paginate(groups.map((group, index) => ({ group, phone: phones[index] })), pagination);
    const customers = page.items.map(({ group, phone }) => ({
      cpf: group.cpf, name: group.name, store: group.store, storeCode: group.storeCode, amount: group.amount, oldestDue: group.oldestDue, daysLate: group.daysLate, stage: group.stage,
      phone: phone.ok ? phone.phone : (group.mobile || group.phone || null), phoneValid: phone.ok, phoneReason: phone.ok ? null : phone.reason,
      titles: group.titles.map((title) => ({
        id: title.id, ref: `${title.number}${title.installment ? `/${title.installment}` : ""}`, due: title.due, amount: title.amount, daysLate: title.daysLate,
        call1: title.calls[1]?.status ?? null, call2: title.calls[2]?.status ?? null,
      })),
    }));
    return Response.json({
      customers, items: customers, stores, totals,
      page: page.page, pageSize: page.pageSize, totalCount: page.totalCount, totalPages: page.totalPages,
    });
  } catch (error) {
    return billingErrorResponse(error, "clientes");
  }
}
