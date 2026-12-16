"use client";

import { useRef, useState } from "react";
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Code2, Columns2, Copy, GripVertical, Heading1, Image as ImageIcon, Loader2, Minus, MousePointerClick,
  Palette, PanelBottom, Plus, Share2, Sparkles, Trash2, Type, Upload, X, type LucideIcon,
} from "lucide-react";
import { EmailSurface } from "@/components/email-marketing/EmailSurface";
import { BLOCK_LABELS, EMAIL_MOBILE_CSS, EMAIL_VARIABLES, FONT_OPTIONS, SAMPLE_RECIPIENT, createBlock, emailBaseCss, personalize, renderBlock, unsubscribeFooter, type Align, type ColumnItem, type EmailBlock, type EmailBlockType, type EmailDesign, type EmailTheme } from "@/lib/email-marketing/blocks";

const PALETTE: { type: EmailBlockType; icon: LucideIcon }[] = [
  { type: "logo", icon: Sparkles },
  { type: "heading", icon: Heading1 },
  { type: "text", icon: Type },
  { type: "image", icon: ImageIcon },
  { type: "button", icon: MousePointerClick },
  { type: "columns", icon: Columns2 },
  { type: "divider", icon: Minus },
  { type: "spacer", icon: PanelBottom },
  { type: "social", icon: Share2 },
  { type: "footer", icon: PanelBottom },
  { type: "html", icon: Code2 },
];

const DRAG_NEW = "application/x-email-block-new";
const DRAG_MOVE = "application/x-email-block-move";

type Props = { design: EmailDesign; onChange: (design: EmailDesign) => void; readOnly?: boolean };

