import { prisma } from "@/lib/prisma";
import { getUserAccess, requireApiSession } from "@/lib/api-auth";
import { ensureInstance, listTemplates } from "@/lib/meta-whatsapp";
import { ensureBucket, uploadFile } from "@/lib/minio";
import { friendlyError, listBulkJobs, startBulkJob, toView, type BulkAttachment, type BulkParamSource, type BulkTemplateParam } from "@/lib/bulk-dispatch";
import { forbidUnless } from "@/lib/api-auth";
import { BIRTHDAY_DISPATCH_PREFIX } from "@/lib/birthdays";
import { birthdayEligibleIds } from "@/lib/birthdays-db";
import { insideWindow } from "@/lib/whatsapp-window";
import { readCampaign } from "@/lib/campaign-dispatch";
import { FIXED_PREFIX } from "@/lib/campaign-wizard";
import { formatBr } from "@/lib/br-time";

const MAX_FILES = 5;
const MAX_FILE_SIZE = 16 * 1024 * 1024;
const ALLOWED = (type: string) => type.startsWith("image/") || type.startsWith("video/") || type === "application/pdf";
const SOURCES: BulkParamSource[] = ["primeiro_nome", "nome", "telefone", "nome_atendente", "primeiro_nome_atendente", "manual"];

function parseTemplateParams(raw: FormDataEntryValue | null): BulkTemplateParam[] | null {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(String(raw));
    if (!Array.isArray(parsed)) return null;
    // Aceita também o formato antigo (lista de textos fixos).
    return parsed.map((item) => typeof item === "string"
      ? { source: "manual" as const, value: item }
      : { source: SOURCES.includes(item?.source) ? item.source : "manual", value: String(item?.value ?? "") });
  } catch {
    return null;
  }
}

/**
 * recent=1: lotes do próprio usuário ativos ou das últimas 24h (indicador flutuante).
 * Sem recent: histórico completo; administradores veem todos e podem filtrar por userId.
 */
export async function GET(request: Request) {
  const forbidden = await forbidUnless("whatsapp/bulk-send", "GET");
  if (forbidden) return forbidden;
  const user = await requireApiSession();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const url = new URL(request.url);
  const recent = url.searchParams.get("recent") === "1";
  const isAdmin = recent ? false : (await getUserAccess(user.id))?.isAdmin ?? false;
  const filterUserId = url.searchParams.get("userId") || undefined;
  const jobs = await listBulkJobs({ userId: user.id, all: isAdmin, filterUserId, recent });
  if (recent) return Response.json({ data: jobs.map((job) => toView(job)) }, { headers: { "Cache-Control": "no-store, max-age=0" } });

  // Operadores para o filtro: todos que já criaram lotes.
  const operators = isAdmin
    ? Object.values(Object.fromEntries((await listBulkJobs({ userId: user.id, all: true })).map((job) => [job.userId, { id: job.userId, name: job.userName || "Sem nome" }])))
    : [];
  return Response.json({ data: jobs.map((job) => toView(job)), isAdmin, operators });
}

