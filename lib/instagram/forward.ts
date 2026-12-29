/**
 * O app da Meta tem um único endereço de avisos do Instagram, o da Óticas Brasil. Avisos dos perfis de outro CRM
 * (INSTAGRAM_FORWARD="idDoPerfil=https://.../api/instagram/webhook", separados por vírgula) seguem para ele com o corpo
 * e a assinatura originais; cada CRM grava só os do próprio perfil.
 */
export function forwardTargets(raw: string, config = process.env.INSTAGRAM_FORWARD) {
  if (!config) return [];
  const routes = new Map(config.split(",").map((item) => {
    const cut = item.indexOf("=");
    return [item.slice(0, cut).trim(), item.slice(cut + 1).trim()] as const;
  }).filter(([id, url]) => id && url.startsWith("https://")));
  const entries = (JSON.parse(raw) as { entry?: { id?: string }[] } | null)?.entry ?? [];
  return [...new Set(entries.flatMap((entry) => routes.get(String(entry.id)) ?? []))];
}

/** Falha aqui só atrasa: o outro CRM consulta a Meta a cada 5 minutos e completa o que faltou. */
export async function forwardWebhook(raw: string, signature: string | null, targets: string[]) {
  await Promise.all(targets.map(async (url) => {
    try {
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-hub-signature-256": signature ?? "" }, body: raw, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      console.error(`[instagram/webhook] repasse para ${new URL(url).host}:`, error instanceof Error ? error.message : error);
    }
  }));
}
