import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { requireModule } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { auditDefaultAction } from "@/lib/audit-log";

/** Linhas gravadas com o texto genérico antigo ("Criou ou executou em ...") ganham o texto exato da ação. */
const actionOf = (row: { action: string; method: string; path: string }) =>
  /^(Criou ou executou|Alterou|Excluiu) em /.test(row.action) ? auditDefaultAction(row.method, row.path) : row.action;

const PAGE_SIZE = 50;

/** Dia AAAA-MM-DD de Brasília → instante UTC do início do dia (UTC−3). */
const brStart = (day: string) => new Date(`${day}T03:00:00.000Z`);

/** Log de atividades: quem fez o quê e quando (filtros por pessoa, área, texto e período; paginado). */
export async function GET(request: Request) {
  const guard = await requireModule("logs");
  if (guard.response) return guard.response;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const userId = url.searchParams.get("userId") ?? "";
  const area = url.searchParams.get("area") ?? "";
  const from = url.searchParams.get("from") ?? "";
  const to = url.searchParams.get("to") ?? "";
  const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const where: Prisma.AuditLogWhereInput = {
    // Consultas gravadas no primeiro dia (antes de saírem do log) não aparecem.
    path: { notIn: ["/api/financeiro/regua/pipeline", "/api/financeiro/clientes", "/api/metas/comemoracoes"] },
    ...(userId ? { userId } : {}),
    ...(area ? { area } : {}),
    ...(day.test(from) || day.test(to) ? { createdAt: { ...(day.test(from) ? { gte: brStart(from) } : {}), ...(day.test(to) ? { lt: new Date(brStart(to).getTime() + 86_400_000) } : {}) } } : {}),
    ...(q ? { OR: [{ action: { contains: q, mode: "insensitive" } }, { userName: { contains: q, mode: "insensitive" } }, { userEmail: { contains: q, mode: "insensitive" } }, { path: { contains: q, mode: "insensitive" } }] } : {}),
  };
  try {
    const [rows, total, users, areas] = await Promise.all([
      prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: page * PAGE_SIZE, take: PAGE_SIZE }),
      prisma.auditLog.count({ where }),
      prisma.auditLog.groupBy({ by: ["userId", "userName"], where: { userId: { not: null } }, orderBy: { userName: "asc" } }),
      prisma.auditLog.groupBy({ by: ["area"], orderBy: { area: "asc" } }),
    ]);
    return NextResponse.json({
      rows: rows.map((row) => ({ id: row.id, at: row.createdAt.toISOString(), userName: row.userName, userEmail: row.userEmail, method: row.method, path: row.path, area: row.area, action: actionOf(row), details: row.details, ip: row.ip })),
      total,
      page,
      pageSize: PAGE_SIZE,
      users: [...new Map(users.map((row) => [row.userId!, { id: row.userId!, name: row.userName || "Sem nome" }])).values()],
      areas: areas.map((row) => row.area).filter(Boolean),
    });
  } catch (error) {
    console.error("[audit] falha ao listar:", error);
    return NextResponse.json({ error: "Não foi possível carregar os logs." }, { status: 500 });
  }
}
