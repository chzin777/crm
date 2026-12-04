const AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/ogg": "ogg",
  "audio/opus": "ogg",
  "application/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/aac": "aac",
  "audio/x-aac": "aac",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/webm": "webm",
  "audio/amr": "amr",
  "audio/3gpp": "3gp",
  "audio/flac": "flac",
};

const KNOWN = new Set(Object.values(AUDIO_EXTENSIONS));

/** Extensão do áudio pelo mimeType (ignora parâmetros como `; codecs=opus`). */
export function audioExtension(mime?: string | null) {
  const base = (mime ?? "").split(";")[0].trim().toLowerCase();
  return AUDIO_EXTENSIONS[base] ?? null;
}

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Nome legível para baixar o áudio: mantém o nome original (sem caracteres inválidos) e garante a extensão certa.
 * Sem nome útil, usa `audio-AAAA-MM-DD-HHhMM`. A extensão vem do mime da mensagem, depois do arquivo baixado, depois
 * do próprio nome; sem nenhuma pista, `.ogg` (padrão das notas de voz do WhatsApp).
 */
export function audioDownloadName(name: string | null | undefined, mime?: string | null, blobType?: string | null, date?: Date | string | null) {
  const raw = (name ?? "").trim();
  const dot = raw.lastIndexOf(".");
  const ownExt = dot > 0 ? raw.slice(dot + 1).toLowerCase() : "";
  const stem = (ownExt && KNOWN.has(ownExt) ? raw.slice(0, dot) : raw)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  const extension = audioExtension(mime) ?? audioExtension(blobType) ?? (KNOWN.has(ownExt) ? ownExt : "ogg");
  let base = stem;
  if (!base || /^(audio|áudio|voice|ptt)$/i.test(base)) {
    const when = date ? new Date(date) : new Date();
    const valid = Number.isFinite(when.getTime()) ? when : new Date();
    base = `audio-${valid.getFullYear()}-${pad(valid.getMonth() + 1)}-${pad(valid.getDate())}-${pad(valid.getHours())}h${pad(valid.getMinutes())}`;
  }
  return `${base}.${extension}`;
}
