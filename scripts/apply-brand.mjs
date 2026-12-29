/**
 * Monta o CRM de outra marca (brands/<marca>/brand.json) a partir do mesmo código.
 *
 *   node scripts/apply-brand.mjs zeiss --dir /app            build do site (falha se faltar logo ou sobrar a marca antiga)
 *   node scripts/apply-brand.mjs zeiss --dir <cópia> --draft  só avisa o que falta
 *
 * Roda apenas dentro do build do Docker (ou numa cópia): troca textos, endereços, cores e logos dos arquivos copiados.
 * O repositório nunca é alterado (pasta com .git é recusada), e o build da Óticas Brasil não passa por aqui.
 */
import { cpSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const SOURCES = ["app", "components", "hooks", "lib", "middleware.ts", "instrumentation.ts", "prisma/schema.prisma"];

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "#C4D600" → "196,214,0" (também aparece como rgba(196,214,0,.1), rgba(196, 214, 0) e rgba(196_214_0)). */
const channels = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

/** Troca as cores numa passada só: uma cor nova igual a outra antiga não é trocada de novo. */
export function applyColors(source, colors) {
  const entries = Object.entries(colors);
  if (!entries.length) return source;
  const byHex = new Map(entries.map(([from, to]) => [from.toLowerCase(), to]));
  const byRgb = new Map(entries.map(([from, to]) => [channels(from).join(), channels(to)]));
  const hex = new RegExp(`(?:${entries.map(([from]) => escapeRegExp(from)).join("|")})(?=[0-9a-f]{2}(?![0-9a-f])|(?![0-9a-f]))`, "gi");
  return source
    .replace(hex, (match) => byHex.get(match.toLowerCase()))
    .replace(/(rgba?\()(\d{1,3})([\s,_]+)(\d{1,3})([\s,_]+)(\d{1,3})(?!\d)/g, (match, open, r, first, g, second, b) => {
      const to = byRgb.get([r, g, b].map(Number).join());
      return to ? `${open}${to[0]}${first}${to[1]}${second}${to[2]}` : match;
    });
}

export function applyText(source, brand) {
  return applyColors(brand.text.reduce((result, [from, to]) => result.replaceAll(from, to), source), brand.colors);
}

function listFiles(path) {
  if (!existsSync(path)) return [];
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => listFiles(join(path, name)));
}

export function applyBrand({ dir, name, draft = false, sources = SOURCES }) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`marca inválida: ${name}`);
  if (existsSync(join(dir, ".git"))) throw new Error(`${dir} é o repositório: rode numa cópia ou no build do Docker`);
  const home = join(dir, "brands", name);
  const brand = JSON.parse(readFileSync(join(home, "brand.json"), "utf8"));
  const problems = [];

  for (const { file, from, to } of brand.edits) {
    const path = join(dir, file);
    const source = readFileSync(path, "utf8");
    if (source.split(from).length !== 2) problems.push(`${file}: trecho esperado 1 vez, achado ${source.split(from).length - 1}: ${from.trim()}`);
    else writeFileSync(path, source.replace(from, () => to));
  }

  let changed = 0;
  for (const path of sources.flatMap((item) => listFiles(join(dir, item))).filter((item) => /\.(tsx?|css|json|prisma)$/.test(item))) {
    const file = relative(dir, path);
    const source = readFileSync(path, "utf8");
    const result = applyText(source, brand);
    if (result !== source) { writeFileSync(path, result); changed += 1; }
    if (brand.allowed.includes(file)) continue;
    result.split("\n").forEach((line, index) => {
      const left = brand.forbidden.find((term) => line.includes(term));
      if (left) problems.push(`${file}:${index + 1}: sobrou "${left}"`);
    });
  }

  for (const file of brand.requiredFiles) if (!existsSync(join(home, "files", file))) problems.push(`falta o arquivo brands/${name}/files/${file}`);
  if (existsSync(join(home, "files"))) cpSync(join(home, "files"), dir, { recursive: true });

  if (problems.length && !draft) throw new Error(`marca ${name} incompleta:\n- ${problems.join("\n- ")}`);
  return { changed, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name, ...args] = process.argv.slice(2);
  const at = args.indexOf("--dir");
  if (!name || at < 0 || !args[at + 1]) {
    console.error("uso: apply-brand.mjs <marca> --dir <pasta> [--draft]");
    process.exit(2);
  }
  try {
    const { changed, problems } = applyBrand({ dir: resolve(args[at + 1]), name, draft: args.includes("--draft") });
    console.log(`marca ${name}: ${changed} arquivos ajustados`);
    for (const problem of problems) console.log(`PENDENTE ${problem}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
