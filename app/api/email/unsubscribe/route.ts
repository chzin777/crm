import { NextResponse } from "next/server";
import { unsubscribeEmail, verifyUnsubscribeToken } from "@/lib/email-marketing/server";

/**
 * Descadastro do e-mail marketing (público, sem login): botão da página /e/sair e o "cancelar inscrição" de um
 * clique do Gmail/Outlook (List-Unsubscribe-Post). Só POST: robôs que abrem links (antivírus) não descadastram.
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  let token = url.searchParams.get("t") ?? "";
  if (!token) {
    const body = (await request.json().catch(() => null)) as { t?: unknown } | null;
    token = typeof body?.t === "string" ? body.t : "";
  }
  const email = verifyUnsubscribeToken(token);
  if (!email) return NextResponse.json({ error: "Link de descadastro inválido." }, { status: 400 });
  try {
    await unsubscribeEmail(email);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[email-marketing] descadastro:", error);
    return NextResponse.json({ error: "Não foi possível descadastrar agora. Tente de novo." }, { status: 500 });
  }
}