/** Editor arrastar e soltar: paleta de blocos, cartão de 600 px com a prévia real e painel de propriedades. */
export function EmailBuilder({ design, onChange, readOnly = false }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const selected = design.blocks.find((block) => block.id === selectedId) ?? null;

  const setBlocks = (blocks: EmailBlock[]) => onChange({ ...design, blocks });
  const updateBlock = (id: string, patch: Partial<EmailBlock>) => setBlocks(design.blocks.map((block) => (block.id === id ? ({ ...block, ...patch } as EmailBlock) : block)));
  const insertAt = (type: EmailBlockType, index: number) => {
    const block = createBlock(type);
    const blocks = [...design.blocks];
    blocks.splice(Math.max(0, Math.min(index, blocks.length)), 0, block);
    setBlocks(blocks);
    setSelectedId(block.id);
  };
  const addBlock = (type: EmailBlockType) => {
    const index = selected ? design.blocks.findIndex((block) => block.id === selected.id) + 1 : design.blocks.length;
    insertAt(type, index);
  };
  const move = (from: number, to: number) => {
    if (from === to || from + 1 === to) return;
    const blocks = [...design.blocks];
    const [item] = blocks.splice(from, 1);
    blocks.splice(to > from ? to - 1 : to, 0, item);
    setBlocks(blocks);
  };
  const duplicate = (index: number) => {
    const copy = { ...structuredClone(design.blocks[index]), id: Math.random().toString(36).slice(2, 10) } as EmailBlock;
    const blocks = [...design.blocks];
    blocks.splice(index + 1, 0, copy);
    setBlocks(blocks);
    setSelectedId(copy.id);
  };
  const remove = (index: number) => {
    const blocks = design.blocks.filter((_, position) => position !== index);
    setBlocks(blocks);
    setSelectedId(null);
  };

  const onDragOverBlock = (event: React.DragEvent, index: number) => {
    if (readOnly) return;
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setDropIndex(event.clientY < rect.top + rect.height / 2 ? index : index + 1);
  };
  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    const index = dropIndex ?? design.blocks.length;
    setDropIndex(null);
    const type = event.dataTransfer.getData(DRAG_NEW) as EmailBlockType;
    if (type && type in BLOCK_LABELS) return insertAt(type, index);
    const from = Number(event.dataTransfer.getData(DRAG_MOVE));
    if (Number.isInteger(from) && event.dataTransfer.getData(DRAG_MOVE) !== "") move(from, index);
  };

  // Celular de 375 px menos a margem de 8 px de cada lado que o e-mail tem; o cartão perde os cantos, como no envio.
  const mobile = device === "mobile";
  const width = mobile ? 359 : 600;
  const css = `${emailBaseCss(design.theme)}${mobile ? EMAIL_MOBILE_CSS : ""}`;
  const table = (rows: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`;

  return (
    <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[200px_minmax(0,1fr)_300px]">
      {/* Paleta */}
      <aside className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#07194f] lg:overflow-y-auto">
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">Blocos</p>
        <p className="mb-3 text-[11px] text-slate-400">Arraste para o e-mail ou clique para adicionar.</p>
        <div className="grid grid-cols-3 gap-2 lg:grid-cols-2">
          {PALETTE.map(({ type, icon: Icon }) => (
            <button
              key={type}
              type="button"
              disabled={readOnly}
              draggable={!readOnly}
              onDragStart={(event) => { event.dataTransfer.setData(DRAG_NEW, type); event.dataTransfer.effectAllowed = "copy"; }}
              onDragEnd={() => setDropIndex(null)}
              onClick={() => addBlock(type)}
              className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1 py-2.5 text-center text-[11px] font-medium text-slate-700 hover:border-[#002187] hover:bg-white active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Icon className="h-4 w-4 text-[#002187] dark:text-[#C4D600]" />
              <span className="leading-tight">{BLOCK_LABELS[type]}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setSelectedId(null)} className={`mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-semibold ${selected ? "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300" : "border-[#002187] bg-[#002187]/5 text-[#002187] dark:border-[#C4D600] dark:text-[#C4D600]"}`}>
          <Palette className="h-3.5 w-3.5" />Cores e fonte do e-mail
        </button>
      </aside>

      {/* Tela */}
      <section className="flex min-h-[480px] min-w-0 flex-col rounded-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-[#07194f]">
          <span className="text-xs text-slate-500">{design.blocks.length} bloco(s)</span>
          <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            {(["desktop", "mobile"] as const).map((value) => (
              <button key={value} type="button" onClick={() => setDevice(value)} className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold ${device === value ? "bg-white text-[#051647] shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500"}`}>
                {value === "desktop" ? "Computador" : "Celular"}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-auto p-4" style={{ background: design.theme.background }} onClick={() => setSelectedId(null)}>
          <div
            className="mx-auto overflow-hidden transition-[width]"
            style={{ width, background: design.theme.contentBackground, borderRadius: mobile ? 0 : design.theme.radius }}
            onDragOver={(event) => { if (!readOnly) { event.preventDefault(); if (design.blocks.length === 0) setDropIndex(0); } }}
            onDrop={onDrop}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropIndex(null); }}
          >
            {design.blocks.length === 0 && (
              <div className={`m-4 rounded-xl border-2 border-dashed p-10 text-center text-sm ${dropIndex === 0 ? "border-[#002187] text-[#002187]" : "border-slate-300 text-slate-400"}`}>
                Arraste blocos para cá
              </div>
            )}
            {design.blocks.map((block, index) => (
              <div key={block.id}>
                {dropIndex === index && <DropLine />}
                <div
                  draggable={!readOnly}
                  onDragStart={(event) => { event.dataTransfer.setData(DRAG_MOVE, String(index)); event.dataTransfer.effectAllowed = "move"; }}
                  onDragEnd={() => setDropIndex(null)}
                  onDragOver={(event) => onDragOverBlock(event, index)}
                  onClick={(event) => { event.stopPropagation(); setSelectedId(block.id); }}
                  className={`group relative cursor-pointer -outline-offset-2 ${selectedId === block.id ? "outline-2 outline-[#002187]" : "hover:outline-2 hover:outline-[#002187]/40"}`}
                >
                  <EmailSurface css={css} html={table(personalize(renderBlock(block, design.theme), SAMPLE_RECIPIENT, true) || `<tr><td style="padding:12px;text-align:center;color:#94a3b8;font-family:Arial,sans-serif;font-size:12px">${BLOCK_LABELS[block.type]} vazio (não aparece no e-mail)</td></tr>`)} />
                  {!readOnly && (
                    <div className={`absolute right-1 top-1 z-10 items-center gap-0.5 rounded-lg bg-[#051647] p-0.5 text-white shadow-lg ${selectedId === block.id ? "flex" : "hidden group-hover:flex"}`} onClick={(event) => event.stopPropagation()}>
                      <span className="cursor-grab px-1" title="Arraste para mover"><GripVertical className="h-3.5 w-3.5" /></span>
                      <ToolButton label="Subir" icon={ArrowUp} disabled={index === 0} onClick={() => move(index, index - 1)} />
                      <ToolButton label="Descer" icon={ArrowDown} disabled={index === design.blocks.length - 1} onClick={() => move(index, index + 2)} />
                      <ToolButton label="Duplicar" icon={Copy} onClick={() => duplicate(index)} />
                      <ToolButton label="Excluir" icon={Trash2} onClick={() => remove(index)} />
                    </div>
                  )}
                  <span className={`pointer-events-none absolute left-1 top-1 rounded bg-[#051647] px-1.5 py-0.5 text-[10px] font-semibold text-white ${selectedId === block.id ? "block" : "hidden group-hover:block"}`}>{BLOCK_LABELS[block.type]}</span>
                </div>
                {dropIndex === index + 1 && index === design.blocks.length - 1 && <DropLine />}
              </div>
            ))}
          </div>
          {/* Rodapé que entra sozinho em todo e-mail (LGPD), como o cliente vê. */}
          <div className="mx-auto" style={{ width }}>
            <EmailSurface css={css} html={unsubscribeFooter(design.theme.fontFamily)} />
          </div>
        </div>
      </section>

      {/* Propriedades */}
      <aside className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#07194f] lg:overflow-y-auto">
        {selected ? (
          <BlockProperties key={selected.id} block={selected} onChange={(patch) => updateBlock(selected.id, patch)} onClose={() => setSelectedId(null)} readOnly={readOnly} />
        ) : (
          <ThemeProperties theme={design.theme} onChange={(theme) => onChange({ ...design, theme })} readOnly={readOnly} />
        )}
      </aside>
    </div>
  );
}

