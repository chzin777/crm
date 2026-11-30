import { NextResponse } from "next/server";
import { requireApiSession } from "@/lib/api-auth";
import { touchActivity, touchSeen } from "@/lib/chat/operator-presence";

/**
 * Heartbeat de presença do navegador. `{"kind":"activity"}` (padrão): clique, digitação ou troca de página — atualiza
 * a última atividade e volta a Online quem saiu por inatividade. `{"kind":"seen"}`: aba aberta sem interação — só
 * mantém a conexão. O servidor (last activity) é a fonte da verdade; o envio é limitado no navegador (≤ 1 a cada 20 s).
 */
export async function POST(request: Request) {
  const user = await requireApiSession();
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const payload = (await request.json().catch(() => null)) as { kind?: unknown } | null;
  const result = payload?.kind === "seen" ? await touchSeen(user.id) : await touchActivity(user.id);
  return NextResponse.json({ data: result }, { headers: { "Cache-Control": "no-store" } });
}
