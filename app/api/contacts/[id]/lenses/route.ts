import { forbidUnless } from "@/lib/api-auth";
import { contactCpf, customerLab } from "@/lib/unilentes/customer-lab-db";

/** Lentes do cliente: OS de laboratório do VMSet (pelo CPF) com o andamento na Unilentes. */
export async function GET(_request: Request, context: RouteContext<"/api/contacts/[id]/lenses">) {
  const forbidden = await forbidUnless("contacts/[id]/lenses", "GET");
  if (forbidden) return forbidden;

  const { id } = await context.params;
  const cpf = await contactCpf(id);
  if (!cpf) return Response.json({ status: "no_cpf", orders: [] });
  const result = await customerLab(cpf);
  if (result.status !== "ok") return Response.json({ status: result.status, orders: [] }, { status: result.status === "unavailable" ? 503 : 200 });
  return Response.json(result);
}
