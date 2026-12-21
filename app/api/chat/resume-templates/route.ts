import { NextResponse } from "next/server";
import { chatError, requireChatActor } from "@/lib/chat/access";
import { readChatSettings } from "@/lib/chat/conversation";
import { pickResumeTemplates } from "@/lib/chat/resume-templates";
import { listTemplates } from "@/lib/meta-whatsapp";
import { ownTemplates } from "@/lib/meta-sample-templates";

/**
 * Modelos de saudação / retomada para a janela de 24h encerrada no /chat (lista da configuração ou escolha
 * automática). Qualquer atendente com acesso ao chat lê; quem configura é Automações > Menu do WhatsApp.
 */
export async function GET() {
  const guard = await requireChatActor(undefined, ["chat"]);
  if (guard.response) return guard.response;
  try {
    const [templates, settings] = await Promise.all([listTemplates(), readChatSettings()]);
    const { templates: picked, source } = pickResumeTemplates(ownTemplates(templates), settings.resumeTemplates);
    return NextResponse.json({
      data: picked.map((template) => ({ name: template.name, language: template.language, status: template.status, body: template.body, category: template.category ?? null })),
      source,
    });
  } catch (error) {
    console.error("[chat/resume-templates] falha ao listar modelos:", error);
    return chatError("Não foi possível carregar os modelos de retomada.", 422);
  }
}
