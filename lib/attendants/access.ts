import "server-only";
import { prisma } from "@/lib/prisma";
import { resolvePermissions } from "@/lib/permissions";

export type AttendanceAccess = { viewAll: boolean; audit: boolean; configure: boolean };

/**
 * /atendentes por ação do cargo (/permissoes):
 * - audit (atendentes.auditar): aprovar/reprovar (individual e em massa) e atualizar a apuração;
 * - configure (atendentes.configurar): metas e regras;
 * - viewAll (atendentes.visaoGeral): Visão Admin, a equipe toda; desligada = Visão Atendente, só o próprio desempenho
 *   (nela auditar e configurar ficam sem efeito: as duas agem sobre a equipe).
 */
export async function attendanceAccess(userId: string): Promise<AttendanceAccess> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, banned: true, roleRef: { select: { permissions: true } } },
  });
  if (!user || user.banned) return { viewAll: false, audit: false, configure: false };
  const all = resolvePermissions(user.role, user.roleRef?.permissions);
  const viewAll = all["atendentes.visaoGeral"];
  return { viewAll, audit: viewAll && all["atendentes.auditar"], configure: viewAll && all["atendentes.configurar"] };
}

/** Aprovar/reprovar atribuições (individual e em massa) e atualizar a apuração. */
export async function canManageAttendanceAttributions(userId: string) {
  return (await attendanceAccess(userId)).audit;
}

/** Metas e regras de atribuição. */
export async function canConfigureAttendance(userId: string) {
  return (await attendanceAccess(userId)).configure;
}
