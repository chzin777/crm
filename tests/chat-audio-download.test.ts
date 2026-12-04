import { describe, expect, it } from "vitest";
import { audioDownloadName, audioExtension } from "@/lib/chat/audio-download";

describe("download de áudio do chat", () => {
  it("extensão pelo mime, ignorando codecs", () => {
    expect(audioExtension("audio/ogg; codecs=opus")).toBe("ogg");
    expect(audioExtension("audio/mpeg")).toBe("mp3");
    expect(audioExtension("audio/webm;codecs=opus")).toBe("webm");
    expect(audioExtension("audio/x-wav")).toBe("wav");
    expect(audioExtension("text/plain")).toBeNull();
  });

  it("mantém o nome e troca a extensão pela do mime", () => {
    expect(audioDownloadName("recado cliente.mp3", "audio/mpeg")).toBe("recado cliente.mp3");
    expect(audioDownloadName("gravacao.webm", "audio/ogg")).toBe("gravacao.ogg");
    expect(audioDownloadName("nota", "audio/mp4")).toBe("nota.m4a");
  });

  it("nome genérico ou vazio vira audio-data", () => {
    const date = new Date(2026, 11, 4, 9, 5);
    expect(audioDownloadName("audio", "audio/ogg", null, date)).toBe("audio-2026-12-04-09h05.ogg");
    expect(audioDownloadName("", null, "audio/webm", date)).toBe("audio-2026-12-04-09h05.webm");
    expect(audioDownloadName(null, null, null, date)).toBe("audio-2026-12-04-09h05.ogg");
  });

  it("remove caracteres inválidos do nome", () => {
    expect(audioDownloadName('a/b:c*?"<>|.ogg', "audio/ogg")).toBe("abc.ogg");
  });
});