function DropLine() {
  return <div className="relative z-20 h-1 bg-[#C4D600] shadow-[0_0_0_2px_#051647]"><Plus className="absolute -top-2 left-1/2 h-5 w-5 -translate-x-1/2 rounded-full bg-[#051647] p-0.5 text-[#C4D600]" /></div>;
}

function ToolButton({ label, icon: Icon, onClick, disabled = false }: { label: string; icon: LucideIcon; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="grid h-6 w-6 cursor-pointer place-items-center rounded hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40">
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

// ---------------------------------------------------------------- campos

const inputClass = "mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-white";

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{label}</span>
      {children}
      {hint && <span className="mt-0.5 block break-words text-[10px] text-slate-400">{hint}</span>}
    </label>
  );
}

function TextInput({ label, value, onChange, placeholder, hint, disabled }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; hint?: string; disabled?: boolean }) {
  return <Field label={label} hint={hint}><input value={value} disabled={disabled} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} className={inputClass} /></Field>;
}

function TextArea({ label, value, onChange, rows = 5, hint, disabled, mono = false }: { label: string; value: string; onChange: (value: string) => void; rows?: number; hint?: string; disabled?: boolean; mono?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (token: string) => {
    const element = ref.current;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    onChange(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => { element?.focus(); element?.setSelectionRange(start + token.length, start + token.length); });
  };
  return (
    <Field label={label} hint={hint}>
      <textarea ref={ref} rows={rows} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className={`${inputClass} h-auto py-2 ${mono ? "font-mono text-xs" : ""}`} />
      {!mono && !disabled && (
        <span className="mt-1 flex flex-wrap gap-1">
          {EMAIL_VARIABLES.slice(0, 2).map((variable) => (
            <button key={variable.key} type="button" onClick={(event) => { event.preventDefault(); insert(variable.key); }} className="cursor-pointer rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#002187] hover:bg-slate-200 dark:bg-slate-800 dark:text-[#C4D600]">+ {variable.label}</button>
          ))}
          <button type="button" onClick={(event) => { event.preventDefault(); insert("**negrito**"); }} className="cursor-pointer rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300">B</button>
          <button type="button" onClick={(event) => { event.preventDefault(); insert("[texto do link](https://)"); }} className="cursor-pointer rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300">Link</button>
        </span>
      )}
    </Field>
  );
}

function NumberInput({ label, value, onChange, min, max, step = 1, suffix = "px", disabled }: { label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; suffix?: string; disabled?: boolean }) {
  return (
    <Field label={`${label}: ${value}${suffix}`}>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))} className="mt-1 w-full cursor-pointer accent-[#002187]" />
    </Field>
  );
}

