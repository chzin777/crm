"use client";

import { useMemo, useRef, useState } from "react";
import { AlertCircle, BellOff, CheckCircle2, Copy, FileSpreadsheet, Loader2, Search, Trash2, UserPlus, Users, UserX, X } from "lucide-react";

/** Contato devolvido pela importação, para a prévia. */
export type SpreadsheetContact = { id: string; name: string; phone: string | null; email?: string | null; optOut: boolean; created: boolean };

export type SpreadsheetImportResult = {
  fileName: string;
  rows: number;
  contactIds: string[];
  linked: number;
  matchedByDocument: number;
  matchedByPhone: number;
  matchedByEmail?: number;
  /** Contatos já existentes que ganharam o e-mail da planilha (estavam sem nenhum). */
  emailsAdded?: number;
  /** Contatos da planilha com e-mail válido no CRM. */
  withEmail?: number;
  /** Contatos que não existiam na base e foram cadastrados pela importação. */
  created?: number;
  notFound: number;
  withoutKey: number;
  /** Linhas repetidas dentro da própria planilha (mesmo contato). */
  duplicateRows?: number;
  contacts?: SpreadsheetContact[];
};

/** Efeito da planilha na lista do segmento (calculado pela página, que guarda a lista). */
export type SpreadsheetMergeSummary = { added: number; alreadyIn: number; total: number };

/** Uma planilha já importada neste formulário. */
export type SpreadsheetImportEntry = Omit<SpreadsheetImportResult, "contacts"> & SpreadsheetMergeSummary;

/** Contato da prévia consolidada, com as planilhas em que apareceu. */
export type ImportedContactPreview = SpreadsheetContact & { files: string[] };

/** Nome do segmento a partir do arquivo: "VIPS E SUPERVIPS GO.xlsx" → "VIPS E SUPERVIPS GO". */
export const segmentNameFromFile = (fileName: string) => fileName.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();

/** Soma os contatos de uma planilha à prévia consolidada, sem repetir contato. */
export function mergeImportedPreview(current: Record<string, ImportedContactPreview>, result: SpreadsheetImportResult) {
  const next = { ...current };
  for (const contact of result.contacts ?? []) {
    const previous = next[contact.id];
    next[contact.id] = previous
      ? { ...previous, files: previous.files.includes(result.fileName) ? previous.files : [...previous.files, result.fileName] }
      : { ...contact, files: [result.fileName] };
  }
  return next;
}

const formatPhone = (phone: string | null) => {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone || "Sem celular";
};

const format = (value: number) => value.toLocaleString("pt-BR");
const PREVIEW_LIMIT = 50;

/**
 * Importa contatos por planilha (.xlsx/.csv), uma ou várias de uma vez: cruza CPF/CNPJ, telefone e e-mail com a base do CRM.
 * Quem não está na base é cadastrado na hora. A lista do segmento soma todas as planilhas sem repetir contato.
 */
