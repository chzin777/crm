"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, KeyRound, Loader2, Lock, MessageSquare, Pencil, Plus, Save, Search, ShieldCheck, Smartphone, Store, Trash2, UserRound, Users, X, type LucideIcon } from "lucide-react";
import { EntityDialog } from "@/components/EntityDialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";
import { ACTION_PERMISSIONS, APP_VIEW_CAPABILITIES, CHAT_CAPABILITIES, ECOMMERCE_PERMISSIONS, MODULES, PERMISSION_KEYS, SCOPE_VIEWS, normalizePermissions } from "@/lib/permissions";

interface RoleRecord {
  id: string;
  name: string;
  description: string | null;
  permissions: Record<string, boolean>;
  isSystem: boolean;
  _count?: { users: number };
}

type Draft = Record<string, Record<string, boolean>>;

// Mesmo cálculo do servidor: chaves antigas migradas e padrão das chaves ainda não gravadas (o que se vê é o que vale).
const toModuleMap = (permissions: Record<string, boolean>): Record<string, boolean> => normalizePermissions(permissions);

const groups = [...new Set(MODULES.map((module) => module.group))];

/** Tudo que "Marcar todas" liga, inclusive a Visão Admin das telas (a visão do app fica de fora: são restrições, não acessos). */
const GRANT_KEYS = [...MODULES, ...CHAT_CAPABILITIES, ...ACTION_PERMISSIONS, ...SCOPE_VIEWS].map((item) => item.key as string);

type CardItem = { key: string; label: string; description: string; admin?: string; attendant?: string };

/** Escolha da visão da tela: ligada = Visão Admin (vê tudo), desligada = Visão Atendente (só o próprio recorte). */
function ViewSwitch({ item, admin, onSet }: { item: CardItem; admin: boolean; onSet: (key: string, value: boolean) => void }) {
  const option = (value: boolean, Icon: LucideIcon, label: string) => {
    const selected = admin === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => onSet(item.key, value)}
        className={`inline-flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#002187] dark:focus-visible:ring-[#C4D600] ${
          selected ? "bg-[#051647] text-white shadow-sm dark:bg-[#C4D600] dark:text-[#051647]" : "text-slate-500 hover:bg-white hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
        }`}
      >
        <Icon className="h-3.5 w-3.5 shrink-0" /><span className="min-w-0 break-words text-center leading-tight">{label}</span>
      </button>
    );
  };
  return (
    <li className="min-w-0 space-y-2 rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2.5 dark:border-slate-800/50 dark:bg-white/[0.03]">
      <p className="break-words text-sm font-medium text-slate-900 dark:text-white">{item.label}</p>
      <div role="radiogroup" aria-label={item.label} className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/60">
        {option(true, Eye, "Visão Admin (vê tudo)")}
        {option(false, UserRound, "Visão Atendente")}
      </div>
      <p className="break-words text-[11px] text-slate-500 dark:text-slate-400">{admin ? item.admin : item.attendant}</p>
    </li>
  );
}

/**
 * Card de grupo de permissões: altura cheia da linha da grade (h-full + flex-col), lista flexível (flex-1)
 * e rodapé com o total sempre alinhado na base (mt-auto). Com `onSetView`, cada item vira a escolha de visão.
 */
