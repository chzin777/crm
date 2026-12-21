import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * O Instagram só aceita anexo por endereço público: link assinado, com validade curta e preso a um único arquivo
 * do atendimento. Sem a assinatura do servidor nenhum arquivo é entregue.
 */
const TTL_MS = 60 * 60 * 1000;
const PUBLIC_URL = "https://crm.oticasbrasil.com.br";

const sign = (payload: string) => {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET não configurado no servidor.");
  return createHmac("sha256", `instagram-media:${secret}`).update(payload).digest();
};

export function signMediaLink(file: { key: string; mime: string }, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ k: file.key, m: file.mime.split(";")[0], e: now + TTL_MS })).toString("base64url");
  return `${PUBLIC_URL}/api/instagram/media/${payload}.${sign(payload).toString("base64url")}`;
}

export function verifyMediaToken(token: string, now = Date.now()): { key: string; mime: string } | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload);
  const received = Buffer.from(signature, "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  const { k, m, e } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { k: string; m: string; e: number };
  return e > now && k.startsWith("chat/") ? { key: k, mime: m } : null;
}
