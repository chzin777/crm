import { requireModule } from "@/lib/api-auth";
import { billingErrorResponse } from "@/lib/billing/api";
import { getCustomers } from "@/lib/billing/service";
import { parseFilters, pickBillingPhone } from "@/lib/billing/rules";

/** Inadimplentes e a vencer (VMSet), agrupados por cliente, com etapa da régua e validade do telefone. */
export async function POST(request: Request) {
  const guard = await requireModule("financeiro");
  if (guard.response) return guard.response;
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const parsed = parseFilters(body.filters);
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
    const { groups, stores } = await getCustomers(parsed.filters, { fresh: body.fresh === true });
    const customers = groups.map((group) => {
      const phone = pickBillingPhone(group.mobile, group.phone);
      return {
        cpf: group.cpf, name: group.name, store: group.store, storeCode: group.storeCode, amount: group.amount, oldestDue: group.oldestDue, daysLate: group.daysLate, stage: group.stage,
        phone: phone.ok ? phone.phone : (group.mobile || group.phone || null), phoneValid: phone.ok, phoneReason: phone.ok ? null : phone.reason,
        titles: group.titles.map((title) => ({
          id: title.id, ref: `${title.number}${title.installment ? `/${title.installment}` : ""}`, due: title.due, amount: title.amount, daysLate: title.daysLate,
          call1: title.calls[1]?.status ?? null, call2: title.calls[2]?.status ?? null,
        })),
      };
    });
    const totals = {
      customers: customers.length,
      titles: customers.reduce((sum, item) => sum + item.titles.length, 0),
      amount: Math.round(customers.reduce((sum, item) => sum + item.amount, 0) * 100) / 100,
      invalidPhones: customers.filter((item) => !item.phoneValid).length,
    };
    return Response.json({ customers, stores, totals });
  } catch (error) {
    return billingErrorResponse(error, "clientes");
  }
}
