import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireApiSession } from "@/lib/api-auth";
import { invalidateCache } from "@/lib/cache";
import { forbidUnless } from "@/lib/api-auth";
import { formatCpf } from "@/lib/contact-search";
import { ownContactIds } from "@/lib/own-clients";
import { cpfProblem, onlyDigits } from "@/lib/contact-form";
import { attachDirectsByHandle } from "@/lib/instagram/link";
import { INSTAGRAM_HANDLE_ERROR, normalizeInstagramHandle } from "@/lib/instagram/handle";

const contactSchema = z.object({
  nome: z.string({ message: "Informe o nome." }).trim().min(1, "Informe o nome.").max(200, "Nome com no máximo 200 letras."),
  telefone: z.string().trim().max(40, "Telefone muito longo.").default(""),
  // E-mail só é validado quando muda (abaixo): e-mail legado do ERP ("NAO@TEM") não trava salvar o resto.
  email: z.string().trim().max(200, "E-mail muito longo.").default(""),
  dataNascimento: z.string().trim().max(80).default(""),
  categoria: z.enum(["cliente", "lead", "nps", "inativo"], { message: "Categoria inválida." }),
  segmento: z.string().trim().max(200, "Perfil/segmento muito longo.").default(""),
  /** Com ou sem máscara; ausente = não mexe no CPF. */
  cpf: z.string().trim().max(20, "CPF deve ter 11 números.").optional(),
  /** O operador já viu o aviso de CPF em outro cadastro e quer salvar mesmo assim. */
  confirmDuplicate: z.boolean().optional(),
  /** @ do Instagram; ausente = não mexe. */
  instagram: z.string().trim().max(120).optional(),
});
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CONTACT_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  instagram: true,
  birthDate: true,
  category: true,
  segment: true,
  store: true,
  cpf: true,
  gender: true,
  occupation: true,
  city: true,
  neighborhood: true,
  state: true,
  npsResponses: { select: { rating: true } },
  lastPurchaseDate: true,
  prescriptionExpiry: true,
  createdAt: true,
  purchases: true,
  totalSpent: true,
} satisfies Prisma.ContactSelect;

/** Formato do contato usado pela ficha de /contatos e pelo modal de /clientes-vip. */
function toContact(contact: Prisma.ContactGetPayload<{ select: typeof CONTACT_SELECT }>) {
  return {
    id: contact.id,
    nome: contact.name,
    telefone: contact.phone ?? "",
    email: contact.email ?? "",
    instagram: contact.instagram ?? "",
    dataNascimento: contact.birthDate ?? "",
    categoria: contact.category,
    segmento: contact.segment ?? "",
    loja: contact.store ?? "",
    cpf: contact.cpf ? formatCpf(contact.cpf) : "",
    genero: contact.gender ?? "",
    ocupacao: contact.occupation ?? "",
    cidade: contact.city ?? "",
    bairro: contact.neighborhood ?? "",
    estado: contact.state ?? "",
    npsRatings: contact.npsResponses.map((response) => response.rating),
    ultimoContato: contact.lastPurchaseDate ?? "",
    ultimaCompra: contact.lastPurchaseDate ?? "",
    prescricaoValidade: contact.prescriptionExpiry ?? "",
    criadoEm: contact.createdAt.toISOString(),
    compras: contact.purchases,
    totalGasto: contact.totalSpent.toNumber(),
    iniciais: contact.name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase(),
  };
}

/** Ficha completa de um contato (abre o modal a partir de outras telas, ex.: /clientes-vip). */
export async function GET(_request: Request, context: RouteContext<"/api/contacts/[id]">) {
  const forbidden = await forbidUnless("contacts/[id]", "GET");
  if (forbidden) return forbidden;
  const user = await requireApiSession();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const { id } = await context.params;
  const own = await ownContactIds(user.id);
  if (own && !own.has(id)) return Response.json({ error: "Contato não encontrado." }, { status: 404 });
  const contact = await prisma.contact.findUnique({ where: { id }, select: CONTACT_SELECT });
  if (!contact) return Response.json({ error: "Contato não encontrado." }, { status: 404 });
  return Response.json({ data: toContact(contact) });
}

export async function PATCH(request: Request, context: RouteContext<"/api/contacts/[id]">) {
  const forbidden = await forbidUnless("contacts/[id]", "PATCH");
  if (forbidden) return forbidden;
  const user = await requireApiSession();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const parsed = contactSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Revise os dados do contato." }, { status: 400 });

  const { id } = await context.params;
  const values = parsed.data;
  const before = await prisma.contact.findUnique({ where: { id }, select: { email: true, cpf: true, instagram: true } });
  if (!before) return Response.json({ error: "Contato não encontrado." }, { status: 404 });
  const emailChanged = values.email.toLowerCase() !== (before.email ?? "").trim().toLowerCase();
  if (emailChanged && values.email && !EMAIL.test(values.email)) return Response.json({ error: "E-mail inválido: confira o endereço (ex.: cliente@email.com)." }, { status: 400 });
  const cpf = values.cpf === undefined ? undefined : onlyDigits(values.cpf);
  const cpfChanged = cpf !== undefined && cpf !== onlyDigits(before.cpf);
  if (cpfChanged) {
    const problem = cpfProblem(cpf);
    if (problem) return Response.json({ error: problem }, { status: 400 });
    if (cpf && !values.confirmDuplicate) {
      const others = await prisma.contact.findMany({ where: { cpfDigits: cpf, id: { not: id } }, select: { name: true }, take: 3 });
      if (others.length) {
        const names = [...new Set(others.map((item) => item.name))].join(", ");
        return Response.json({ error: `Este CPF já está no cadastro de ${names}. Confira se é a mesma pessoa antes de salvar.`, code: "cpf_duplicado" }, { status: 409 });
      }
    }
  }
  const instagram = values.instagram === undefined ? undefined : normalizeInstagramHandle(values.instagram);
  if (instagram === null) return Response.json({ error: INSTAGRAM_HANDLE_ERROR }, { status: 400 });
  const instagramChanged = instagram !== undefined && instagram !== (before.instagram ?? "");
  const contact = await prisma.contact.update({
    where: { id },
    data: {
      name: values.nome,
      phone: values.telefone || null,
      ...(cpfChanged ? { cpf: cpf || null } : {}),
      email: emailChanged ? values.email || null : before.email,
      birthDate: values.dataNascimento || null,
      category: values.categoria,
      segment: values.segmento || null,
      ...(instagramChanged ? { instagram: instagram || null } : {}),
    },
    select: CONTACT_SELECT,
  });
  if (instagramChanged && instagram) await attachDirectsByHandle(id, instagram);
  await invalidateCache("dashboard", "audience:store:");
  return Response.json({ data: toContact(contact) });
}
