"use client";

import { PageHeader, pagePrimaryButton, pageSecondaryButton } from "@/components/PageHeader";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { EntityDialog } from "@/components/EntityDialog";
import { FormSelect } from "@/components/FormSelect";
import { FormMultiSelect } from "@/components/FormMultiSelect";
import { BirthdayDatePicker } from "@/components/BirthdayDatePicker";
import Stepper, { Step } from "@/components/Stepper";
import { maskCpf } from "@/lib/contact-form";
import { ContactEditTabs, patchContact, categoryStyles, contactCategoryNames, contactCategoryOptions, currency, formatBrazilianPhone, fromDateInput, isValidEmail, toDateInput } from "@/components/contacts/ContactDetailModal";
import type { Contact, ContactCategory } from "@/lib/contacts";
import { useCrmData } from "@/hooks/useCrmData";
import { useToast } from "@/components/ToastProvider";
import {
  ArrowUpRight,
  Bell,
  CircleDollarSign,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  Check,
  ChevronUp,
  ChevronsUpDown,
  Ban,
  ShieldCheck,
  Cake,
  Download,
} from "lucide-react";
import Link from "next/link";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { BlockedPanel } from "@/components/chat/BlockedPanel";
import { InactiveExportDialog } from "@/components/contacts/InactiveExportDialog";

type ContactFilter = "Todos" | "Clientes" | "Leads" | "NPS" | "Inativos";

const filters: ContactFilter[] = ["Todos", "Clientes", "Leads", "NPS", "Inativos"];
/** Bloqueio no atendimento do WhatsApp (antes em /filas > Bloqueados). */
type BlockFilter = "todos" | "ativos" | "bloqueados";
const BLOCK_FILTERS: { id: BlockFilter; label: string; api: string }[] = [
  { id: "todos", label: "Todos", api: "" },
  { id: "ativos", label: "Ativos", api: "exclude" },
  { id: "bloqueados", label: "Bloqueados", api: "only" },
];

function BlockButton({ contact, onToggle, compact = false }: { contact: Contact; onToggle: (contact: Contact) => void; compact?: boolean }) {
  const blocked = !!contact.bloqueado;
  const label = blocked ? "Desbloquear" : "Bloquear";
  return (
    <button
      type="button"
      title={blocked ? "Desbloquear no atendimento" : "Bloquear no atendimento (para de receber mensagens da equipe, IA e automações)"}
      aria-label={`${label} ${contact.nome}`}
      onClick={(event) => { event.stopPropagation(); onToggle(contact); }}
      onKeyDown={(event) => event.stopPropagation()}
      className={`inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-[11px] font-semibold transition-colors ${blocked ? "text-[#002187] hover:bg-[#002187]/10 dark:text-[#C4D600] dark:hover:bg-[#C4D600]/10" : "text-slate-500 hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-500/10 dark:hover:text-red-300"}`}
    >
      {blocked ? <ShieldCheck className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
      {!compact && label}
    </button>
  );
}

const BlockedBadge = () => <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-red-700 dark:bg-red-500/10 dark:text-red-300"><Ban className="h-2.5 w-2.5" />Bloqueado</span>;
const formatDateBR = (value: string | null | undefined) => {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
};
const validBrazilianAreaCodes = new Set([
  "11", "12", "13", "14", "15", "16", "17", "18", "19", "21", "22", "24", "27", "28",
  "31", "32", "33", "34", "35", "37", "38", "41", "42", "43", "44", "45", "46", "47",
  "48", "49", "51", "53", "54", "55", "61", "62", "63", "64", "65", "66", "67", "68",
  "69", "71", "73", "74", "75", "77", "79", "81", "82", "83", "84", "85", "86", "87",
  "88", "89", "91", "92", "93", "94", "95", "96", "97", "98", "99",
]);

const isValidBrazilianPhone = (value: string) => {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 10 && digits.length !== 11) return false;
  if (!validBrazilianAreaCodes.has(digits.slice(0, 2))) return false;
  const subscriber = digits.slice(2);
  return digits.length === 11 ? /^9\d{8}$/.test(subscriber) : /^[2-5]\d{7}$/.test(subscriber);
};

