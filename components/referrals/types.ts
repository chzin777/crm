import { campaignIsLive } from "@/lib/referrals/shared";

/** Abas da Indicação Premiada e o atalho para trocar de aba (opcionalmente já abrindo uma nova campanha). */
export type ReferralTab = "inicio" | "campanhas" | "links" | "premios" | "site";
export type GoToTab = (tab: ReferralTab, newCampaign?: boolean) => void;

/** Formatos devolvidos pelas APIs de /api/indicacoes (datas em ISO; Decimal vem como texto). */
export type Campaign = {
  id: string; name: string; description: string; isActive: boolean; startsAt: string | null; endsAt: string | null;
  scopeType: "geral" | "produtos"; scopeCategories: string[]; scopeBrands: string[]; scopeProductCodes: string[];
  referrerBenefitType: string; referrerBenefitValue: string | number | null; referrerBenefitDescription: string; referrerBenefitRules: string;
  referredBenefitType: string; referredBenefitValue: string | number | null; referredBenefitDescription: string; referredEligibleItems: string;
  minPurchaseAmount: string | number; requiredOrderStatus: "faturado" | "pedido"; validityDays: number; maxRewardsPerReferrer: number | null;
  blockSelfReferral: boolean; autoRelease: boolean; captureMode: "whatsapp" | "formulario"; welcomeMessage: string;
  notifyTemplateName: string | null; notifyTemplateLanguage: string | null; links: number; clicks: number; referrals: number; createdAt: string;
};

export type Summary = { links: number; clicks: number; leads: number; converted: number; conversionRate: number; pendingRewards: number; redeemedRewards: number; statusCounts: Record<string, number> };

export type ReferralItem = {
  id: string; code: string; campaignId: string; campaignName: string; status: string; statusReason: string | null;
  referredName: string; referredPhone: string; conversationId: string | null; leadAt: string | null; expiresAt: string | null; convertedAt: string | null;
  orderReference: string | null; orderStore: string | null; orderAmount: number | null; releasedAt: string | null;
  referrerRewardCode: string | null; referrerRewardNote: string | null; referredRewardCode: string | null;
  referrerRedeemedAt: string | null; referrerRedeemedBy: string | null; referredRedeemedAt: string | null; referredRedeemedBy: string | null;
  notifyStatus: string | null; notifyError: string | null; notifiedAt: string | null; createdAt: string;
  referrer: { name: string; phone: string | null } | null; referred: { name: string; phone: string | null } | null;
  referrerPrize: string; referredPrize: string; autoRelease: boolean;
};

/** Campanha no ar hoje (ligada e dentro das datas), pelo horário de Brasília. */
export const isLiveNow = (campaign: { isActive: boolean; startsAt: string | null; endsAt: string | null }) =>
  campaignIsLive({ isActive: campaign.isActive, startsAt: campaign.startsAt?.slice(0, 10) || null, endsAt: campaign.endsAt?.slice(0, 10) || null }, new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));

export const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—");
export const fmtDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");
export const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
