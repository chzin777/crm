/** @ do Instagram digitado de qualquer jeito ("@Fulano", "instagram.com/fulano/", " fulano ") no formato gravado. */
export function normalizeInstagramHandle(input: string | null | undefined): string | null {
  const text = (input ?? "").trim();
  if (!text) return "";
  const fromUrl = /instagram\.com\/([^/?#\s]+)/i.exec(text)?.[1];
  const handle = (fromUrl ?? text).replace(/^@+/, "").toLowerCase();
  // Regras do Instagram: letras, números, ponto e sublinhado, até 30 caracteres.
  return /^[a-z0-9._]{1,30}$/.test(handle) ? handle : null;
}

export const INSTAGRAM_HANDLE_ERROR = "Instagram inválido: use o @ da pessoa (ex.: @maria.silva).";