export default function ContatosPage() {
  const { isDark } = useCrmTheme();
  const toast = useToast();
  const phoneDisplay = usePhoneDisplay();
  const [searchTerm, setSearchTerm] = useState("");
  useEffect(() => {
    const term = new URLSearchParams(window.location.search).get("busca");
    if (term) setSearchTerm(term);
  }, []);
  const [activeFilter, setActiveFilter] = useState<ContactFilter>("Todos");
  const [blockFilter, setBlockFilter] = useState<BlockFilter>("todos");
  const blockFilterRef = useRef<BlockFilter>("todos");
  const [blockTarget, setBlockTarget] = useState<Contact | null>(null);
  // Exportação de clientes sem compra: só administrador (a API também confere).
  const [isAdmin, setIsAdmin] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  useEffect(() => {
    let active = true;
    fetch("/api/me/permissions")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { data?: { isAdmin?: boolean } } | null) => { if (active) setIsAdmin(body?.data?.isAdmin === true); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const { data: segments } = useCrmData<{ id: string; nome: string }[]>("segments", []);
  const segmentOptions = [...new Set([
    ...segments.map((segment) => segment.nome),
    ...contacts.map((contact) => contact.segmento.trim()).filter(Boolean),
  ])];
  const [contactsLoading, setContactsLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [pagination, setPagination] = useState({ page: 1, pageSize: 15, total: 0, totalPages: 0 });
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({ nome: "", telefone: "", email: "", dataNascimento: "", categoria: "lead" as ContactCategory, segmento: [] as string[], cpf: "", instagram: "" });
  const [sortConfig, setSortConfig] = useState<{ field: string; order: "asc" | "desc" }>({ field: "ultimoContato", order: "desc" });

  const handleSort = useCallback((field: string) => {
    setSortConfig((prev) => {
      const nextOrder = prev.field === field && prev.order === "desc" ? "asc" : "desc";
      return { field, order: nextOrder };
    });
  }, []);

  const SortIndicator = ({ field }: { field: string }) => {
    const isActive = sortConfig.field === field;
    if (!isActive) return <ChevronsUpDown className="h-3 w-3 text-slate-300 dark:text-slate-600" />;
    return <ChevronUp className={`h-3 w-3 transition-transform ${sortConfig.order === "desc" ? "rotate-180" : ""} text-[#002187] dark:text-[#C4D600]`} />;
  };

  const categoryToApiFilter: Record<ContactFilter, string> = {
    Todos: "",
    Clientes: "", // handled client-side via compras > 0 since API doesn't have this filter
    Leads: "lead",
    NPS: "nps",
    Inativos: "inativo",
  };

  // Só a última busca vale: a anterior é cancelada (digitação rápida não sobrepõe resultados).
  const requestRef = useRef<AbortController | null>(null);
  const fetchContacts = useCallback(async (page = 1, search = "", filter: ContactFilter = "Todos", size?: number, sort?: { field: string; order: "asc" | "desc" }) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setContactsLoading(true);
    setDataError("");
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", String(size ?? pagination.pageSize));
      if (search) params.set("search", search);
      const apiCategory = categoryToApiFilter[filter];
      if (apiCategory) params.set("category", apiCategory);
      const blockedApi = BLOCK_FILTERS.find((item) => item.id === blockFilterRef.current)?.api;
      if (blockedApi) params.set("blocked", blockedApi);
      const activeSort = sort ?? sortConfig;
      params.set("sortBy", activeSort.field);
      params.set("sortOrder", activeSort.order);

      const response = await fetch(`/api/contacts?${params.toString()}`, { signal: controller.signal });
      const result = await response.json() as { data?: Contact[]; error?: string; pagination?: typeof pagination };
      if (!response.ok) throw new Error(result.error || "Não foi possível carregar os contatos.");
      setContacts(result.data ?? []);
      if (result.pagination) setPagination(result.pagination);
    } catch (error: unknown) {
      if (controller.signal.aborted) return;
      setDataError(error instanceof Error ? error.message : "Não foi possível carregar os contatos.");
    } finally {
      if (requestRef.current === controller) setContactsLoading(false);
    }
  }, []);

  useEffect(() => {
    blockFilterRef.current = blockFilter;
    fetchContacts(1, searchTerm, activeFilter, undefined, sortConfig);
  }, [activeFilter, sortConfig, blockFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Bloqueia/desbloqueia o número no atendimento; a lista recarrega na mesma página. */
  const toggleBlock = async (contact: Contact) => {
    const unblocking = !!contact.bloqueado;
    const digits = contact.telefone.replace(/\D/g, "");
    const phone = unblocking ? contact.telefoneBloqueado ?? digits : digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
    const response = await fetch(unblocking ? `/api/chat/blocked?phone=${encodeURIComponent(phone)}` : "/api/chat/blocked", {
      method: unblocking ? "DELETE" : "POST",
      headers: { "Content-Type": "application/json" },
      body: unblocking ? undefined : JSON.stringify({ phone, reason: "Bloqueado em /contatos" }),
    }).catch(() => null);
    if (!response?.ok) {
      const body = (await response?.json().catch(() => null)) as { error?: string } | null;
      toast.error(unblocking ? "Não foi possível desbloquear" : "Não foi possível bloquear", body?.error ?? (response?.status === 403 ? "Sem permissão para gerenciar bloqueios do atendimento." : "Tente de novo."));
      return;
    }
    toast.success(unblocking ? "Contato desbloqueado" : "Contato bloqueado", contact.nome);
    setBlockTarget(null);
    await fetchContacts(pagination.page, searchTerm, activeFilter, undefined, sortConfig);
  };

  // Busca com espera de 300 ms depois da última tecla (a ordenação e o filtro buscam na hora, no efeito acima).
  const firstSearch = useRef(true);
  useEffect(() => {
    if (firstSearch.current) { firstSearch.current = false; return; }
    const timer = setTimeout(() => {
      fetchContacts(1, searchTerm, activeFilter, undefined, sortConfig);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selectedContact && !isCreateOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedContact(null);
        setIsCreateOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedContact, isCreateOpen]);

  // Stats are computed from the current page of contacts (server-side pagination)
  const totalSpent = contacts.reduce((sum, contact) => sum + contact.totalGasto, 0);
  const clientsWithPurchases = contacts.filter((contact) => contact.compras > 0).length;
  const openLeads = contacts.filter((contact) => contact.categoria === "lead").length;
  const inactiveContacts = contacts.filter((contact) => contact.categoria === "inativo").length;

  const addContact = async () => {
    const nome = form.nome.trim();
    const telefone = form.telefone.trim();
    if (!nome || !isValidBrazilianPhone(telefone)) {
      setFormError(!nome ? "Informe o nome do contato." : "Informe um telefone brasileiro válido com DDD.");
      return;
    }
    if (!isValidEmail(form.email.trim())) {
      setFormError("Informe um e-mail válido.");
      return;
    }
    try {
      const response = await fetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nome,
          telefone,
          email: form.email.trim(),
          dataNascimento: fromDateInput(form.dataNascimento),
          categoria: form.categoria,
          segmento: form.segmento.join(", "),
        }),
      });
      const result = await response.json() as { data?: Contact; error?: string };
      const savedContact = result.data;
      if (!response.ok || !savedContact) throw new Error(result.error || "Não foi possível salvar o contato.");
      setContacts((current) => [savedContact, ...current]);
      toast.success("Contato adicionado", `${savedContact.nome} foi cadastrado.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível salvar o contato.";
      setFormError(message);
      toast.error("Erro ao adicionar contato", message);
      return;
    }
    setActiveFilter("Todos");
    setSearchTerm("");
    setForm({ nome: "", telefone: "", email: "", dataNascimento: "", categoria: "lead", segmento: [], cpf: "", instagram: "" });
    setFormError("");
    setIsCreateOpen(false);
  };

  const startEditingContact = (contact: Contact) => {
    setSelectedContact(contact);
    setForm({
      nome: contact.nome,
      telefone: contact.telefone,
      email: contact.email,
      dataNascimento: toDateInput(contact.dataNascimento),
      categoria: contact.categoria,
      segmento: contact.segmento ? contact.segmento.split(",").map((s) => s.trim()).filter(Boolean) : [],
      cpf: contact.cpf ? maskCpf(contact.cpf) : "",
      instagram: contact.instagram ? `@${contact.instagram}` : "",
    });
    setFormError("");
  };

  const saveContact = async () => {
    if (!selectedContact) return false;
    const nome = form.nome.trim();
    const telefone = form.telefone.trim();
    if (!nome || !telefone) {
      setFormError("Informe o nome e o telefone do contato.");
      return false;
    }
    const email = form.email.trim();
    // E-mail legado do ERP ("NAO@TEM") só é cobrado quando alguém mexe nele.
    if (email !== selectedContact.email.trim() && !isValidEmail(email)) {
      setFormError("Informe um e-mail válido.");
      return false;
    }
    try {
      const savedContact = await patchContact(selectedContact.id, {
        nome,
        telefone,
        email,
        cpf: form.cpf,
        dataNascimento: fromDateInput(form.dataNascimento),
        categoria: form.categoria,
        segmento: form.segmento.join(", ") || contactCategoryNames[form.categoria],
        instagram: form.instagram,
      });
      setContacts((current) => current.map((contact) => contact.id === savedContact.id ? savedContact : contact));
      setSelectedContact(savedContact);
      setFormError("");
      toast.success("Contato atualizado", `${savedContact.nome} foi salvo.`);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Não foi possível atualizar o contato.";
      setFormError(message);
      toast.error("Erro ao atualizar contato", message);
      return false;
    }
  };

  const metrics = [
    { label: "Contatos", value: contacts.length.toString(), detail: "na base", icon: Users, color: "bg-blue-50 text-[#002187] dark:bg-blue-950/50 dark:text-[#C4D600]" },
    { label: "Clientes compradores", value: clientsWithPurchases.toString(), detail: "com histórico de compras", icon: CircleDollarSign, color: "bg-[#002187]/10 text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]" },
    { label: "Leads abertos", value: openLeads.toString(), detail: "aguardando conversão", icon: UserPlus, color: "bg-[#F7915E]/15 text-[#9a3d12] dark:text-[#F7915E]" },
    { label: "Valor comprado", value: currency(totalSpent), detail: "acumulado na base", icon: ArrowUpRight, color: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" },
  ];

  return (
    <div>
      <div className="flex-1 flex flex-col min-w-0">

        {/* Conteúdo */}
        <main className="min-w-0 space-y-6 pb-10 laptop:space-y-4">
          <PageHeader title="Contatos" description="Clientes, leads e oportunidades de relacionamento.">
              <button type="button" onClick={() => void fetchContacts(1, searchTerm, activeFilter, undefined, sortConfig)} disabled={contactsLoading} aria-label="Atualizar lista" title="Atualizar lista" className={pageSecondaryButton}>
                <RefreshCw className={`h-4 w-4 ${contactsLoading ? "animate-spin" : ""}`} />
                Atualizar
              </button>
              <Link href="/aniversariantes" title="Aniversariantes do dia, da semana e do mês (disparo de parabéns)" className={pageSecondaryButton}>
                <Cake className="h-4 w-4" />
                Aniversariantes
              </Link>
              {isAdmin && (
                <button type="button" onClick={() => setExportOpen(true)} title="Planilha de clientes sem compra, por loja" className={pageSecondaryButton}>
                  <Download className="h-4 w-4" />
                  Exportar sem compra
                </button>
              )}
              <button type="button" onClick={() => { setForm({ nome: "", telefone: "", email: "", dataNascimento: "", categoria: "lead", segmento: [], cpf: "", instagram: "" }); setFormError(""); setIsCreateOpen(true); }} className={pagePrimaryButton}>
                <Plus className="h-4 w-4" />
                Novo contato
              </button>
          </PageHeader>
          {dataError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{dataError}</p>}

          <section aria-label="Resumo da base" className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
            {metrics.map((metric) => {
              const Icon = metric.icon;
              return (
                <article key={metric.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#07194f]">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{metric.label}</p>
                      <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{metric.value}</p>
                      <p className="mt-1 text-[11px] text-slate-400">{metric.detail}</p>
                    </div>
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${metric.color}`}><Icon className="h-4 w-4" /></span>
                  </div>
                </article>
              );
            })}
          </section>

          <div className="mb-6 flex flex-wrap items-center gap-3">
            <label className="relative block w-full sm:w-72 md:w-80">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                placeholder="Nome, telefone, e-mail ou CPF"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                aria-label="Buscar contatos"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
              />
            </label>
            <div role="tablist" aria-label="Filtrar contatos" className="flex flex-wrap gap-1.5">
              {filters.map((filter) => {
                const count = filter === "Todos" ? contacts.length
                  : filter === "Clientes" ? clientsWithPurchases
                  : filter === "Leads" ? openLeads
                  : filter === "NPS" ? contacts.filter((contact) => contact.categoria === "nps").length
                  : inactiveContacts;
                return (
                  <button
                    key={filter}
                    type="button"
                    role="tab"
                    aria-selected={activeFilter === filter}
                    onClick={() => setActiveFilter(filter)}
                    className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer hover:cursor-pointer ${activeFilter === filter ? "bg-[#051647] text-white dark:bg-[#C4D600] dark:text-[#051647]" : "bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"}`}
                  >
                    {filter}<span className={`text-[10px] ${activeFilter === filter ? "opacity-75" : "text-slate-400"}`}>{count}</span>
                  </button>
                );
              })}
            </div>
            <div role="group" aria-label="Bloqueio no atendimento" className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              <span className="px-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">Atendimento</span>
              {BLOCK_FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={blockFilter === item.id}
                  onClick={() => setBlockFilter(item.id)}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors ${blockFilter === item.id ? "bg-white text-[#051647] shadow-xs dark:bg-slate-900 dark:text-white" : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}
                >
                  {item.id === "bloqueados" && <Ban className="h-3 w-3" />}{item.label}
                </button>
              ))}
            </div>
          </div>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-[#07194f]">
            <div className="border-b border-slate-100 px-5 py-3 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Base de contatos</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Página {pagination.page.toLocaleString('pt-BR')} de {pagination.totalPages.toLocaleString('pt-BR')} ({pagination.total.toLocaleString('pt-BR')} contatos)</p>
            </div>

            {/* Celular: contatos em cards empilhados (a tabela fica no tablet/desktop). */}
            <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800" aria-label="Contatos">
              {contactsLoading && Array.from({ length: 6 }, (_, index) => (
                <li key={`m-skeleton-${index}`} aria-hidden="true" className="flex animate-pulse items-center gap-3 px-4 py-3">
                  <span className="h-10 w-10 shrink-0 rounded-full bg-slate-100 dark:bg-slate-800" />
                  <span className="h-8 flex-1 rounded bg-slate-100 dark:bg-slate-800" />
                </li>
              ))}
              {!contactsLoading && contacts.map((contact) => (
                <li key={contact.id} className="flex min-w-0 items-center pr-2">
                  <button type="button" onClick={() => startEditingContact(contact)} className="flex min-h-16 w-full min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-3 text-left active:bg-slate-50 dark:active:bg-slate-800/40">
                    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-[11px] font-bold ${categoryStyles[contact.categoria]}`}>{contact.iniciais}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5"><span className="truncate text-sm font-semibold text-slate-900 dark:text-white">{contact.nome}</span>{contact.bloqueado && <BlockedBadge />}</span>
                      <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-slate-400">{phoneDisplay.show(contact.telefone, formatBrazilianPhone)} · último contato {formatDateBR(contact.ultimoContato)}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${categoryStyles[contact.categoria]}`}>{contact.segmento}</span>
                        <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">{contact.compras} compra{contact.compras === 1 ? "" : "s"}</span>
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-sm font-bold tabular-nums text-slate-900 dark:text-white">{contact.totalGasto ? currency(contact.totalGasto) : "—"}</span>
                  </button>
                  {contact.telefone && <BlockButton contact={contact} compact onToggle={setBlockTarget} />}
                </li>
              ))}
              {!contactsLoading && contacts.length === 0 && (
                <li className="px-5 py-12 text-center">
                  <Search className="mx-auto h-5 w-5 text-slate-400" />
                  <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Nenhum contato encontrado</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Tente mudar a busca ou o filtro.</p>
                </li>
              )}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[860px] border-collapse text-left">
                <thead className="bg-slate-50/80 text-[10px] font-bold uppercase text-slate-400 dark:bg-slate-800/40">
                  <tr>
                    <th className="px-5 py-3"><button type="button" onClick={() => handleSort("nome")} className="inline-flex items-center gap-1 cursor-pointer hover:cursor-pointer hover:text-slate-600 dark:hover:text-slate-200">Contato<SortIndicator field="nome" /></button></th>
                    <th className="px-4 py-3"><button type="button" onClick={() => handleSort("segmento")} className="inline-flex items-center gap-1 cursor-pointer hover:cursor-pointer hover:text-slate-600 dark:hover:text-slate-200">Perfil<SortIndicator field="segmento" /></button></th>
                    <th className="px-4 py-3"><button type="button" onClick={() => handleSort("ultimoContato")} className="inline-flex items-center gap-1 cursor-pointer hover:cursor-pointer hover:text-slate-600 dark:hover:text-slate-200">Último contato<SortIndicator field="ultimoContato" /></button></th>
                    <th className="px-4 py-3"><button type="button" onClick={() => handleSort("dataNascimento")} className="inline-flex items-center gap-1 cursor-pointer hover:cursor-pointer hover:text-slate-600 dark:hover:text-slate-200">Nascimento<SortIndicator field="dataNascimento" /></button></th>
                    <th className="px-4 py-3 text-right"><button type="button" onClick={() => handleSort("compras")} className="ml-auto inline-flex items-center gap-1 cursor-pointer hover:cursor-pointer hover:text-slate-600 dark:hover:text-slate-200">Compras<SortIndicator field="compras" /></button></th>
                    <th className="px-5 py-3 text-right"><button type="button" onClick={() => handleSort("totalGasto")} className="ml-auto inline-flex items-center gap-1 cursor-pointer hover:cursor-pointer hover:text-slate-600 dark:hover:text-slate-200">Total gasto<SortIndicator field="totalGasto" /></button></th>
                    <th className="px-4 py-3 text-right"><span className="sr-only">Atendimento</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {contactsLoading && Array.from({ length: 8 }, (_, index) => (
                    <tr key={`skeleton-${index}`} aria-hidden="true" className="animate-pulse">
                      <td className="px-5 py-3"><div className="flex items-center gap-3"><span className="h-9 w-9 shrink-0 rounded-full bg-slate-100 dark:bg-slate-800" /><div className="space-y-1.5"><span className="block h-3 w-40 rounded bg-slate-100 dark:bg-slate-800" /><span className="block h-2.5 w-28 rounded bg-slate-100 dark:bg-slate-800" /></div></div></td>
                      {[16, 20, 20, 10, 16, 18].map((width, cell) => <td key={cell} className="px-4 py-3"><span className="block h-3 rounded bg-slate-100 dark:bg-slate-800" style={{ width: `${width * 4}px` }} /></td>)}
                    </tr>
                  ))}
                  {contactsLoading && <tr className="sr-only"><td colSpan={7}>Carregando contatos...</td></tr>}
                  {!contactsLoading && contacts.map((contact) => (
                    <tr
                      key={contact.id}
                      tabIndex={0}
                      aria-label={`Abrir detalhes de ${contact.nome}`}
                      onClick={() => startEditingContact(contact)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          startEditingContact(contact);
                        }
                      }}
                      className="group cursor-pointer transition-colors hover:bg-slate-50/80 focus-visible:outline-2 focus-visible:outline-[#002187] dark:hover:bg-slate-800/30 dark:focus-visible:outline-[#C4D600]"
                    >
                      <td className="px-5 py-2 xl:py-3.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[10px] font-bold ${categoryStyles[contact.categoria]}`}>{contact.iniciais}</span>
                          <div className="min-w-0">
                            <p className="flex min-w-0 items-center gap-1.5"><span className="truncate text-xs font-semibold text-slate-900 group-hover:text-[#002187] dark:text-white dark:group-hover:text-[#C4D600]">{contact.nome}</span>{contact.bloqueado && <BlockedBadge />}</p>
                            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{phoneDisplay.show(contact.telefone, formatBrazilianPhone)}{contact.cpf ? <span className="tabular-nums"> · CPF {contact.cpf}</span> : null}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2 xl:py-3.5"><span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ${categoryStyles[contact.categoria]}`}>{contact.segmento}</span></td>
                      <td className="px-4 py-2 xl:py-3.5 text-xs text-slate-600 dark:text-slate-300">{formatDateBR(contact.ultimoContato)}</td>
                      <td className="px-4 py-2 xl:py-3.5 text-xs text-slate-600 dark:text-slate-300">{contact.dataNascimento ? formatDateBR(contact.dataNascimento) : "—"}</td>
                      <td className="px-4 py-2 xl:py-3.5 text-right text-xs font-medium text-slate-700 dark:text-slate-200">{contact.compras}</td>
                      <td className="px-5 py-2 xl:py-3.5 text-right text-xs font-bold text-slate-900 dark:text-white">{contact.totalGasto ? currency(contact.totalGasto) : "—"}</td>
                      <td className="px-4 py-2 text-right xl:py-3.5">{contact.telefone && <BlockButton contact={contact} onToggle={setBlockTarget} />}</td>
                    </tr>
                  ))}
                  {!contactsLoading && contacts.length === 0 && (
                    <tr><td colSpan={7} className="px-5 py-14 text-center">
                      <Search className="mx-auto h-5 w-5 text-slate-400" />
                      <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Nenhum contato encontrado</p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Tente mudar a busca ou o filtro.</p>
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-[11px] text-slate-400 sm:px-5 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                  <span>Itens por página:</span>
                  <select
                    value={pagination.pageSize}
                    onChange={(e) => {
                      const size = Number(e.target.value);
                      setPagination((prev) => ({ ...prev, pageSize: size, page: 1 }));
                      fetchContacts(1, searchTerm, activeFilter, size, sortConfig);
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-200 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 cursor-pointer"
                  >
                    <option value={15}>15</option>
                    <option value={30}>30</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </label>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={pagination.page <= 1 || contactsLoading}
                  onClick={() => fetchContacts(pagination.page - 1, searchTerm, activeFilter, undefined, sortConfig)}
                  className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Anterior
                </button>
                <span>Página {pagination.page} de {pagination.totalPages}</span>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages || contactsLoading}
                  onClick={() => fetchContacts(pagination.page + 1, searchTerm, activeFilter, undefined, sortConfig)}
                  className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Próxima
                </button>
              </div>
            </footer>
          </section>

          {/* Lista completa dos bloqueios (antes em /filas > Bloqueados): inclui números sem cadastro e permite bloquear um número avulso. */}
          {blockFilter === "bloqueados" && (
            <section aria-labelledby="blocked-numbers-title" className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#07194f]">
              <h2 id="blocked-numbers-title" className="text-sm font-bold text-slate-900 dark:text-white">Todos os números bloqueados</h2>
              <p className="mb-4 mt-1 text-xs text-slate-500 dark:text-slate-400">Inclui números que não estão na base de contatos. Bloquear aqui vale para o atendimento inteiro.</p>
              <BlockedPanel onChange={() => void fetchContacts(pagination.page, searchTerm, activeFilter, undefined, sortConfig)} />
            </section>
          )}
        </main>
      </div>

      {(selectedContact || isCreateOpen) && (
        <EntityDialog
          titleId="contact-dialog-title"
          title={isCreateOpen ? "Novo contato" : selectedContact?.nome ?? "Contato"}
          description={isCreateOpen ? "Cadastre um cliente ou lead na base." : "Edite os dados e o perfil deste contato ou cliente."}
          onClose={() => { setSelectedContact(null); setIsCreateOpen(false); setFormError(""); }}
          size={!isCreateOpen && selectedContact ? "lg" : "md"}
        >
          {isCreateOpen ? (
            <Stepper
              initialStep={1}
              onStepChange={() => setFormError("")}
              onFinalStepCompleted={addContact}
              validateStep={(step) => {
                if (step === 1 && (!form.nome.trim() || !isValidBrazilianPhone(form.telefone) || !isValidEmail(form.email.trim()))) {
                  setFormError(!isValidEmail(form.email.trim()) ? "Informe um e-mail válido." : !form.nome.trim() ? "Informe o nome do contato." : "Informe um telefone brasileiro válido com DDD.");
                  return false;
                }
                if (step === 2 && form.segmento.length === 0) {
                  setFormError("Selecione pelo menos um segmento.");
                  return false;
                }
                if (step === 2 && !isValidEmail(form.email.trim())) {
                  setFormError("Informe um e-mail válido.");
                  return false;
                }
                if (step === 3 && (!form.nome.trim() || !isValidBrazilianPhone(form.telefone) || !isValidEmail(form.email.trim()))) {
                  setFormError(!isValidBrazilianPhone(form.telefone) ? "Informe um telefone brasileiro válido com DDD." : "Confira o nome e os dados do contato.");
                  return false;
                }
                setFormError("");
                return true;
              }}
              backButtonText="Voltar"
              nextButtonText="Continuar"
              completeButtonText="Salvar contato"
              indicator="numbers"
              orientation="horizontal"
              transition="slide"
              linear
              showFooter
              theme={isDark ? "dark" : "light"}
              accentColor="#C4D600"
              frame={false}
              radius={16}
              width="100%"
              className="min-h-0 flex-1"
            >
              <Step title="Identificação" description="Dados pessoais">
                <div className="space-y-4">
                  <div><h3 className="text-sm font-semibold text-slate-900 dark:text-white">Dados do contato</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Informe como podemos identificar e falar com essa pessoa.</p></div>
                  <label className="block space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"><span>Nome completo <span aria-hidden="true" className="text-red-600 dark:text-red-400">*</span></span><input value={form.nome} onChange={(event) => { setForm({ ...form, nome: event.target.value }); setFormError(""); }} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]" /></label>
                  <label className="block space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"><span>Telefone <span aria-hidden="true" className="text-red-600 dark:text-red-400">*</span></span><input type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={15} placeholder="(11) 91234-5678" value={form.telefone} onChange={(event) => { setForm({ ...form, telefone: formatBrazilianPhone(event.target.value) }); setFormError(""); }} aria-describedby="new-contact-phone-hint" className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]" /><span id="new-contact-phone-hint" className="text-[10px] font-normal text-slate-400">Formato brasileiro com DDD. Ex.: (11) 91234-5678</span></label>
                  {formError && <p role="alert" className="text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{formError}</p>}
                </div>
              </Step>
              <Step title="Perfil" description="Classificação e contato">
                <div className="space-y-4">
                  <div><h3 className="text-sm font-semibold text-slate-900 dark:text-white">Perfil do contato</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Classifique a categoria e escolha um segmento existente.</p></div>
                  <FormSelect
                    label="Categoria"
                    value={contactCategoryNames[form.categoria]}
                    options={contactCategoryOptions.map((category) => contactCategoryNames[category])}
                    onChange={(value) => setForm({ ...form, categoria: contactCategoryOptions.find((category) => contactCategoryNames[category] === value) ?? "lead" })}
                  />
                  <FormMultiSelect
                    label="Segmento"
                    ariaLabel="Segmento"
                    selected={form.segmento}
                    options={segmentOptions}
                    onChange={(segmento) => { setForm({ ...form, segmento }); setFormError(""); }}
                    required
                  />
                  <label className="block space-y-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">E-mail<input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-900 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]" /></label>
                  <BirthdayDatePicker value={form.dataNascimento} onChange={(dataNascimento) => setForm({ ...form, dataNascimento })} />
                  {formError && <p role="alert" className="text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{formError}</p>}
                </div>
              </Step>
              <Step title="Revisão" description="Confira os dados">
                <div className="space-y-4">
                  <div><h3 className="text-sm font-semibold text-slate-900 dark:text-white">Revise o contato</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Confirme os dados antes de adicionar à base.</p></div>
                  <dl className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white px-4 dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800/50">
                    <div className="py-3"><dt className="text-[10px] font-bold uppercase text-slate-400">Nome</dt><dd className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{form.nome || "Não informado"}</dd></div>
                    <div className="py-3"><dt className="text-[10px] font-bold uppercase text-slate-400">Telefone</dt><dd className="mt-1 text-xs text-slate-700 dark:text-slate-200">{form.telefone || "Não informado"}</dd></div>
                    <div className="py-3"><dt className="text-[10px] font-bold uppercase text-slate-400">Categoria e segmento</dt><dd className="mt-1 text-xs text-slate-700 dark:text-slate-200">{contactCategoryNames[form.categoria]} · {form.segmento.length > 0 ? form.segmento.join(", ") : "Não selecionado"}</dd></div>
                    <div className="py-3"><dt className="text-[10px] font-bold uppercase text-slate-400">E-mail</dt><dd className="mt-1 break-all text-xs text-slate-700 dark:text-slate-200">{form.email || "Não informado"}</dd></div>
                  </dl>
                  {formError && <p role="alert" className="text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{formError}</p>}
                </div>
              </Step>
            </Stepper>
          ) : selectedContact && (
            <ContactEditTabs
              form={form}
              setForm={setForm}
              formError={formError}
              setFormError={setFormError}
              selectedContact={selectedContact}
              segmentOptions={segmentOptions}
              saveContact={saveContact}
            />
          )}
        </EntityDialog>
      )}

      {exportOpen && <InactiveExportDialog onClose={() => setExportOpen(false)} />}

      {blockTarget && (
        <ConfirmDialog
          title={blockTarget.bloqueado ? `Desbloquear ${blockTarget.nome}?` : `Bloquear ${blockTarget.nome}?`}
          description={blockTarget.bloqueado
            ? `${phoneDisplay.show(blockTarget.telefone, formatBrazilianPhone)} volta a receber mensagens do atendimento (equipe, IA e automações).`
            : `${phoneDisplay.show(blockTarget.telefone, formatBrazilianPhone)} para de receber mensagens do atendimento (equipe, IA e automações) até ser desbloqueado.`}
          confirmLabel={blockTarget.bloqueado ? "Desbloquear" : "Bloquear"}
          variant={blockTarget.bloqueado ? "default" : "destructive"}
          onConfirm={() => toggleBlock(blockTarget)}
          onClose={() => setBlockTarget(null)}
        />
      )}
    </div>
  );
}
