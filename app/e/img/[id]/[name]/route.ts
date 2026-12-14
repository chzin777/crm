import { readFileStream } from "@/lib/minio";

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" };

/** Imagens dos e-mails marketing (públicas, sem login): só a pasta email-images do armazenamento. */
export async function GET(_request: Request, context: { params: Promise<{ id: string; name: string }> }) {
  const { id, name } = await context.params;
  const extension = /^imagem\.(png|jpg|gif|webp)$/.exec(name)?.[1];
  if (!/^[0-9a-f-]{36}$/.test(id) || !extension) return new Response("Não encontrado", { status: 404 });
  try {
    const { stream, contentLength } = await readFileStream(`email-images/${id}/${name}`);
    return new Response(stream, {
      headers: {
        "Content-Type": TYPES[extension],
        "Cache-Control": "public, max-age=31536000, immutable",
        ...(contentLength ? { "Content-Length": String(contentLength) } : {}),
      },
    });
  } catch {
    return new Response("Não encontrado", { status: 404 });
  }
}
