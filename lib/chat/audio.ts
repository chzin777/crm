import "server-only";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** O Instagram não aceita ogg: áudio do atendente vai em m4a (aac). */
export const convertToM4a = (input: Buffer) => convert(input, "output.m4a", ["-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", "-f", "ipod"]);

/** A Meta não aceita o webm do Chrome: converte para ogg/opus mono antes de enviar. */
export const convertToOggOpus = (input: Buffer) =>
  // Sem make_zero o ogg começa com timestamp negativo, herdado do pre-skip do opus.
  convert(input, "output.ogg", ["-c:a", "libopus", "-b:a", "32k", "-application", "voip", "-avoid_negative_ts", "make_zero", "-f", "ogg"]);

async function convert(input: Buffer, output: string, codec: string[]) {
  const folder = await mkdtemp(join(tmpdir(), "chat-audio-"));
  const source = join(folder, "input");
  const target = join(folder, output);
  try {
    await writeFile(source, input);
    await run("ffmpeg", ["-y", "-i", source, "-vn", "-map_metadata", "-1", "-ac", "1", "-ar", "48000", ...codec, target], { timeout: 30_000 });
    return await readFile(target);
  } catch (error) {
    console.error("[chat] falha ao converter áudio:", error);
    throw new Error("Não foi possível converter o áudio para envio.");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
