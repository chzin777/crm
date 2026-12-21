import { safeDelivery } from "@/lib/chat/media-rules";
import { verifyMediaToken } from "@/lib/instagram/media-link";
import { readFile } from "@/lib/minio";

/** Arquivo que a Meta busca ao enviar anexo no direct. Público no middleware; só abre com link assinado e no prazo. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const file = verifyMediaToken((await params).token);
  if (!file) return new Response("Not found", { status: 404 });
  try {
    const bytes = await readFile(file.key);
    const { contentType, disposition } = safeDelivery(file.mime);
    return new Response(new Uint8Array(bytes), {
      headers: { "Content-Type": contentType, "Content-Disposition": disposition, "Content-Length": String(bytes.length), "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox", "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("[instagram/media]", error instanceof Error ? error.message : error);
    return new Response("Not found", { status: 404 });
  }
}
