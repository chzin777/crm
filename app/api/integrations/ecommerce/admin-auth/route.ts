import { randomUUID, timingSafeEqual } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ECOMMERCE_PERMISSIONS, resolvePermissions } from "@/lib/permissions";

/**
 * Login do painel da loja online com o usuário do CRM (chamada servidor a servidor do e-commerce,
 * protegida por INTEGRATION_SHARED_SECRET). As permissões no painel da loja vêm do cargo em /permissoes
 * (grupo "Painel da loja online"); admin do CRM tem todas.
 * POST { email, password } -> confere a senha; POST { userId } -> revalida (usuário bloqueado ou permissões mudadas).
 * POST { email, password, name, provision: true } -> usuário antigo criado só no painel da loja (a loja já conferiu a
 * senha dele): se o e-mail não existe no CRM, cria a conta aqui com a mesma senha e o cargo "Painel da loja online",
 * para que todos os usuários sejam gerenciados em /usuarios.
 */

const STORE_ROLE_NAME = "Painel da loja online";

async function provisionStoreUser(email: string, password: string, name: string) {
  const storePermissions = Object.fromEntries(ECOMMERCE_PERMISSIONS.map((item) => [item.key, true]));
  const role = await prisma.role.upsert({
    where: { name: STORE_ROLE_NAME },
    update: {},
    create: { name: STORE_ROLE_NAME, description: "Acesso só ao painel da loja online (criado para os usuários que vieram da loja)", permissions: storePermissions },
  });
  const id = randomUUID();
  await prisma.user.create({
    data: {
      id,
      name: name || email,
      email,
      emailVerified: true,
      roleId: role.id,
      mustChangePassword: false,
      accounts: { create: { id: randomUUID(), accountId: id, providerId: "credential", password: await hashPassword(password) } },
    },
  });
}

function authorized(request: Request) {
  const secret = process.env.INTEGRATION_SHARED_SECRET;
  const token = (request.headers.get("authorization") || "").match(/^Bearer (.+)$/i)?.[1];
  if (!secret || !token) return false;
  const received = Buffer.from(token);
  const expected = Buffer.from(secret);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

const ecommercePermissionsOf = (role: string | null, permissions: unknown) => {
  const all = resolvePermissions(role, permissions);
  return ECOMMERCE_PERMISSIONS.filter((item) => all[item.key]).map((item) => item.ecommerce);
};

const userSelect = { id: true, name: true, email: true, role: true, banned: true, banExpires: true, roleRef: { select: { permissions: true } } } as const;

const isBanned = (user: { banned: boolean; banExpires: Date | null }) => user.banned && (!user.banExpires || user.banExpires > new Date());

export async function POST(request: Request) {
  if (!authorized(request)) return Response.json({ error: "Não autorizado." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown; userId?: unknown; name?: unknown; provision?: unknown } | null;

  // Revalidação de quem já entrou: ativo e com quais permissões
  if (typeof body?.userId === "string" && body.userId) {
    const user = await prisma.user.findUnique({ where: { id: body.userId }, select: userSelect });
    if (!user || isBanned(user)) return Response.json({ active: false, permissions: [] });
    return Response.json({ active: true, name: user.name, email: user.email, permissions: ecommercePermissionsOf(user.role, user.roleRef?.permissions) });
  }

  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase().slice(0, 254) : "";
  const password = typeof body?.password === "string" ? body.password.slice(0, 200) : "";
  if (!email || !password) return Response.json({ error: "Informe e-mail e senha." }, { status: 400 });

  const findUser = () => prisma.user.findUnique({ where: { email }, select: { ...userSelect, accounts: { where: { providerId: "credential" }, select: { password: true } } } });
  let user = await findUser();
  if (!user && body?.provision === true) {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
    await provisionStoreUser(email, password, name).catch((error) => console.error("[ecommerce:admin-auth] falha ao criar usuário vindo da loja:", error));
    user = await findUser();
  }
  const hash = user?.accounts[0]?.password;
  const context = await auth.$context;
  const valid = Boolean(hash) && await context.password.verify({ hash: hash as string, password });
  if (!user || !valid) return Response.json({ error: "E-mail ou senha incorretos." }, { status: 401 });
  if (isBanned(user)) return Response.json({ error: "Este usuário está bloqueado no CRM." }, { status: 403 });

  const permissions = ecommercePermissionsOf(user.role, user.roleRef?.permissions);
  if (!permissions.length) return Response.json({ error: "Seu usuário do CRM não tem acesso ao painel da loja. Peça a liberação em Permissões no CRM." }, { status: 403 });
  return Response.json({ user: { id: user.id, name: user.name, email: user.email }, permissions });
}
