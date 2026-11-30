import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { nextDispatchStatus, type DispatchStatus } from "@/lib/nps-funnel";
import type { NpsSurveyType } from "@/lib/nps-scale";

/**
 * Registra a tentativa de envio de uma pesquisa NPS no funil (nunca derruba o envio: falha aqui só vira log).
 * `failed` sem externalId = a Meta recusou na hora (janela, número, modelo); com externalId o webhook avança o status.
 */
export async function recordNpsDispatch(input: {
  surveyType: NpsSurveyType;
  source: "chat" | "automacao";
  contactId: string | null;
  phone: string | null;
  feedbackId?: string | null;
  chatMessageId?: string | null;
  externalId?: string | null;
  failed?: boolean;
  failureReason?: string | null;
}) {
  const now = new Date();
  try {
    await prisma.npsDispatch.create({
      data: {
        id: randomUUID(),
        surveyType: input.surveyType,
        source: input.source,
        contactId: input.contactId,
        phone: input.phone,
        feedbackId: input.feedbackId ?? null,
        chatMessageId: input.chatMessageId ?? null,
        externalId: input.externalId ?? null,
        status: input.failed ? "failed" : "sent",
        failureReason: input.failed ? (input.failureReason ?? "Falha no envio").slice(0, 500) : null,
        sentAt: input.failed ? null : now,
        failedAt: input.failed ? now : null,
      },
    });
  } catch (error) {
    console.error("[nps] falha ao registrar envio da pesquisa no funil:", error);
  }
}

type StatusEvent = { id?: string; status?: string; timestamp?: string; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] };

/** Webhook da Meta: avança o status da pesquisa (sent → delivered → read; failed com motivo) e grava o horário. */
export async function applyNpsDispatchStatus(event: StatusEvent) {
  if (!event.id || !event.status) return;
  const row = await prisma.npsDispatch.findUnique({ where: { externalId: event.id }, select: { id: true, status: true } });
  if (!row) return;
  const next = nextDispatchStatus(row.status as DispatchStatus, event.status);
  if (!next) return;
  const at = event.timestamp ? new Date(Number(event.timestamp) * 1000) : new Date();
  const error = event.errors?.[0];
  await prisma.npsDispatch.update({
    where: { id: row.id },
    data: {
      status: next,
      ...(next === "delivered" ? { deliveredAt: at } : {}),
      ...(next === "read" ? { readAt: at } : {}),
      ...(next === "failed" ? { failedAt: at, failureReason: `${error?.code ? `${error.code}: ` : ""}${error?.error_data?.details ?? error?.title ?? error?.message ?? "Falha informada pela Meta"}`.slice(0, 500) } : {}),
    },
  });
}