/** Cria o lote e responde na hora; os envios seguem em fila no servidor. */
export async function POST(request: Request) {
  const forbidden = await forbidUnless("whatsapp/bulk-send", "POST");
  if (forbidden) return forbidden;
  const user = await requireApiSession();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });

  const formData = await request.formData();
  const contactIdsRaw = formData.get("contactIds");
  const stageName = String(formData.get("stageName") ?? "Pipeline");
  const text = String(formData.get("text") ?? "");
  const templateName = String(formData.get("templateName") ?? "").trim();
  const templateLanguage = String(formData.get("templateLanguage") ?? "pt_BR");
  const templateParams = parseTemplateParams(formData.get("templateParams"));
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);

  let contactIds: string[];
  try {
    contactIds = JSON.parse(contactIdsRaw as string);
  } catch {
    return Response.json({ error: "Lista de contatos inválida." }, { status: 400 });
  }

  if (!Array.isArray(contactIds) || contactIds.length === 0) {
    return Response.json({ error: "Nenhum contato selecionado." }, { status: 400 });
  }
  if (!templateParams) return Response.json({ error: "Variáveis do modelo inválidas." }, { status: 400 });
  if (!templateName && !text.trim() && files.length === 0) return Response.json({ error: "Mensagem vazia." }, { status: 400 });
  if (files.length > MAX_FILES) return Response.json({ error: `Máximo de ${MAX_FILES} arquivos.` }, { status: 400 });
  const invalidFile = files.find((file) => !ALLOWED(file.type) || file.size > MAX_FILE_SIZE);
  if (invalidFile) return Response.json({ error: `Arquivo não permitido: ${invalidFile.name}` }, { status: 400 });

  // Aniversariantes: número bloqueado no atendimento ou já parabenizado nos últimos 30 dias fica de fora (trava no servidor).
  if (stageName.startsWith(BIRTHDAY_DISPATCH_PREFIX)) {
    // Quase todos estão fora da janela de 24 h do WhatsApp: só modelo aprovado pela Meta, sem texto livre nem anexo.
    if (!templateName || files.length > 0) return Response.json({ error: "O envio de parabéns aceita apenas modelos aprovados pela Meta." }, { status: 400 });
    const approved = (await listTemplates().catch(() => [])).some((item) => item.name === templateName && item.language === templateLanguage && item.status === "APPROVED");
    if (!approved) return Response.json({ error: "Este modelo não está aprovado pela Meta. Escolha um modelo aprovado." }, { status: 400 });
    contactIds = await birthdayEligibleIds(contactIds.filter((id): id is string => typeof id === "string"));
    if (contactIds.length === 0) return Response.json({ error: "Nenhum contato disponível: os selecionados estão bloqueados ou já foram parabenizados nos últimos 30 dias." }, { status: 400 });
  }

  let contacts = await prisma.contact.findMany({
    // Opt-out (SAIR/PARAR) e número sem WhatsApp (erro 131026): fora de qualquer envio em massa pago.
    where: { id: { in: contactIds }, marketingOptOut: false, invalidWhatsApp: false },
    select: { id: true, phone: true, name: true },
  });
  if (contacts.length === 0) return Response.json({ error: "Nenhum contato disponível: os selecionados não foram encontrados ou pediram para não receber campanhas." }, { status: 400 });

  // Regra das 24h (novo disparo para quem respondeu à campanha): mensagem livre só para quem falou com a loja nas
  // últimas 24h; os demais ficam de fora do lote (a Meta recusaria). Modelo aprovado vai para todos.
  if (formData.get("windowOnly") === "1" && templateName) {
    const approved = (await listTemplates().catch(() => [])).some((item) => item.name === templateName && item.language === templateLanguage && item.status === "APPROVED");
    if (!approved) return Response.json({ error: "Este modelo não está aprovado pela Meta. Escolha um modelo aprovado." }, { status: 400 });
  }
  if (formData.get("windowOnly") === "1" && !templateName) {
    const inbound = await prisma.chatConversation.groupBy({ by: ["contactId"], where: { channel: "whatsapp", contactId: { in: contacts.map((contact) => contact.id) } }, _max: { lastInboundAt: true } });
    const open = new Set(inbound.filter((row) => insideWindow(row._max.lastInboundAt)).map((row) => row.contactId));
    contacts = contacts.filter((contact) => open.has(contact.id));
    if (contacts.length === 0) return Response.json({ error: "Nenhum contato dentro da janela de 24h: para quem respondeu há mais de 24h, use um modelo aprovado." }, { status: 400 });
  }

  try {
    await ensureInstance();
    // Anexos ficam no armazenamento para o envio continuar mesmo se o servidor reiniciar.
    let attachments: BulkAttachment[] = [];
    if (!templateName && files.length > 0) {
      await ensureBucket();
      attachments = await Promise.all(files.map(async (file) => {
        const { key } = await uploadFile(Buffer.from(await file.arrayBuffer()), file.name, file.type, "bulk");
        return { key, fileName: file.name, mimetype: file.type };
      }));
    }
    // A categoria (marketing/utilidade) define o custo do lote.
    const category = templateName
      ? (await listTemplates().catch(() => [])).find((item) => item.name === templateName && item.language === templateLanguage)?.category
      : undefined;
    // Novo disparo para quem respondeu: vira uma campanha própria em /campanhas (funil, respostas e vendas).
    const sourceId = String(formData.get("sourceCampaignId") ?? "").trim();
    const source = sourceId && formData.get("windowOnly") === "1" ? await readCampaign(sourceId) : null;
    const campaign = source ? {
      nome: `${source.nome} · novo disparo (respostas ${formatBr(new Date(), { day: "2-digit", month: "2-digit" })})`,
      publico: `Responderam "${source.nome}"`,
      audienceDescription: `${contacts.length} contatos que responderam "${source.nome}"${templateName ? "" : " (dentro da janela de 24h)"}.`,
      resendOf: source.id,
      rotuloDisparos: "contatos no público",
      taxaResposta: 0,
      mensagem: templateName ? "" : text,
      anexos: attachments.map((file) => ({ name: file.fileName, size: 0, type: file.mimetype })),
      modelo: templateName
        ? { name: templateName, language: templateLanguage, params: templateParams.map((param) => (param.source === "manual" ? `${FIXED_PREFIX}${param.value}` : param.source)) }
        : null,
      ...(templateName ? { metaApprovalStatus: "APPROVED" } : {}),
      ...(typeof source.aiAutoReplyEnabled === "boolean" ? { aiAutoReplyEnabled: source.aiAutoReplyEnabled } : {}),
      ...(source.attributionWindowDays != null ? { attributionWindowDays: source.attributionWindowDays } : {}),
    } : undefined;
    const job = await startBulkJob({
      userId: user.id,
      stageName,
      contacts,
      text,
      template: templateName ? { name: templateName, language: templateLanguage, params: templateParams, category } : null,
      attachments,
      campaign,
    });
    return Response.json({ data: toView(job, true) }, { status: 202 });
  } catch (error) {
    console.error("[whatsapp/bulk-send] falha ao criar o lote:", error);
    return Response.json({ error: friendlyError(error) }, { status: 422 });
  }
}
