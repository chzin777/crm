import { NextResponse } from "next/server";
import { requireModule } from "@/lib/api-auth";
import { ensureBucket, uploadFile } from "@/lib/minio";
import { publicBaseUrl } from "@/lib/tracked-links";

const MAX_SIZE = 5 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
let bucketReady = false;

/** Imagem do editor de e-mail: guarda no MinIO e devolve o endereço público /e/img/... (o cliente abre sem login). */
export async function POST(request: Request) {
  const guard = await requireModule("campanhas");
  if (guard.response) return guard.response;
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Envie uma imagem." }, { status: 400 });
  if (!TYPES.includes(file.type)) return NextResponse.json({ error: "Use JPG, PNG, GIF ou WEBP." }, { status: 400 });
  if (file.size > MAX_SIZE) return NextResponse.json({ error: "Imagem acima de 5 MB. Reduza antes de enviar (e-mails leves chegam melhor)." }, { status: 400 });
  try {
    if (!bucketReady) {
      await ensureBucket();
      bucketReady = true;
    }
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    const { key } = await uploadFile(Buffer.from(await file.arrayBuffer()), `imagem.${extension}`, file.type, "email-images");
    const [, id, name] = key.split("/");
    return NextResponse.json({ url: `${publicBaseUrl()}/e/img/${id}/${name}` });
  } catch (error) {
    console.error("[email-marketing] imagem:", error);
    return NextResponse.json({ error: "Não foi possível guardar a imagem." }, { status: 500 });
  }
}