function PermissionCard({ icon: Icon, title, hint, items, draft, onToggle, onSetAll, onSetView }: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  items: CardItem[];
  draft: Record<string, boolean>;
  onToggle: (key: string) => void;
  onSetAll?: (keys: string[], value: boolean) => void;
  onSetView?: (key: string, value: boolean) => void;
}) {
  const keys = items.map((item) => item.key);
  const active = keys.filter((key) => draft[key] === true).length;
  return (
    <section data-permission-card className="flex h-full min-w-0 flex-col rounded-xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-700/80 dark:bg-[#07194f]">
      <div className="mb-4 flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="h-5 w-5 shrink-0 text-[#051647] dark:text-[#C4D600]" />
          <h3 className="line-clamp-1 min-w-0 text-sm font-bold text-slate-900 dark:text-white" title={title}>{title}</h3>
        </div>
        {onSetAll && (
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => onSetAll(keys, true)} disabled={active === keys.length} className="cursor-pointer rounded px-2 py-1 text-[10px] font-semibold text-[#002187] hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:text-[#C4D600] dark:hover:bg-slate-800">
              Marcar todos
            </button>
            <button type="button" onClick={() => onSetAll(keys, false)} disabled={active === 0} className="cursor-pointer rounded px-2 py-1 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800">
              Desmarcar
            </button>
          </div>
        )}
      </div>
      {hint && <p className="-mt-2 mb-3 line-clamp-2 text-[11px] text-slate-400">{hint}</p>}
      <ul className="flex-1 space-y-3">
        {items.map((item) => {
          const checked = draft[item.key] === true;
          if (onSetView) return <ViewSwitch key={item.key} item={item} admin={checked} onSet={onSetView} />;
          return (
            <li key={item.key} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/50 px-3 py-2.5 transition-colors dark:border-slate-800/50 dark:bg-white/[0.03]">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-white" title={item.label}>{item.label}</p>
                <p className="line-clamp-1 text-[10px] text-slate-400" title={item.description}>{item.description}</p>
              </div>
              <Toggle checked={checked} onChange={() => onToggle(item.key)} label={`${checked ? "Remover" : "Conceder"} ${item.label}`} />
            </li>
          );
        })}
      </ul>
      <p className="mt-auto pt-4 text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
        {onSetView ? `${active} de ${keys.length} na Visão Admin` : `${active} de ${keys.length} ativas`}
      </p>
    </section>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#002187] focus-visible:ring-offset-2 dark:focus-visible:ring-[#C4D600] ${
        checked ? "bg-[#C4D600]" : "bg-slate-300 dark:bg-slate-600"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

export default function PermissoesPage() {
  const toast = useToast();
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [draft, setDraft] = useState<Draft>({});
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterGroup, setFilterGroup] = useState<string>("Todos");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  // Edição de nome/descrição e exclusão (antes na tela /cargos).
  const [editingRole, setEditingRole] = useState<RoleRecord | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);
  const [editError, setEditError] = useState("");
  const [deletingRole, setDeletingRole] = useState<RoleRecord | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/roles", { signal });
      const json = (await res.json().catch(() => ({}))) as { data?: RoleRecord[]; error?: string };
      if (!res.ok) throw new Error(json.error || "Erro ao carregar cargos.");
      const list = json.data ?? [];
      if (signal?.aborted) return;
      setRoles(list);
      setDraft(Object.fromEntries(list.map((role) => [role.id, toModuleMap(role.permissions)])));
      if (!selectedRoleId && list.length > 0) {
        setSelectedRoleId(list[0].id);
      }
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setError(e instanceof Error ? e.message : "Erro ao carregar cargos.");
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, [selectedRoleId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedRole = roles.find((r) => r.id === selectedRoleId) ?? null;
  const selectedDraft = selectedRoleId ? draft[selectedRoleId] : null;
  const originalPermissions = selectedRole ? toModuleMap(selectedRole.permissions) : null;

  const hasChanges = useMemo(() => {
    if (!selectedRoleId || !selectedDraft || !originalPermissions) return false;
    return PERMISSION_KEYS.some((key) => selectedDraft[key] !== originalPermissions[key]);
  }, [selectedRoleId, selectedDraft, originalPermissions]);

  const toggle = (key: string) => {
    if (!selectedRoleId) return;
    setDraft((current) => ({
      ...current,
      [selectedRoleId]: { ...current[selectedRoleId], [key]: !current[selectedRoleId]?.[key] },
    }));
  };

  const setKeys = (keys: string[], value: boolean) => {
    if (!selectedRoleId) return;
    setDraft((current) => ({
      ...current,
      [selectedRoleId]: { ...current[selectedRoleId], ...Object.fromEntries(keys.map((k) => [k, value])) },
    }));
  };
  // Global: telas, ações do Atendimento e ações das telas (a visão do app é restrição e fica como está).
  const setAll = (value: boolean) => setKeys(GRANT_KEYS, value);

  const discardChanges = () => {
    if (!selectedRole) return;
    setDraft((current) => ({ ...current, [selectedRole.id]: toModuleMap(selectedRole.permissions) }));
  };

  const save = async () => {
    if (!selectedRoleId || !selectedDraft) return;
    setIsSaving(true);
    try {
      const res = await fetch("/api/roles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selectedRoleId, permissions: selectedDraft }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Erro ao salvar permissões.");
      toast.success("Permissões salvas com sucesso.");
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erro inesperado ao salvar.");
    } finally {
      setIsSaving(false);
    }
  };

  const createRole = async () => {
    if (!createName.trim()) {
      toast.error("Nome do cargo é obrigatório.");
      return;
    }
    setIsCreating(true);
    try {
      const res = await fetch("/api/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: createName.trim(), description: createDescription.trim() || null }),
      });
      const json = (await res.json().catch(() => ({}))) as { data?: RoleRecord; error?: string };
      if (!res.ok) throw new Error(json.error || "Erro ao criar cargo.");
      toast.success(`Cargo "${json.data?.name}" criado com sucesso.`);
      setCreateName("");
      setCreateDescription("");
      setIsCreateOpen(false);
      await load();
      if (json.data?.id) {
        setSelectedRoleId(json.data.id);
      }
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erro inesperado ao criar cargo.");
    } finally {
      setIsCreating(false);
    }
  };

  const openEdit = (role: RoleRecord) => {
    setEditingRole(role);
    setEditName(role.name);
    setEditDescription(role.description ?? "");
    setEditError("");
  };

  /** Nome vazio, longo demais ou igual ao de outro cargo (sem diferenciar maiúsculas): mostrado sob o campo. */
  const editNameProblem = (() => {
    if (!editingRole) return "";
    const trimmed = editName.trim();
    if (!trimmed) return "Informe o nome do cargo.";
    if (trimmed.length > 60) return "Use até 60 caracteres.";
    const clash = roles.find((role) => role.id !== editingRole.id && role.name.trim().toLocaleLowerCase("pt-BR") === trimmed.toLocaleLowerCase("pt-BR"));
    return clash ? `Já existe um cargo chamado "${clash.name}".` : "";
  })();

  const updateRole = async () => {
    if (!editingRole || isUpdating) return;
    if (editNameProblem) {
      setEditError(editNameProblem);
      return;
    }
    const previousName = editingRole.name;
    const nextName = editName.trim();
    setIsUpdating(true);
    setEditError("");
    try {
      const res = await fetch("/api/roles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editingRole.id, name: nextName, description: editDescription.trim() || null }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Erro ao atualizar cargo.");
      toast.success(previousName !== nextName ? `Cargo renomeado para "${nextName}".` : "Cargo atualizado.", "Permissões e usuários do cargo continuam os mesmos.");
      setEditingRole(null);
      await load();
    } catch (e: unknown) {
      // Erro fica visível no próprio modal (ex.: nome já usado por outro cargo).
      setEditError(e instanceof Error ? e.message : "Erro inesperado ao atualizar cargo.");
    } finally {
      setIsUpdating(false);
    }
  };

  const deleteRole = async () => {
    if (!deletingRole) return;
    try {
      const res = await fetch(`/api/roles?id=${encodeURIComponent(deletingRole.id)}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error || "Erro ao excluir cargo.");
      toast.success(`Cargo "${deletingRole.name}" excluído.`);
      if (selectedRoleId === deletingRole.id) setSelectedRoleId(roles.find((role) => role.id !== deletingRole.id)?.id ?? null);
      setDeletingRole(null);
      await load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Erro inesperado ao excluir cargo.");
    }
  };

  const term = searchTerm.trim().toLowerCase();
  const matches = (item: { label: string; description?: string }) => !term || item.label.toLowerCase().includes(term) || (item.description ?? "").toLowerCase().includes(term);
  const filteredModules = MODULES.filter((m) => matches(m) && (filterGroup === "Todos" || m.group === filterGroup));

  const filteredGroups = filterGroup === "Todos" ? groups : groups.filter((g) => g === filterGroup);
  const showExtras = filterGroup === "Todos";
  const moduleLabel = (key: string) => MODULES.find((module) => module.key === key)?.label ?? key;
  const chatItems = CHAT_CAPABILITIES.filter(matches);
  const actionItems = ACTION_PERMISSIONS.filter((item) => matches(item) || moduleLabel(item.module).toLowerCase().includes(term))
    .map((item) => ({ key: item.key, label: item.label, description: `${moduleLabel(item.module)} · ${item.description}` }));
  const appItems = APP_VIEW_CAPABILITIES.filter(matches);
  const ecommerceItems = ECOMMERCE_PERMISSIONS.filter(matches);
  const viewItems = SCOPE_VIEWS.filter((item) => matches({ label: item.label, description: `${item.admin} ${item.attendant}` }) || moduleLabel(item.module).toLowerCase().includes(term))
    .map((item) => ({ key: item.key, label: item.label, description: item.admin, admin: item.admin, attendant: item.attendant }));
  const setView = (key: string, value: boolean) => setKeys([key], value);

  const activePermissionCount = (roleId: string) => {
    const d = draft[roleId];
    if (!d) return 0;
    return GRANT_KEYS.filter((key) => d[key] === true).length;
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Permissões de Acesso</h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Gerencie os módulos e níveis de acesso concedidos a cada cargo do sistema.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Linha de Controle: Busca + Botão Novo Cargo */}
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <label className="relative block w-full sm:w-72 md:w-80">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            placeholder="Buscar cargo ou módulo..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            aria-label="Buscar"
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
          />
        </label>
        <select
          value={filterGroup}
          onChange={(e) => setFilterGroup(e.target.value)}
          className="h-10 cursor-pointer rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 outline-none transition-colors focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:focus:border-[#C4D600]"
        >
          <option value="Todos">Todos os grupos</option>
          {groups.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setIsCreateOpen(true)}
          className="ml-auto inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647] dark:hover:bg-[#b3c400]"
        >
          <Plus className="h-4 w-4" /> Novo Cargo
        </button>
      </div>

      {/* Cards de Cargos (Estilo KPI) */}
      {isLoading ? (
        <div className="flex h-40 items-center justify-center">
          <LoadingSpinner label="Carregando cargos..." size={32} />
        </div>
      ) : (
        <div data-role-grid className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {roles.map((role) => {
            const isSelected = role.id === selectedRoleId;
            const permCount = activePermissionCount(role.id);
            return (
              <div key={role.id} className="relative h-full min-w-0">
              <button
                type="button"
                onClick={() => setSelectedRoleId(role.id)}
                className={`group relative flex h-full min-w-0 flex-col w-full gap-2 rounded-xl border p-4 pr-11 text-left transition-all cursor-pointer hover:shadow-md ${
                  isSelected
                    ? "border-[#002187] bg-white shadow-md ring-1 ring-[#002187] dark:border-[#C4D600] dark:bg-[#07194f] dark:ring-[#C4D600]"
                    : "border-slate-200/80 bg-white hover:border-slate-300 dark:border-slate-700/80 dark:bg-[#07194f] dark:hover:border-slate-600"
                }`}
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <h3 title={role.name} className={`line-clamp-1 min-w-0 text-base font-bold ${isSelected ? "text-[#051647] dark:text-[#C4D600]" : "text-slate-900 dark:text-white"}`}>
                    {role.name}
                  </h3>
                  {role.isSystem && (
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      Sistema
                    </span>
                  )}
                </div>
                {/* Descrição ocupa sempre 2 linhas (vazia ou não) e os totais ficam na base: cards da linha alinhados. */}
                <p className="line-clamp-2 min-h-[2lh] flex-1 text-[11px] text-slate-400">{role.description ?? ""}</p>
                <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5" />{permCount} permissões ativas</span>
                  {role._count && <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5" />{role._count.users} usuário{role._count.users === 1 ? "" : "s"}</span>}
                </div>
              </button>
              {/* Editar nome de qualquer cargo (inclusive os de sistema): fora do card para não aninhar botões. */}
              <button
                type="button"
                onClick={() => openEdit(role)}
                aria-label={`Editar nome do cargo ${role.name}`}
                title="Editar nome"
                className="absolute right-2 top-2 grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#002187] dark:hover:bg-slate-800 dark:hover:text-[#C4D600]"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDeletingRole(role)}
                aria-label={`Excluir o cargo ${role.name}`}
                title="Excluir cargo"
                className="absolute bottom-2 right-2 grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              </div>
            );
          })}

          {/* Card "+ Adicionar Cargo" */}
          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="flex h-full min-h-[7.5rem] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-4 text-slate-400 transition-all cursor-pointer hover:border-[#002187] hover:text-[#002187] dark:border-slate-700 dark:hover:border-[#C4D600] dark:hover:text-[#C4D600]"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800">
              <Plus className="h-5 w-5" />
            </div>
            <span className="text-sm font-semibold">Adicionar Cargo</span>
          </button>
        </div>
      )}

      {/* Área de Permissões do Cargo Selecionado */}
      {!isLoading && selectedRole && selectedDraft ? (
        <div className="space-y-4">
          {/* Header da Seção de Permissões */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[#051647] dark:text-[#C4D600]" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Permissões do Cargo: <span className="text-[#002187] dark:text-[#C4D600]">{selectedRole.name}</span>
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openEdit(selectedRole)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Pencil className="h-3.5 w-3.5" /> Editar cargo
              </button>
              <button
                  type="button"
                  onClick={() => setDeletingRole(selectedRole)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Excluir
                </button>
              <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-slate-200 sm:block dark:bg-slate-700" />
              <button
                type="button"
                onClick={() => setAll(true)}
                className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold text-[#002187] hover:bg-slate-100 dark:text-[#C4D600] dark:hover:bg-slate-800"
              >
                Marcar todas
              </button>
              <button
                type="button"
                onClick={() => setAll(false)}
                className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                Desmarcar todas
              </button>
            </div>
          </div>

          <p className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="h-3.5 w-3.5" />
            Administradores sempre têm acesso total. Usuários sem cargo não acessam telas.
          </p>

          {/* Grade de permissões: todos os cards da mesma linha com a mesma altura (items-stretch + h-full). */}
          <div data-permission-grid className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2 xl:grid-cols-3">
            {filteredGroups.map((group) => {
              const modulesInGroup = filteredModules.filter((m) => m.group === group);
              if (modulesInGroup.length === 0) return null;
              return (
                <PermissionCard
                  key={group}
                  icon={ShieldCheck}
                  title={`Telas · ${group}`}
                  items={modulesInGroup.map((module) => ({ key: module.key, label: module.label, description: `Acesso à tela ${module.href}` }))}
                  draft={selectedDraft}
                  onToggle={toggle}
                  onSetAll={setKeys}
                />
              );
            })}
            {showExtras && chatItems.length > 0 && (
              <PermissionCard icon={MessageSquare} title="Ações no Atendimento" items={chatItems.map((item) => ({ ...item }))} draft={selectedDraft} onToggle={toggle} onSetAll={setKeys} />
            )}
            {showExtras && actionItems.length > 0 && (
              <PermissionCard icon={KeyRound} title="Ações nas telas" hint="Ver a tela é do módulo; estas liberam o que altera dados." items={actionItems} draft={selectedDraft} onToggle={toggle} onSetAll={setKeys} />
            )}
            {showExtras && viewItems.length > 0 && (
              <PermissionCard icon={Eye} title="Visão nas telas" hint="Visão Admin vê a equipe toda; Visão Atendente vê só o próprio recorte (vale também nos dados enviados pelo servidor)." items={viewItems} draft={selectedDraft} onToggle={toggle} onSetView={setView} />
            )}
            {showExtras && appItems.length > 0 && (
              <PermissionCard icon={Smartphone} title="Visão no App" hint="Sem nenhuma marcada, o app abre na visão de vendedor: só as próprias vendas e a própria meta." items={appItems.map((item) => ({ ...item }))} draft={selectedDraft} onToggle={toggle} />
            )}
            {showExtras && ecommerceItems.length > 0 && (
              <PermissionCard icon={Store} title="Painel da loja online" hint="Entra em oticasbrasil.com.br/admin com o mesmo login do CRM. Sem nenhuma marcada, não entra no painel da loja." items={ecommerceItems.map((item) => ({ key: item.key, label: item.label, description: item.description }))} draft={selectedDraft} onToggle={toggle} onSetAll={setKeys} />
            )}
          </div>
        </div>
      ) : !isLoading && roles.length > 0 && !selectedRole ? (
        <div className="flex h-40 items-center justify-center text-slate-400">
          <p className="text-sm">Selecione um cargo acima para gerenciar permissões.</p>
        </div>
      ) : null}

      {/* Barra Flutuante de Alterações Não Salvas */}
      {hasChanges && (
        <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-2xl border border-slate-200 bg-white px-6 py-3 shadow-2xl dark:border-slate-700 dark:bg-[#07194f]">
          <div className="flex items-center gap-2">
            <div className="flex h-2 w-2 animate-pulse rounded-full bg-[#F7915E]" />
            <span className="text-sm font-medium text-slate-700 dark:text-slate-200">Alterações não salvas</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={discardChanges}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" /> Descartar
            </button>
            <button
              type="button"
              onClick={save}
              disabled={isSaving}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#051647] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#002187] disabled:opacity-60 dark:bg-[#C4D600] dark:text-[#051647] dark:hover:bg-[#b3c400]"
            >
              <Save className="h-4 w-4" />
              {isSaving ? "Salvando..." : "Salvar alterações"}
            </button>
          </div>
        </div>
      )}

      {editingRole && (
        <EntityDialog
          titleId="edit-role-title"
          title={`Editar cargo: ${editingRole.name}`}
          description="Altere o nome e a descrição. As permissões e os usuários deste cargo continuam os mesmos."
          onClose={() => { if (!isUpdating) setEditingRole(null); }}
        >
          <div className="space-y-4">
            <div>
              <label htmlFor="edit-role-name" className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">Nome do cargo *</label>
              <input
                id="edit-role-name"
                type="text"
                value={editName}
                maxLength={60}
                autoFocus
                aria-invalid={Boolean(editError)}
                aria-describedby="edit-role-name-help"
                onChange={(e) => { setEditName(e.target.value); setEditError(""); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void updateRole(); } }}
                className={`h-10 w-full rounded-lg border bg-white px-3 text-sm text-slate-900 outline-none transition-colors focus:border-[#002187] dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600] ${editError ? "border-red-400 dark:border-red-500" : "border-slate-200 dark:border-slate-700"}`}
              />
              <p id="edit-role-name-help" role={editError ? "alert" : undefined} className={`mt-1.5 break-words text-[11px] ${editError ? "font-medium text-red-600 dark:text-red-400" : "text-slate-500 dark:text-slate-400"}`}>
                {editError || (editNameProblem && editName.trim() ? editNameProblem : editingRole.isSystem ? "Cargo padrão do sistema: o nome pode mudar e o cargo pode ser excluído." : `${editName.trim().length}/60 caracteres`)}
              </p>
            </div>
            <div>
              <label htmlFor="edit-role-desc" className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">Descrição</label>
              <textarea
                id="edit-role-desc"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                rows={3}
                placeholder="Descrição opcional do cargo..."
                className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" disabled={isUpdating} onClick={() => setEditingRole(null)} className="inline-flex h-10 cursor-pointer items-center rounded-lg px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:text-slate-300 dark:hover:bg-slate-800">Cancelar</button>
              <button type="button" onClick={() => void updateRole()} disabled={isUpdating || Boolean(editNameProblem)} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#002187] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#C4D600] dark:text-[#051647] dark:hover:bg-[#b3c400]">
                {isUpdating ? <><Loader2 className="h-4 w-4 animate-spin" />Salvando...</> : "Salvar cargo"}
              </button>
            </div>
          </div>
        </EntityDialog>
      )}

      {deletingRole && (
        <ConfirmDialog
          title={`Excluir o cargo "${deletingRole.name}"?`}
          description={[
            deletingRole.isSystem ? "Este é um cargo padrão do sistema." : "",
            deletingRole._count?.users ? `${deletingRole._count.users} usuário(s) deste cargo ficarão sem cargo e perderão o acesso às telas até receberem outro em Usuários.` : "Nenhum usuário usa este cargo.",
            "Esta ação não pode ser desfeita.",
          ].filter(Boolean).join(" ")}
          confirmLabel="Excluir cargo"
          variant="destructive"
          onConfirm={deleteRole}
          onClose={() => setDeletingRole(null)}
        />
      )}

      {/* Modal de Criar Novo Cargo */}
      {isCreateOpen && (
        <EntityDialog
          titleId="create-role-title"
          title="Novo Cargo"
          description="Crie um novo cargo para definir permissões de acesso."
          onClose={() => setIsCreateOpen(false)}
        >
          <div className="space-y-4">
            <div>
              <label htmlFor="role-name" className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nome do cargo *
              </label>
              <input
                id="role-name"
                type="text"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="Ex: Vendedor, Gerente de Loja"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition-colors focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="role-desc" className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Descrição
              </label>
              <textarea
                id="role-desc"
                value={createDescription}
                onChange={(e) => setCreateDescription(e.target.value)}
                placeholder="Descrição opcional do cargo..."
                rows={3}
                className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-[#002187] dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:border-[#C4D600]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="inline-flex h-10 cursor-pointer items-center rounded-lg px-4 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={createRole}
                disabled={isCreating || !createName.trim()}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#002187] disabled:opacity-60 dark:bg-[#C4D600] dark:text-[#051647] dark:hover:bg-[#b3c400]"
              >
                {isCreating ? "Criando..." : "Criar Cargo"}
              </button>
            </div>
          </div>
        </EntityDialog>
      )}
    </div>
  );
}