export function SegmentSpreadsheetImport({
  imports,
  onImported,
  onClear,
}: {
  imports: SpreadsheetImportEntry[];
  onImported: (result: SpreadsheetImportResult) => SpreadsheetMergeSummary;
  onClear?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ index: number; total: number; fileName: string } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);

  const uploadAll = async (files: File[]) => {
    if (files.length === 0) return;
    setErrors([]);
    const failures: string[] = [];
    // Uma por vez: cada planilha é somada à lista já consolidada, então a deduplicação vale entre todas.
    for (const [index, file] of files.entries()) {
      setProgress({ index: index + 1, total: files.length, fileName: file.name });
      try {
        if (!/\.(xlsx|csv|txt)$/i.test(file.name)) throw new Error("formato não suportado (use .xlsx ou .csv)");
        const body = new FormData();
        body.append("file", file);
        const response = await fetch("/api/segments/import", { method: "POST", body });
        const data = (await response.json().catch(() => null)) as (SpreadsheetImportResult & { error?: string }) | null;
        if (!response.ok || !data) throw new Error(data?.error ?? "não foi possível importar");
        onImported(data);
      } catch (err) {
        failures.push(`${file.name}: ${err instanceof Error ? err.message : "não foi possível importar"}`);
      }
    }
    setErrors(failures);
    setProgress(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const loading = progress !== null;
  const total = imports.length > 0 ? imports[imports.length - 1].total : 0;

  return (
    <div className="min-w-0 space-y-2">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
        className="hidden"
        onChange={(event) => void uploadAll(Array.from(event.target.files ?? []))}
      />
      <button
        type="button"
        disabled={loading}
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); if (!loading) void uploadAll(Array.from(event.dataTransfer.files ?? [])); }}
        className={`flex w-full min-w-0 items-center gap-3 rounded-xl border border-dashed px-3 py-3 text-left transition-colors disabled:cursor-wait disabled:opacity-70 cursor-pointer ${dragging ? "border-[#002187] bg-[#002187]/5 dark:border-[#C4D600] dark:bg-[#C4D600]/10" : "border-slate-300 bg-white hover:border-[#002187] hover:bg-[#002187]/5 dark:border-slate-600 dark:bg-[#07194f] dark:hover:border-[#C4D600] dark:hover:bg-[#C4D600]/10"}`}
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#C4D600]/25 text-[#051647] dark:text-[#C4D600]">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
        </span>
        <span className="min-w-0">
          <span className="block break-words text-xs font-semibold text-slate-800 dark:text-slate-100">
            {progress
              ? `Cruzando planilha ${progress.index} de ${progress.total} com a base...`
              : imports.length > 0 ? "Adicionar mais planilhas" : "Selecionar ou arrastar planilhas (.xlsx ou .csv)"}
          </span>
          <span className="block break-words text-[10px] text-slate-500 dark:text-slate-400">
            {progress ? progress.fileName : "Pode escolher várias de uma vez. Precisa de uma coluna de celular (com DDD), CPF/CNPJ ou e-mail; quem não existe no CRM é cadastrado."}
          </span>
        </span>
      </button>
      {errors.length > 0 && (
        <div role="alert" className="space-y-1 rounded-lg bg-[#F7915E]/10 px-3 py-2 text-[11px] font-medium text-[#9a3d12] dark:text-[#F7915E]">
          {errors.map((error) => <p key={error} className="flex items-start gap-1.5 break-words"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0">{error}</span></p>)}
        </div>
      )}
      {imports.length > 0 && (
        <div role="status" className="min-w-0 space-y-2 rounded-xl bg-white p-3 text-[11px] text-slate-600 dark:bg-[#07194f] dark:text-slate-300">
          {imports.map((item, index) => (
            <div key={`${item.fileName}-${index}`} className="min-w-0 space-y-1 border-b border-slate-100 pb-2 last:border-0 last:pb-0 dark:border-slate-800">
              <p className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" />
                <span className="min-w-0 break-words">{item.fileName}</span>
              </p>
              <p className="flex items-start gap-1.5">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-300" />
                <span className="min-w-0"><b className="text-slate-900 dark:text-white">{format(item.added)}</b> contatos somados ao segmento</span>
              </p>
              {(item.alreadyIn > 0 || (item.duplicateRows ?? 0) > 0) && (
                <p className="flex items-start gap-1.5">
                  <Copy className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span className="min-w-0">
                    {item.alreadyIn > 0 && <><b className="text-slate-900 dark:text-white">{format(item.alreadyIn)}</b> já vieram de outra planilha ou seleção</>}
                    {item.alreadyIn > 0 && (item.duplicateRows ?? 0) > 0 && " · "}
                    {(item.duplicateRows ?? 0) > 0 && <><b className="text-slate-900 dark:text-white">{format(item.duplicateRows ?? 0)}</b> linhas repetidas no arquivo</>}
                    {" "}(duplicados ignorados)
                  </span>
                </p>
              )}
              {(item.created ?? 0) > 0 && (
                <p className="flex items-start gap-1.5">
                  <UserPlus className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#002187] dark:text-[#C4D600]" />
                  <span className="min-w-0"><b className="text-slate-900 dark:text-white">{format(item.created ?? 0)}</b> cadastrados agora no CRM</span>
                </p>
              )}
              {(item.notFound > 0 || item.withoutKey > 0) && (
                <p className="flex items-start gap-1.5">
                  <UserX className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F7915E]" />
                  <span className="min-w-0">
                    {item.withoutKey > 0 && <><b className="text-slate-900 dark:text-white">{format(item.withoutKey)}</b> linhas sem celular, CPF nem e-mail válido</>}
                    {item.withoutKey > 0 && item.notFound > 0 && " · "}
                    {item.notFound > 0 && <><b className="text-slate-900 dark:text-white">{format(item.notFound)}</b> não puderam ser cadastradas</>}
                    {" "}(ignoradas)
                  </span>
                </p>
              )}
              <p className="break-words text-[10px] text-slate-400">
                {format(item.rows)} linhas lidas · {format(item.matchedByDocument)} por CPF/CNPJ · {format(item.matchedByPhone)} por telefone{item.matchedByEmail ? ` · ${format(item.matchedByEmail)} por e-mail` : ""}
                {item.withEmail !== undefined ? ` · ${format(item.withEmail)} com e-mail` : ""}{item.emailsAdded ? ` (${format(item.emailsAdded)} e-mails novos gravados)` : ""}
              </p>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#C4D600]/20 px-2 py-1.5 text-xs text-[#051647] dark:text-[#C4D600]">
            <span className="flex min-w-0 items-center gap-1.5">
              <Users className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 break-words">{imports.length} {imports.length === 1 ? "planilha" : "planilhas"} · <b>{format(total)}</b> contatos únicos</span>
            </span>
            {onClear && (
              <button type="button" onClick={onClear} disabled={loading} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[10px] font-semibold hover:bg-[#C4D600]/30 disabled:opacity-60 cursor-pointer">
                <Trash2 className="h-3 w-3" />Remover planilhas
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Prévia consolidada dos contatos que vieram das planilhas (busca, opt-out e remoção individual). */
export function SpreadsheetContactsPreview({
  contacts,
  onRemove,
}: {
  contacts: ImportedContactPreview[];
  onRemove?: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLocaleLowerCase("pt-BR");
  const digits = query.replace(/\D/g, "");
  const filtered = useMemo(
    () => (normalized
      ? contacts.filter((contact) => contact.name.toLocaleLowerCase("pt-BR").includes(normalized) || (contact.email ?? "").toLowerCase().includes(normalized) || (digits.length > 0 && (contact.phone ?? "").includes(digits)))
      : contacts),
    [contacts, normalized, digits],
  );
  if (contacts.length === 0) return null;
  const optOut = contacts.filter((contact) => contact.optOut).length;
  const created = contacts.filter((contact) => contact.created).length;
  const visible = filtered.slice(0, PREVIEW_LIMIT);

  return (
    <section aria-label="Prévia dos contatos importados" className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-[#07194f]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Prévia dos contatos ({format(contacts.length)})</p>
        <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
          {created > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-[#002187]/10 px-2 py-0.5 text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]"><UserPlus className="h-3 w-3" />{format(created)} novos no CRM</span>}
          {optOut > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-[#F7915E]/15 px-2 py-0.5 text-[#9a3d12] dark:text-[#F7915E]" title="Pediram para não receber campanhas; ficam fora dos disparos de marketing."><BellOff className="h-3 w-3" />{format(optOut)} opt-out</span>}
        </div>
      </div>
      {optOut > 0 && <p className="break-words text-[10px] text-slate-500 dark:text-slate-400">Contatos com opt-out ficam no segmento, mas não recebem campanhas de marketing.</p>}
      <label className="relative block">
        <span className="sr-only">Buscar na prévia</span>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar por nome, celular ou e-mail..."
          className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
        />
      </label>
      <ul className="custom-scrollbar max-h-56 divide-y divide-slate-100 overflow-y-auto overflow-x-hidden dark:divide-slate-800">
        {visible.map((contact) => (
          <li key={contact.id} className="flex min-w-0 items-center gap-2 py-1.5">
            <div className="min-w-0 flex-1">
              <p className="break-words text-xs font-medium text-slate-800 dark:text-slate-100">{contact.name}</p>
              <p className="break-words text-[10px] text-slate-500 dark:text-slate-400">
                {contact.phone || !contact.email ? formatPhone(contact.phone) : contact.email}
                {contact.phone && contact.email ? ` · ${contact.email}` : ""}
                {contact.files.length > 1 ? ` · em ${contact.files.length} planilhas` : ""}
              </p>
            </div>
            {contact.created && <span title="Cadastrado agora pela planilha" className="hidden shrink-0 rounded-full bg-[#002187]/10 px-1.5 py-0.5 text-[9px] font-semibold text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600] sm:inline">Novo</span>}
            {contact.optOut && <span title="Opt-out: não recebe campanhas de marketing" className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#F7915E]/15 text-[#9a3d12] dark:text-[#F7915E]"><BellOff className="h-3 w-3" /></span>}
            {onRemove && (
              <button type="button" onClick={() => onRemove(contact.id)} aria-label={`Remover ${contact.name} do segmento`} title="Remover do segmento" className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        ))}
        {visible.length === 0 && <li className="py-3 text-center text-[11px] text-slate-400">Nenhum contato encontrado.</li>}
      </ul>
      {filtered.length > PREVIEW_LIMIT && <p className="text-[10px] text-slate-400">Mostrando {PREVIEW_LIMIT} de {format(filtered.length)}. Use a busca para encontrar outros.</p>}
    </section>
  );
}
