import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { emailError } from "@/app/api/email-marketing/shared";

type Context = { params: Promise<{ id: string }> };
const STATUSES = ["queued", "sending", "sent", "delivered", "opened", "clicked", "bounced", "complained", "failed", "skipped"];

/** Destinatários da campanha com o status de cada um (paginado, filtro por status e busca). */
export async function GET(request: Request, context: Context) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const { id } = await context.params;
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? "";
  const search = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const page = Math.max(0, Number(url.searchParams.get("page")) || 0);
  const pageSize = 50;
  try {
    const where = {
      campaignId: id,
      ...(STATUSES.includes(status) ? { status } : {}),
      ...(search ? { OR: [{ email: { contains: search.toLowerCase() } }, { name: { contains: search, mode: "insensitive" as const } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.emailSend.findMany({ where, orderBy: [{ sentAt: { sort: "desc", nulls: "last" } }, { email: "asc" }], skip: page * pageSize, take: pageSize, select: { id: true, email: true, name: true, status: true, sentAt: true, deliveredAt: true, openedAt: true, clickedAt: true, failureReason: true, contactId: true } }),
      prisma.emailSend.count({ where }),
    ]);
    return NextResponse.json({ rows, total, page, pageSize });
  } catch (error) {
    return emailError(error, "destinatários");
  }
}
