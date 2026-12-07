"use client";
import { useEffect, useState } from "react";
import { Bell, ChevronUp, ChevronsUpDown, Plus, RefreshCw, Search, UserCog, Trash2, Shield, Wifi } from "lucide-react";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { EntityDialog } from "@/components/EntityDialog";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useCrmTheme } from "@/hooks/useCrmTheme";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/components/ToastProvider";
import { PresenceDot } from "@/components/PresenceSelector";
import { StoreLinkSelect } from "@/components/StoreLinkSelect";
import { Pagination } from "@/components/dashboard/DashboardKit";
import { PRESENCE_LABELS, type PresenceStatus } from "@/lib/chat/presence-status";

interface RoleOption {
  id: string;
  name: string;
}

interface UserRecord {
  id: string;
  name: string;
  email: string;
  roleId: string | null;
  banned: boolean;
  createdAt: string;
  image: string | null;
  presence?: PresenceStatus;
  stores?: string[];
  cpf?: string | null;
  seller?: string | null;
}

type StoreOption = { code: string; name: string };

const emptyForm = {
  name: "",
  email: "",
  roleId: "",
  banned: false,
  password: "",
  stores: [] as string[],
  cpf: "",
};

const inputClass = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-[#051647] dark:text-white";
const labelClass = "text-xs font-semibold text-slate-600 dark:text-slate-300";

export default function UsuariosPage() {
  const { isDark, toggleTheme } = useCrmTheme();
  const toast = useToast();
  const canLinkVmset = usePermissions().can("usuarios.vmset");
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [editing, setEditing] = useState<UserRecord | "new" | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [presenceAt, setPresenceAt] = useState<Date | null>(null);
  const [sortConfig, setSortConfig] = useState<{ field: string; order: "asc" | "desc" }>({ field: "name", order: "asc" });

  const handleSort = (field: string) => {
    setSortConfig((prev) => {
      const nextOrder = prev.field === field && prev.order === "asc" ? "desc" : "asc";
      return { field, order: nextOrder };
    });
  };

  const SortIndicator = ({ field }: { field: string }) => {
    const isActive = sortConfig.field === field;
    if (!isActive) return <ChevronsUpDown className="h-3 w-3 text-slate-300 dark:text-slate-600" />;
    return <ChevronUp className={`h-3 w-3 transition-transform ${sortConfig.order === "desc" ? "rotate-180" : ""} text-[#002187] dark:text-[#C4D600]`} />;
  };

  const refreshUsers = async (signal?: AbortSignal, sort?: { field: string; order: "asc" | "desc" }) => {
    setIsLoading(true);
    setError("");
    try {
      const activeSort = sort ?? sortConfig;
      const params = new URLSearchParams();
      params.set("sortBy", activeSort.field);
      params.set("sortOrder", activeSort.order);
      const response = await fetch(`/api/users?${params.toString()}`, { signal });
      const result = await response.json().catch(() => ({})) as { data?: UserRecord[]; stores?: StoreOption[]; error?: string };
      if (!response.ok) throw new Error(result.error || "Não foi possível carregar os usuários.");
      const list = result.data ?? [];
      if (signal?.aborted) return;
      setUsers(list);
      setStores(result.stores ?? []);
      setPage(1);
    } catch (reason: unknown) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setError(reason instanceof Error ? reason.message : "Não foi possível carregar os usuários.");
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  };

  const refreshRoles = async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/roles", { signal });
      const json = await res.json().catch(() => ({})) as { data?: RoleOption[]; error?: string };
      if (!res.ok) return;
      if (signal?.aborted) return;
      setRoles(json.data ?? []);
    } catch { /* ignore */ }
  };

  // Presença em tempo real: consulta curta a cada 15 s com a aba visível (e na volta à aba). Só atualiza o status de
  // cada linha; a lista, a página e o formulário aberto não mudam. Intervalo e listener saem ao desmontar.
  useEffect(() => {
    let controller: AbortController | null = null;
    const poll = async () => {
      if (document.visibilityState !== "visible") return;
      controller?.abort();
      controller = new AbortController();
      try {
        const response = await fetch("/api/users/presence", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const { data } = (await response.json()) as { data?: Record<string, PresenceStatus> };
        if (!data) return;
        setUsers((current) => current.map((user) => {
          const presence = data[user.id] ?? "OFFLINE";
          return user.presence === presence ? user : { ...user, presence };
        }));
        setPresenceAt(new Date());
      } catch { /* abortado ou rede: tenta de novo no próximo ciclo */ }
    };
    const timer = window.setInterval(() => void poll(), 15_000);
    const onVisible = () => { if (document.visibilityState === "visible") void poll(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      controller?.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refreshUsers(controller.signal, sortConfig);
    void refreshRoles(controller.signal);
    return () => { controller.abort(); };
  }, [sortConfig]); // eslint-disable-line react-hooks/exhaustive-deps

  const openForm = (user: UserRecord | "new") => {
    setEditing(user);
    setForm(user === "new" ? emptyForm : {
      name: user.name,
      email: user.email,
      roleId: user.roleId ?? "",
      banned: user.banned,
      password: "",
      stores: user.stores ?? [],
      cpf: user.cpf ?? "",
    });
    setFormError("");
  };

  const closeForm = () => setEditing(null);

  const saveUser = async () => {
    if (!form.name.trim()) return setFormError("Informe o nome do usuário.");
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      return setFormError("Informe um e-mail válido.");
    }
    const cpfDigits = form.cpf.replace(/\D/g, "");
    if (cpfDigits && cpfDigits.length !== 11) return setFormError("CPF deve ter 11 dígitos.");
    if ((editing === "new" || form.password) && form.password.length < 12) {
      return setFormError("A senha deve ter pelo menos 12 caracteres.");
    }
    setIsSaving(true);
    try {
      const isNew = editing === "new";
      const response = await fetch("/api/users", {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isNew ? {} : { id: (editing as UserRecord).id }),
          name: form.name.trim(),
          email: form.email.trim(),
          roleId: form.roleId || null,
          banned: form.banned,
          stores: form.stores,
          cpf: form.cpf.replace(/\D/g, ""),
          ...(form.password ? { password: form.password } : {}),
        }),
      });
      const result = await response.json().catch(() => ({})) as { data?: UserRecord; error?: string };
      if (!response.ok || !result.data) throw new Error(result.error || "Não foi possível salvar o usuário.");
      toast.success(isNew ? "Usuário criado." : "Usuário atualizado.");
      closeForm();
      void refreshUsers();
    } catch (reason: unknown) {
      setFormError(reason instanceof Error ? reason.message : "Erro inesperado ao salvar.");
    } finally {
      setIsSaving(false);
    }
  };

  const removeUser = async (user: UserRecord) => {
    if (!confirm(`Tem certeza que deseja excluir o usuário "${user.name}"?`)) return;
    try {
      const response = await fetch(`/api/users?id=${user.id}`, { method: "DELETE" });
      const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
      if (!response.ok || !result.success) throw new Error(result.error || "Não foi possível excluir o usuário.");
      toast.success("Usuário excluído.");
      void refreshUsers();
    } catch (reason: unknown) {
      toast.error(reason instanceof Error ? reason.message : "Erro inesperado ao excluir.");
    }
  };

  const getRoleName = (roleId: string | null) => {
    if (!roleId) return "Sem cargo";
    return roles.find((r) => r.id === roleId)?.name ?? "Desconhecido";
  };

  const onlineCount = users.filter((u) => u.presence === "ONLINE").length;
  const awayCount = users.filter((u) => u.presence === "AWAY").length;
  const filtered = users.filter((u) =>
    (!onlyOnline || u.presence === "ONLINE" || u.presence === "AWAY") && (
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase()) ||
      getRoleName(u.roleId).toLowerCase().includes(search.toLowerCase())
    )
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  // Página fora do intervalo (busca ou exclusão reduziram a lista) cai na última válida.
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div>
      <main className="flex flex-1 flex-col overflow-hidden">
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden px-0 pb-4 pt-1 sm:px-8 sm:pt-8">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Usuários</h1>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Gerencie os usuários e seus cargos</p>
            </div>
            <button
              type="button"
              onClick={() => openForm("new")}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white hover:cursor-pointer hover:bg-[#002187] dark:bg-[#C4D600] dark:text-[#051647]"
            >
              <Plus className="h-4 w-4" /> Novo Usuário
            </button>
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="relative min-w-0 flex-1 basis-60 max-w-md">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar usuário..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none focus:border-[#002187] dark:border-slate-700 dark:bg-[#051647] dark:text-white"
              />
            </div>
            <button
              type="button"
              aria-pressed={onlyOnline}
              onClick={() => { setOnlyOnline((value) => !value); setPage(1); }}
              title={presenceAt ? `Atualizado às ${presenceAt.toLocaleTimeString("pt-BR")}` : "Atualiza a cada 15 segundos"}
              className={`inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border px-3 text-sm font-medium transition-colors ${onlyOnline ? "border-[#002187] bg-[#002187] text-white dark:border-[#C4D600] dark:bg-[#C4D600] dark:text-[#051647]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#051647] dark:text-slate-200"}`}
            >
              <Wifi className="h-4 w-4 shrink-0" />
              <span>{onlineCount} online</span>
              {awayCount > 0 && <span className={`text-xs ${onlyOnline ? "opacity-80" : "text-slate-500 dark:text-slate-400"}`}>· {awayCount} ausente{awayCount === 1 ? "" : "s"}</span>}
            </button>
          </div>
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          )}
          <div className="flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#051647]">
            {isLoading ? (
              <div className="flex h-64 items-center justify-center">
                <LoadingSpinner label="Carregando usuários..." />
              </div>
            ) : paged.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center text-slate-400">
                <UserCog className="mb-2 h-8 w-8" />
                <p className="text-sm">Nenhum usuário encontrado.</p>
              </div>
            ) : (
              <>
              {/* Celular: um cartão por usuário (nome, e-mail, cargo e status sem rolar para o lado). */}
              <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
                {paged.map((user) => (
                  <li key={user.id}>
                    <button type="button" onClick={() => openForm(user)} className="flex w-full min-w-0 cursor-pointer flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-slate-50/80 active:bg-slate-100 dark:hover:bg-slate-800/30">
                      <span className="flex min-w-0 items-center gap-2">
                        <PresenceDot status={user.presence ?? "OFFLINE"} />
                        <span className="min-w-0 flex-1 break-words text-sm font-semibold text-slate-900 dark:text-white">{user.name}</span>
                        {user.banned ? (
                          <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400">Bloqueado</span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-medium text-green-700 dark:bg-green-900/30 dark:text-green-400">Ativo</span>
                        )}
                      </span>
                      <span className="min-w-0 break-all pl-[18px] text-xs text-slate-500 dark:text-slate-400">{user.email}</span>
                      <span className={`pl-[18px] text-[11px] ${user.presence === "ONLINE" ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400"}`}>{user.presence === "AWAY" ? "Ausente" : PRESENCE_LABELS[user.presence ?? "OFFLINE"]}</span>
                      <span className="flex min-w-0 flex-wrap items-center gap-1.5 pl-[18px]">
                        <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-[#051647]/10 px-2.5 py-0.5 text-xs font-medium text-[#051647] dark:bg-[#C4D600]/20 dark:text-[#C4D600]">
                          <Shield className="h-3 w-3 shrink-0" />
                          <span className="min-w-0 truncate">{getRoleName(user.roleId)}</span>
                        </span>
                        {user.seller && <span className="min-w-0 break-words text-[11px] text-slate-500 dark:text-slate-400">Vendedor VMSet: {user.seller}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <table className="table-sticky-first w-full min-w-[600px] text-left text-sm max-md:hidden">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-[#07194f] dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 xl:px-6 xl:py-3 cursor-pointer hover:text-[#002187] dark:hover:text-[#C4D600]" onClick={() => handleSort("name")}>
                      <div className="flex items-center gap-1">Nome <SortIndicator field="name" /></div>
                    </th>
                    <th className="px-4 py-2.5 xl:px-6 xl:py-3 cursor-pointer hover:text-[#002187] dark:hover:text-[#C4D600]" onClick={() => handleSort("email")}>
                      <div className="flex items-center gap-1">E-mail <SortIndicator field="email" /></div>
                    </th>
                    <th className="whitespace-nowrap px-4 py-2.5 xl:px-6 xl:py-3">Cargo</th>
                    <th className="px-4 py-2.5 xl:px-6 xl:py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paged.map((user) => (
                    <tr
                      key={user.id}
                      onClick={() => openForm(user)}
                      className="group cursor-pointer transition-colors hover:bg-slate-50/80 focus-visible:outline-2 focus-visible:outline-[#002187] dark:hover:bg-slate-800/30 dark:focus-visible:outline-[#C4D600]"
                    >
                      <td className="px-4 py-2 xl:px-6 xl:py-4 font-medium text-slate-900 dark:text-white">
                        <span className="flex min-w-0 items-center gap-2">
                          <PresenceDot status={user.presence ?? "OFFLINE"} />
                          <span className="min-w-0 break-words">{user.name}</span>
                        </span>
                        {user.seller && (
                          <span className="mt-0.5 block pl-[18px] text-[11px] font-normal text-slate-500 dark:text-slate-400">Vendedor VMSet: {user.seller}</span>
                        )}
                      </td>
                      <td className="px-4 py-2 xl:px-6 xl:py-4 text-slate-500 dark:text-slate-400">{user.email}</td>
                      <td className="whitespace-nowrap px-4 py-2 xl:px-6 xl:py-4">
                        <span title={getRoleName(user.roleId)} className="inline-flex max-w-[220px] items-center gap-1 whitespace-nowrap rounded-full bg-[#051647]/10 px-2.5 py-0.5 text-xs font-medium text-[#051647] dark:bg-[#C4D600]/20 dark:text-[#C4D600]">
                          <Shield className="h-3 w-3 shrink-0" />
                          <span className="min-w-0 truncate">{getRoleName(user.roleId)}</span>
                        </span>
                      </td>
                      <td className="px-4 py-2 xl:px-6 xl:py-4">
                        <span className="flex flex-wrap items-center gap-1.5">
                          {user.banned ? (
                            <span className="inline-flex items-center whitespace-nowrap rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400">Bloqueado</span>
                          ) : (
                            <span className="inline-flex items-center whitespace-nowrap rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700 dark:bg-green-900/30 dark:text-green-400">Ativo</span>
                          )}
                          <span className={`inline-flex items-center gap-1 whitespace-nowrap text-xs ${user.presence === "ONLINE" ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400"}`}>
                            <PresenceDot status={user.presence ?? "OFFLINE"} className="h-2 w-2" />{user.presence === "AWAY" ? "Ausente" : PRESENCE_LABELS[user.presence ?? "OFFLINE"]}
                          </span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </>
            )}
          </div>
          {!isLoading && filtered.length > 0 && (
            <Pagination
              page={currentPage - 1}
              pageSize={pageSize}
              total={filtered.length}
              noun={filtered.length === 1 ? "usuário" : "usuários"}
              onChange={(next) => setPage(next + 1)}
              pageSizes={[10, 15, 25, 50]}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
              className="mt-4"
            />
          )}
        </div>
      </main>
      {editing && (
        <EntityDialog titleId="user-dialog-title" title={editing === "new" ? "Novo Usuário" : `Editar: ${(editing as UserRecord).name}`} description="Defina os dados e o cargo do usuário." onClose={closeForm}>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
            <label className="block space-y-1.5">
              <span className={labelClass}>Nome *</span>
              <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} placeholder="Nome completo" />
            </label>
            <label className="block space-y-1.5">
              <span className={labelClass}>E-mail *</span>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} placeholder="email@exemplo.com" />
            </label>
            <label className="block space-y-1.5">
              <span className={labelClass}>CPF (liga ao vendedor do VMSet)</span>
              <input type="text" inputMode="numeric" value={form.cpf} disabled={!canLinkVmset} title={canLinkVmset ? undefined : "Sem permissão: Vínculos do VMSet"} onChange={(e) => setForm({ ...form, cpf: e.target.value })} className={`${inputClass} disabled:cursor-not-allowed disabled:opacity-60`} placeholder="000.000.000-00" />
              <span className="block text-[11px] text-slate-400">
                {editing !== "new" && editing?.seller ? `Vendedor ligado: ${editing.seller}` : "O vínculo é automático pelo e-mail ou CPF do cadastro do vendedor no VMSet."}
              </span>
            </label>
            <label className="block space-y-1.5">
              <span className={labelClass}>{editing === "new" ? "Senha inicial *" : "Nova senha (opcional)"}</span>
              <input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputClass} placeholder="Mínimo de 12 caracteres" />
            </label>
            <label className="block space-y-1.5">
              <span className={labelClass}>Cargo</span>
              <select value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })} className={inputClass}>
                <option value="">Selecione um cargo</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            {/* Lojas e CPF do VMSet: ação "Vínculos do VMSet" (/permissoes); o servidor também bloqueia. */}
            <fieldset disabled={!canLinkVmset} className="space-y-1.5 disabled:opacity-60">
              <legend className={labelClass}>Lojas vinculadas (ERP VMSet)</legend>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Nas filas com rodízio por loja, clientes dessas lojas vão primeiro para este atendente.</p>
              {editing !== "new" && (editing as UserRecord).presence && (
                <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400"><PresenceDot status={(editing as UserRecord).presence ?? "OFFLINE"} />Agora: {PRESENCE_LABELS[(editing as UserRecord).presence ?? "OFFLINE"]}</p>
              )}
              <StoreLinkSelect options={stores} selected={form.stores} onChange={(next) => setForm((current) => ({ ...current, stores: next }))} />
            </fieldset>
            {editing !== "new" && (
              <button
                type="button"
                role="switch"
                aria-checked={form.banned}
                onClick={() => setForm({ ...form, banned: !form.banned })}
                className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-4 py-3 text-left hover:cursor-pointer dark:border-slate-700"
              >
                <span>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">Bloquear acesso</span>
                  <span className="block text-xs text-slate-500">Usuários bloqueados não conseguem fazer login no sistema.</span>
                </span>
                <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${form.banned ? "bg-red-500" : "bg-slate-300 dark:bg-slate-600"}`}>
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${form.banned ? "left-[22px]" : "left-0.5"}`} />
                </span>
              </button>
            )}
            {formError && <p role="alert" className="text-xs font-medium text-[#9a3d12] dark:text-[#F7915E]">{formError}</p>}
          </div>
          <footer className="mt-auto flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-3">
              {editing !== "new" && (
                <button type="button" onClick={() => removeUser(editing as UserRecord)} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-600 hover:cursor-pointer hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/30"><Trash2 className="h-4 w-4" /> Excluir</button>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={closeForm} className="h-10 cursor-pointer rounded-lg border border-slate-200 px-4 text-sm font-semibold hover:cursor-pointer dark:border-slate-700">Cancelar</button>
              <button type="button" disabled={isSaving} onClick={saveUser} className="h-10 cursor-pointer rounded-lg bg-[#051647] px-4 text-sm font-semibold text-white hover:cursor-pointer hover:bg-[#002187] disabled:opacity-60 dark:bg-[#C4D600] dark:text-[#051647]">{isSaving ? "Salvando..." : "Salvar"}</button>
            </div>
          </footer>
        </EntityDialog>
      )}
    </div>
  );
}