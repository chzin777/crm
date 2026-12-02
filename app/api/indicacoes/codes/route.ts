import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { actorOf, referralErrorResponse, requireReferrals } from "@/lib/referrals/api";
import { benefitOf, contactNames, getOrCreateCode, isLive, referralLink } from "@/lib/referrals/server";
import { firstName } from "@/lib/referrals/shared";
import { isWindowOpen } from "@/lib/chat/conversation";

const body = z.object({ campaignId: z.string().min(1), contactId: z.string().min(1) });

/** Texto para o indicador compartilhar com os amigos (com o link curto). */
const shareText = (name: string, link: string, referrerPrize: string, referredPrize: string) =>
  `Olá, ${firstName(name) || "cliente"}! Indique a Óticas Brasil para seus amigos: quem comprar pelo seu link ganha ${referredPrize} e você ganha ${referrerPrize}. Seu link: ${link}`;

/** Links gerados (mais recentes) com cliques e indicações de cada um. */
export async function GET(request: Request) {
  const guard = await requireReferrals();
  if (guard.response) return guard.response;
  const url = new URL(request.url);
  const campaignId = url.searchParams.get("campaignId") || undefined;
  const codes = await prisma.referralCode.findMany({ where: { campaignId }, orderBy: { createdAt: "desc" }, take: 100, include: { campaign: { select: { name: true } }, _count: { select: { referrals: true } } } });
  const names = await contactNames(codes.map((row) => row.referrerContactId));
  return Response.json({
    data: codes.map((row) => ({
      id: row.id, code: row.code, link: referralLink(row.code), campaignId: row.campaignId, campaignName: row.campaign.name, clicks: row.clicks, lastClickAt: row.lastClickAt,
      referrals: row._count.referrals, createdAt: row.createdAt, createdBy: row.createdBy, referrer: names.get(row.referrerContactId) ?? null, referrerContactId: row.referrerContactId,
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}

/** Gera (ou devolve o já existente) link do cliente na campanha, com o texto pronto para enviar. */
export async function POST(request: Request) {
  const guard = await requireReferrals();
  if (guard.response) return guard.response;
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Escolha a campanha e o cliente." }, { status: 400 });
  try {
    const [campaign, contact] = await Promise.all([
      prisma.referralCampaign.findUnique({ where: { id: parsed.data.campaignId } }),
      prisma.contact.findUnique({ where: { id: parsed.data.contactId }, select: { id: true, name: true, phone: true } }),
    ]);
    if (!campaign) return Response.json({ error: "Campanha não encontrada." }, { status: 404 });
    if (!contact) return Response.json({ error: "Cliente não encontrado." }, { status: 404 });
    if (!isLive(campaign)) return Response.json({ error: "A campanha não está ativa ou está fora da vigência." }, { status: 409 });
    const code = await getOrCreateCode(campaign.id, contact.id, actorOf(guard.user).name);
    const link = referralLink(code.code);
    const conversation = await prisma.chatConversation.findUnique({ where: { openKey: contact.id }, select: { lastInboundAt: true } });
    return Response.json({
      data: {
        id: code.id, code: code.code, link, contact, campaignName: campaign.name,
        message: shareText(contact.name, link, benefitOf(campaign, "referrer"), benefitOf(campaign, "referred")),
        windowOpen: isWindowOpen(conversation?.lastInboundAt ?? null),
      },
    }, { status: 201 });
  } catch (error) {
    return referralErrorResponse(error, "gerar link");
  }
}
