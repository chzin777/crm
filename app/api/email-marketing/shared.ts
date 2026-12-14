import { NextResponse } from "next/server";
import { EmailMarketingError } from "@/lib/email-marketing/server";

/** Resposta de erro padrão das rotas de e-mail marketing. */
export function emailError(error: unknown, label: string) {
  if (error instanceof EmailMarketingError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error(`[email-marketing] ${label}:`, error);
  return NextResponse.json({ error: "Não foi possível concluir agora. Tente de novo." }, { status: 500 });
}
