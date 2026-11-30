import "server-only";
import { prisma } from "@/lib/prisma";
import { resolvePermissions } from "@/lib/permissions";

export type AttendanceAccess = { viewAll: boolean; audit: boolean; configure: boolean };

/**
 * /atendentes por ação do cargo (/permissoes):
 * - audit (atendentes.auditar): aprovar/reprovar (individual e em massa) e atualizar a apuração;
 * - configure (atendentes.configurar): metas e regras;
 * - viewAll: a equipe toda (quem audita, configura ou supervisiona o chat); sem isso, só o próprio desempenho.
 */
export async function attendanceAccess(userId: string): Promise<AttendanceAccess> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, banned: true, roleRef: { select: { permissions: true } } },
  });
  if (!user || user.banned) return { viewAll: false, audit: false, configure: false };
  const all = resolvePermissions(user.role, user.roleRef?.permissions);
  const audit = all["atendentes.auditar"];
  const configure = all["atendentes.configurar"];
  return { viewAll: audit || configure || all["chat.viewAll"], audit, configure };
}

/** Aprovar/reprovar atribuições (individual e em massa) e atualizar a apuração. */
export async function canManageAttendanceAttributions(userId: string) {
  return (await attendanceAccess(userId)).audit;
}

/** Metas e regras de atribuição. */
export async function canConfigureAttendance(userId: string) {
  return (await attendanceAccess(userId)).configure;
}
