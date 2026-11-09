import { requireApiSession } from "@/lib/api-auth";
import { readFileStream } from "@/lib/minio";
import { safeDelivery, safeFileName } from "@/lib/chat/media-rules";

type Context = { params: Promise<{ key: string[] }> };

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  pdf: "application/pdf",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
};

/** Arquivos enviados ao CRM (anexos de campanha e afins). Exige sessão. */
export async function GET(_request: Request, context: Context) {
  if (!(await requireApiSession())) return Response.json({ error: "Não autorizado" }, { status: 401 });
  const { key } = await context.params;
  const joined = key.map(decodeURIComponent).join("/");
  const name = key.at(-1) ?? "arquivo";
  const mime = MIME_BY_EXTENSION[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
  const { contentType, disposition } = safeDelivery(mime);
  try {
    const { stream, contentLength } = await readFileStream(joined);
    return new Response(stream, {
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(contentLength),
        "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(safeFileName(decodeURIComponent(name)))}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return Response.json({ error: "Arquivo não encontrado." }, { status: 404 });
  }
}
