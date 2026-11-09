import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { prisma } from "@/lib/prisma";
import { MODULES } from "@/lib/permissions";

/**
 * Login central com o SAC Avodah.
 *
 * O SAC é o dono do cadastro e da senha. No login, o CRM pergunta ao SAC (porta
 * interna, com segredo) se o e-mail e a senha conferem; se sim, cria ou atualiza
 * o usuário daqui e guarda o hash da mesma senha, para o Better Auth abrir a
 * sessão como sempre. Quem é arquivado no SAC ou troca a senha lá passa a valer
 * aqui no próximo login.
 */

export type PapelSac = "admin" | "supervisor" | "atendente";
export type PessoaSac = { id: string; nome: string; email: string; papel: PapelSac };

export type RespostaSac =
  | { ok: true; pessoa: PessoaSac }
  | { ok: false; motivo: "invalida" | "bloqueado" | "trocar_senha" }
  | { ok: false; motivo: "indisponivel" };

export const ssoAtivo = () => Boolean(process.env.SAC_SSO_URL && process.env.CRM_SSO_SEGREDO);

export async function conferirNoSac(email: string, senha: string): Promise<RespostaSac> {
  const base = (process.env.SAC_SSO_URL ?? "").replace(/\/+$/, "");
  try {
    const resposta = await fetch(`${base}/api/interno/credencial`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-crm-segredo": process.env.CRM_SSO_SEGREDO ?? "" },
      body: JSON.stringify({ email, senha }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!resposta.ok) {
      console.error(`[sso] SAC respondeu ${resposta.status}`);
      return { ok: false, motivo: "indisponivel" };
    }
    return (await resposta.json()) as RespostaSac;
  } catch (erro) {
    console.error("[sso] SAC fora do ar:", erro instanceof Error ? erro.message : erro);
    return { ok: false, motivo: "indisponivel" };
  }
}

/* Cargos criados para quem chega do SAC. Depois o admin do CRM pode trocar o cargo de cada um. */
const CARGOS_SAC: Record<Exclude<PapelSac, "admin">, { name: string; description: string; modulos: string[]; chat: string[] }> = {
  supervisor: {
    name: "Supervisor (SAC)",
    description: "Criado no primeiro acesso de um supervisor do SAC.",
    modulos: MODULES.map((m) => m.key).filter((key) => !["usuarios", "cargos", "permissoes"].includes(key)),
    chat: ["chat.viewAll", "chat.assume", "chat.transfer", "chat.close", "chat.queues"],
  },
  atendente: {
    name: "Atendente (SAC)",
    description: "Criado no primeiro acesso de um atendente do SAC.",
    modulos: ["painel", "contatos", "chat"],
    chat: ["chat.assume", "chat.transfer", "chat.close"],
  },
};

async function cargoPara(papel: Exclude<PapelSac, "admin">) {
  const cargo = CARGOS_SAC[papel];
  const permissions = Object.fromEntries([...cargo.modulos, ...cargo.chat].map((key) => [key, true]));
  const existente = await prisma.role.findUnique({ where: { name: cargo.name }, select: { id: true } });
  if (existente) return existente.id;
  const criado = await prisma.role.create({ data: { name: cargo.name, description: cargo.description, permissions } });
  return criado.id;
}

/** Cria ou atualiza o usuário do CRM a partir da pessoa do SAC e grava o hash da senha conferida. */
export async function sincronizarPessoa(pessoa: PessoaSac, senha: string) {
  const email = pessoa.email.trim().toLowerCase();
  const atual =
    (await prisma.user.findUnique({ where: { sacPessoaId: pessoa.id }, select: { id: true, role: true } })) ??
    (await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } }));
  const admin = pessoa.papel === "admin";

  let userId: string;
  if (atual) {
    userId = atual.id;
    await prisma.user.update({
      where: { id: userId },
      data: {
        name: pessoa.nome,
        email,
        sacPessoaId: pessoa.id,
        // Bloqueio feito no CRM continua valendo: o SAC libera a senha, não o acesso daqui.
        // Admin no SAC é admin aqui; o resto mantém o cargo que o CRM der.
        ...(admin ? { role: "admin" } : {}),
      },
    });
  } else {
    userId = randomUUID();
    await prisma.user.create({
      data: {
        id: userId,
        name: pessoa.nome,
        email,
        emailVerified: true,
        sacPessoaId: pessoa.id,
        role: admin ? "admin" : "user",
        roleId: admin ? null : await cargoPara(pessoa.papel as Exclude<PapelSac, "admin">),
        teamLevel: admin ? "Administrador" : pessoa.papel === "supervisor" ? "Supervisor" : "Operador",
      },
    });
  }

  const password = await hashPassword(senha);
  const conta = await prisma.account.findFirst({ where: { userId, providerId: "credential" }, select: { id: true } });
  if (conta) await prisma.account.update({ where: { id: conta.id }, data: { password } });
  else await prisma.account.create({ data: { id: randomUUID(), accountId: userId, providerId: "credential", userId, password } });
}