const SWATCHES = ["#051647", "#002187", "#C4D600", "#F7915E", "#ffffff", "#f8fafc", "#1e293b", "#64748b"];

function ColorInput({ label, value, onChange, allowEmpty = false, disabled }: { label: string; value: string; onChange: (value: string) => void; allowEmpty?: boolean; disabled?: boolean }) {
  return (
    <Field label={label}>
      <span className="mt-1 flex items-center gap-1.5">
        <input type="color" disabled={disabled} value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff"} onChange={(event) => onChange(event.target.value)} className="h-8 w-9 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700" />
        <input value={value} disabled={disabled} placeholder={allowEmpty ? "Padrão" : ""} onChange={(event) => onChange(event.target.value)} className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 px-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900" />
        {allowEmpty && value && !disabled && <button type="button" aria-label="Limpar cor" onClick={(event) => { event.preventDefault(); onChange(""); }} className="cursor-pointer text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>}
      </span>
      {!disabled && (
        <span className="mt-1 flex gap-1">
          {SWATCHES.map((swatch) => <button key={swatch} type="button" aria-label={swatch} title={swatch} onClick={(event) => { event.preventDefault(); onChange(swatch); }} className="h-4 w-4 cursor-pointer rounded-full border border-slate-300" style={{ background: swatch }} />)}
        </span>
      )}
    </Field>
  );
}

function AlignInput({ value, onChange, disabled }: { value: Align; onChange: (value: Align) => void; disabled?: boolean }) {
  const options: { value: Align; icon: LucideIcon; label: string }[] = [{ value: "left", icon: AlignLeft, label: "Esquerda" }, { value: "center", icon: AlignCenter, label: "Centro" }, { value: "right", icon: AlignRight, label: "Direita" }];
  return (
    <div>
      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Alinhamento</span>
      <div className="mt-1 flex gap-1">
        {options.map((option) => (
          <button key={option.value} type="button" disabled={disabled} aria-label={option.label} title={option.label} onClick={() => onChange(option.value)} className={`grid h-8 flex-1 cursor-pointer place-items-center rounded-lg border ${value === option.value ? "border-[#002187] bg-[#002187]/5 text-[#002187] dark:border-[#C4D600] dark:text-[#C4D600]" : "border-slate-200 text-slate-500 dark:border-slate-700"}`}>
            <option.icon className="h-4 w-4" />
          </button>
        ))}
      </div>
    </div>
  );
}

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

/** Imagem anexada do computador (clique ou arraste) ou por link. Fora de <label>: nele, o clique no botão iria para o campo do link. */
function ImageInput({ label, value, onChange, disabled }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const upload = async (file: File) => {
    setError("");
    if (!IMAGE_TYPES.includes(file.type)) return setError("Use uma imagem PNG, JPG, GIF ou WEBP.");
    if (file.size > MAX_IMAGE_SIZE) return setError("Imagem acima de 5 MB. Reduza antes de enviar.");
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/email-marketing/images", { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!response.ok || !body?.url) throw new Error(body?.error ?? "Falha no upload.");
      onChange(body.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha no upload.");
    } finally {
      setUploading(false);
    }
  };
  return (
    <div role="group" aria-label={label}>
      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{label}</span>
      <div
        className={`mt-1 rounded-lg border border-dashed p-2 text-center ${dragging ? "border-[#002187] bg-[#002187]/5 dark:border-[#C4D600]" : "border-slate-300 dark:border-slate-600"}`}
        onDragOver={(event) => { if (!disabled && event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); const file = event.dataTransfer.files[0]; if (file && !disabled && !uploading) void upload(file); }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura de URL externa qualquer */}
        {value && <img src={value} alt="" className="mx-auto mb-2 max-h-28 rounded object-contain" />}
        <input ref={fileInput} type="file" accept={IMAGE_TYPES.join(",")} aria-label={`Arquivo: ${label}`} className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />
        <div className="flex justify-center gap-1.5">
          <button type="button" disabled={disabled || uploading} onClick={() => fileInput.current?.click()} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#051647] px-3 text-xs font-semibold text-white hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#C4D600] dark:text-[#051647]">
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}{uploading ? "Enviando..." : value ? "Trocar imagem" : "Anexar imagem"}
          </button>
          {value && !disabled && <button type="button" disabled={uploading} onClick={() => onChange("")} aria-label="Remover imagem" title="Remover imagem" className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 dark:border-slate-700"><Trash2 className="h-3.5 w-3.5" /></button>}
        </div>
        <p className="mt-1 text-[10px] text-slate-400">PNG ou JPG do computador, até 5 MB. Também dá para arrastar aqui.</p>
      </div>
      {error && <p role="alert" className="mt-1 text-[11px] font-semibold text-red-600 dark:text-red-300">{error}</p>}
      <input value={value} disabled={disabled} aria-label={`${label}: link`} placeholder="ou cole o link: https://..." onChange={(event) => onChange(event.target.value)} className="mt-1.5 h-8 w-full rounded-lg border border-slate-200 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900" />
    </div>
  );
}

function Toggle({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
      {label}
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 cursor-pointer accent-[#002187]" />
    </label>
  );
}

// ---------------------------------------------------------------- propriedades

function BlockProperties({ block, onChange, onClose, readOnly }: { block: EmailBlock; onChange: (patch: Partial<EmailBlock>) => void; onClose: () => void; readOnly: boolean }) {
  const d = readOnly;
  const set = <K extends keyof EmailBlock>(key: K) => (value: EmailBlock[K]) => onChange({ [key]: value } as Partial<EmailBlock>);
  const fields: React.ReactNode[] = [];
  switch (block.type) {
    case "logo":
      fields.push(
        <ImageInput key="src" label="Logo (imagem)" value={block.src} onChange={(src) => onChange({ src })} disabled={d} />,
        <TextInput key="alt" label="Texto (aparece se a imagem não carregar)" value={block.alt} onChange={(alt) => onChange({ alt })} disabled={d} />,
        <NumberInput key="w" label="Largura" value={block.width} min={40} max={560} onChange={(width) => onChange({ width })} disabled={d} />,
        <TextInput key="href" label="Link ao clicar" value={block.href} onChange={(href) => onChange({ href })} placeholder="https://" disabled={d} />,
        <AlignInput key="a" value={block.align} onChange={(align) => onChange({ align })} disabled={d} />,
      );
      break;
    case "heading":
    case "text":
      fields.push(
        <TextArea key="t" label={block.type === "heading" ? "Título" : "Texto"} rows={block.type === "heading" ? 2 : 7} value={block.text} onChange={(text) => onChange({ text })} disabled={d} hint="**negrito**, *itálico*, [texto](https://link). Enter quebra a linha." />,
        <NumberInput key="s" label="Tamanho da letra" value={block.size} min={block.type === "heading" ? 16 : 11} max={block.type === "heading" ? 56 : 28} onChange={(size) => onChange({ size })} disabled={d} />,
        <ColorInput key="c" label="Cor do texto" value={block.color} onChange={(value) => onChange({ color: value })} allowEmpty disabled={d} />,
        <AlignInput key="a" value={block.align} onChange={(align) => onChange({ align })} disabled={d} />,
      );
      break;
    case "image":
      fields.push(
        <ImageInput key="src" label="Imagem" value={block.src} onChange={(src) => onChange({ src })} disabled={d} />,
        <TextInput key="alt" label="Descrição (acessibilidade)" value={block.alt} onChange={(alt) => onChange({ alt })} disabled={d} />,
        <TextInput key="href" label="Link ao clicar" value={block.href} onChange={(href) => onChange({ href })} placeholder="https://" disabled={d} />,
        <NumberInput key="w" label="Largura" value={block.width} min={10} max={100} suffix="%" onChange={(width) => onChange({ width })} disabled={d} />,
        <NumberInput key="r" label="Cantos arredondados" value={block.radius} min={0} max={40} onChange={(radius) => onChange({ radius })} disabled={d} />,
      );
      break;
    case "button":
      fields.push(
        <TextInput key="l" label="Texto do botão" value={block.label} onChange={(label) => onChange({ label })} disabled={d} />,
        <TextInput key="h" label="Link" value={block.href} onChange={(href) => onChange({ href })} placeholder="https://" disabled={d} />,
        <ColorInput key="c" label="Cor do botão" value={block.color} onChange={(value) => onChange({ color: value })} disabled={d} />,
        <ColorInput key="tc" label="Cor do texto" value={block.textColor} onChange={(textColor) => onChange({ textColor })} disabled={d} />,
        <NumberInput key="r" label="Cantos arredondados" value={block.radius} min={0} max={40} onChange={(radius) => onChange({ radius })} disabled={d} />,
        <Toggle key="f" label="Largura total" checked={block.fullWidth} onChange={(fullWidth) => onChange({ fullWidth })} disabled={d} />,
        <AlignInput key="a" value={block.align} onChange={(align) => onChange({ align })} disabled={d} />,
      );
      break;
    case "divider":
      fields.push(
        <ColorInput key="c" label="Cor da linha" value={block.color} onChange={(value) => onChange({ color: value })} disabled={d} />,
        <NumberInput key="t" label="Espessura" value={block.thickness} min={1} max={10} onChange={(thickness) => onChange({ thickness })} disabled={d} />,
      );
      break;
    case "spacer":
      fields.push(<NumberInput key="h" label="Altura" value={block.height} min={4} max={160} onChange={(height) => onChange({ height })} disabled={d} />);
      break;
    case "columns":
      fields.push(<ColumnsEditor key="cols" items={block.items} onChange={(items) => onChange({ items })} disabled={d} />,
        <ColorInput key="bc" label="Cor dos botões" value={block.buttonColor} onChange={(buttonColor) => onChange({ buttonColor })} disabled={d} />,
        <ColorInput key="btc" label="Texto dos botões" value={block.buttonTextColor} onChange={(buttonTextColor) => onChange({ buttonTextColor })} disabled={d} />);
      break;
    case "social":
      fields.push(
        <TextInput key="i" label="Instagram" value={block.instagram} onChange={(instagram) => onChange({ instagram })} placeholder="https://instagram.com/..." disabled={d} />,
        <TextInput key="f" label="Facebook" value={block.facebook} onChange={(facebook) => onChange({ facebook })} placeholder="https://facebook.com/..." disabled={d} />,
        <TextInput key="w" label="WhatsApp (número com DDD)" value={block.whatsapp} onChange={(whatsapp) => onChange({ whatsapp })} placeholder="5563999999999" disabled={d} />,
        <TextInput key="s" label="Site" value={block.site} onChange={(site) => onChange({ site })} placeholder="https://" disabled={d} />,
        <ColorInput key="c" label="Cor dos links" value={block.color} onChange={(value) => onChange({ color: value })} disabled={d} />,
        <AlignInput key="a" value={block.align} onChange={(align) => onChange({ align })} disabled={d} />,
      );
      break;
    case "footer":
      fields.push(
        <TextArea key="t" label="Texto do rodapé" rows={4} value={block.text} onChange={(text) => onChange({ text })} disabled={d} hint="Endereço, CNPJ, horário... O link de descadastro entra sozinho abaixo." />,
        <ColorInput key="c" label="Cor do texto" value={block.color} onChange={(value) => onChange({ color: value })} disabled={d} />,
      );
      break;
    case "html":
      fields.push(<TextArea key="h" label="HTML deste bloco" mono rows={12} value={block.html} onChange={(html) => onChange({ html })} disabled={d} hint="Use estilos inline (style=&quot;...&quot;): e-mail não aceita CSS externo nem JavaScript." />);
      break;
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold text-slate-900 dark:text-white">{BLOCK_LABELS[block.type]}</p>
        <button type="button" aria-label="Fechar propriedades" onClick={onClose} className="cursor-pointer rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button>
      </div>
      {fields}
      <details className="rounded-lg border border-slate-200 p-2 dark:border-slate-700" open={block.type === "logo"}>
        <summary className="cursor-pointer text-[11px] font-semibold text-slate-600 dark:text-slate-300">Fundo e espaçamento</summary>
        <div className="mt-2 space-y-3">
          <ColorInput label="Fundo do bloco" value={block.background ?? ""} onChange={(value) => set("background")(value)} allowEmpty disabled={d} />
          {block.type !== "spacer" && (
            <>
              <NumberInput label="Espaço em cima/embaixo" value={block.paddingY ?? 0} min={0} max={80} onChange={(value) => set("paddingY")(value)} disabled={d} />
              <NumberInput label="Margem lateral" value={block.paddingX ?? 0} min={0} max={80} onChange={(value) => set("paddingX")(value)} disabled={d} />
            </>
          )}
        </div>
      </details>
    </div>
  );
}

function ColumnsEditor({ items, onChange, disabled }: { items: ColumnItem[]; onChange: (items: ColumnItem[]) => void; disabled?: boolean }) {
  const update = (index: number, patch: Partial<ColumnItem>) => onChange(items.map((item, position) => (position === index ? { ...item, ...patch } : item)));
  return (
    <div className="space-y-2">
      {items.map((item, index) => (
        <details key={index} className="rounded-lg border border-slate-200 p-2 dark:border-slate-700" open={index === 0}>
          <summary className="flex cursor-pointer items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Coluna {index + 1}{item.title ? `: ${item.title}` : ""}
            {items.length > 1 && !disabled && <button type="button" aria-label="Remover coluna" onClick={(event) => { event.preventDefault(); onChange(items.filter((_, position) => position !== index)); }} className="cursor-pointer text-slate-400 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
          </summary>
          <div className="mt-2 space-y-2">
            <ImageInput label="Imagem" value={item.image} onChange={(image) => update(index, { image })} disabled={disabled} />
            <TextInput label="Título" value={item.title} onChange={(title) => update(index, { title })} disabled={disabled} />
            <TextInput label="Texto" value={item.text} onChange={(text) => update(index, { text })} disabled={disabled} />
            <TextInput label="Botão (vazio = sem botão)" value={item.buttonLabel} onChange={(buttonLabel) => update(index, { buttonLabel })} disabled={disabled} />
            <TextInput label="Link" value={item.buttonHref} onChange={(buttonHref) => update(index, { buttonHref })} placeholder="https://" disabled={disabled} />
          </div>
        </details>
      ))}
      {items.length < 3 && !disabled && (
        <button type="button" onClick={() => onChange([...items, { image: "", title: `Produto ${items.length + 1}`, text: "", buttonLabel: "Ver", buttonHref: "https://oticasbrasil.com.br" }])} className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-300">
          <Plus className="h-3.5 w-3.5" />Adicionar coluna
        </button>
      )}
    </div>
  );
}

function ThemeProperties({ theme, onChange, readOnly }: { theme: EmailTheme; onChange: (theme: EmailTheme) => void; readOnly: boolean }) {
  const set = <K extends keyof EmailTheme>(key: K) => (value: EmailTheme[K]) => onChange({ ...theme, [key]: value });
  return (
    <div className="space-y-3">
      <p className="text-xs font-bold text-slate-900 dark:text-white">Cores e fonte do e-mail</p>
      <p className="text-[11px] text-slate-400">Clique num bloco do e-mail para editar o conteúdo dele.</p>
      <ColorInput label="Fundo da página" value={theme.background} onChange={set("background")} disabled={readOnly} />
      <ColorInput label="Fundo do conteúdo" value={theme.contentBackground} onChange={set("contentBackground")} disabled={readOnly} />
      <ColorInput label="Cor do texto" value={theme.textColor} onChange={set("textColor")} disabled={readOnly} />
      <ColorInput label="Cor dos links" value={theme.linkColor} onChange={set("linkColor")} disabled={readOnly} />
      <Field label="Fonte">
        <select value={theme.fontFamily} disabled={readOnly} onChange={(event) => set("fontFamily")(event.target.value)} className={`${inputClass} cursor-pointer`}>
          {FONT_OPTIONS.map((font) => <option key={font.value} value={font.value}>{font.label}</option>)}
        </select>
      </Field>
      <NumberInput label="Cantos do cartão" value={theme.radius} min={0} max={32} onChange={set("radius")} disabled={readOnly} />
    </div>
  );
}
