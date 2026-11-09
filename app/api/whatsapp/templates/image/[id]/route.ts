import { readTemplateImage } from "@/lib/whatsapp";

type Context = { params: Promise<{ id: string }> };

/** Imagem do cabeçalho do modelo. Pública: é a mesma imagem enviada aos clientes. */
export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return new Response("Not found", { status: 404 });
  const image = await readTemplateImage(id).catch(() => null);
  if (!image) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(image.buffer), {
    headers: { "Content-Type": image.mimetype, "Cache-Control": "private, max-age=300" },
  });
}
