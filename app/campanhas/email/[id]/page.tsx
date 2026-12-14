import { EmailCampaignEditor } from "@/components/email-marketing/EmailCampaignEditor";

export const metadata = { title: "Editor de e-mail | CRM Óticas Brasil" };

/**
 * Com cacheComponents, rota dinâmica precisa de ao menos um parâmetro conhecido no build (o menu usa usePathname);
 * os ids reais das campanhas são renderizados sob demanda.
 */
export async function generateStaticParams() {
  return [{ id: "exemplo" }];
}

export default async function EmailCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EmailCampaignEditor campaignId={id} />;
}
