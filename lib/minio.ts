/**
 * Armazenamento de arquivos do CRM (anexos do chat, campanhas, modelos, fotos).
 *
 * O CRM da Avodah roda num único servidor, então os arquivos ficam em disco, numa pasta
 * montada como volume (STORAGE_DIR, padrão /app/storage → ./data/files no host).
 * A interface é a mesma do antigo cliente S3/MinIO, para o restante do código não mudar.
 */
import "server-only";
import { createReadStream } from "node:fs";
import { mkdir, readFile as fsReadFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";

const ROOT = path.resolve(process.env.STORAGE_DIR || path.join(process.cwd(), "storage"));

/** URL interna (com sessão) que serve um arquivo guardado. */
export const fileUrl = (key: string) => `/api/files/${key.split("/").map(encodeURIComponent).join("/")}`;

/** Chave a partir de uma URL do próprio CRM (/api/files/...), ou null se for externa. */
export function keyFromFileUrl(url: string): string | null {
  const match = /^(?:https?:\/\/[^/]+)?\/api\/files\/(.+)$/.exec(url);
  return match ? match[1].split("/").map(decodeURIComponent).join("/") : null;
}

function resolveKey(key: string) {
  const full = path.resolve(ROOT, key);
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) throw new Error("Caminho de arquivo inválido.");
  return full;
}

const cleanName = (name: string) => name.replace(/[\\/]/g, "_").replace(/^\.+/, "_").slice(0, 180) || "arquivo";

export async function ensureBucket(): Promise<void> {
  await mkdir(ROOT, { recursive: true });
}

export async function uploadFile(
  buffer: Buffer,
  fileName: string,
  _contentType: string,
  prefix = "campaigns"
): Promise<{ key: string; url: string }> {
  const key = `${prefix}/${randomUUID()}/${cleanName(fileName)}`;
  const full = resolveKey(key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buffer);
  return { key, url: fileUrl(key) };
}

export async function getPresignedUrl(key: string): Promise<string> {
  return fileUrl(key);
}

export function getPublicUrl(key: string): string {
  return fileUrl(key);
}

export async function readFile(key: string): Promise<Buffer> {
  return fsReadFile(resolveKey(key));
}

export async function readFileStream(key: string, range?: string) {
  const full = resolveKey(key);
  const { size } = await stat(full);
  const match = range ? /^bytes=(\d+)-(\d*)$/.exec(range) : null;
  const start = match ? Number(match[1]) : 0;
  const end = match && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  const stream = Readable.toWeb(createReadStream(full, { start, end })) as ReadableStream<Uint8Array>;
  return { stream, contentLength: end - start + 1 };
}

export async function deleteFile(key: string): Promise<void> {
  await rm(resolveKey(key), { force: true });
}
