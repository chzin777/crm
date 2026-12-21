"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRightLeft, Award, Ban, Bell, Bot, BellOff, CalendarClock, CheckCircle2, Database, Hand, Mail, MessageSquare, MessageSquarePlus, MoreVertical, PanelRight, RotateCcw, ShoppingBag, Sparkles, Target, Trash2, UserRound } from "lucide-react";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useToast } from "@/components/ToastProvider";

import { ContactAvatar } from "@/components/chat/ContactAvatar";
import { ContactDetailsDialog } from "@/components/chat/ContactDetailsDialog";
import { CustomerPanel, type CustomerPanelTab } from "@/components/chat/CustomerPanel";
import { VmsetCopilotPanel } from "@/components/chat/VmsetCopilotPanel";
import { AiProductSuggestions, AiSummaryDialog } from "@/components/chat/AiPanels";
import { FollowUpDialog } from "@/components/chat/ScheduleDialogs";
import { ConversationList } from "@/components/chat/ConversationList";
import type { Attendant } from "@/components/chat/AttendantFilter";
import { Composer, type ComposerSend } from "@/components/chat/Composer";
import { FinancialApprovalCard } from "@/components/chat/FinancialApprovalCard";
import { HandoffBriefCard } from "@/components/chat/HandoffBriefCard";
import { DeleteConversationDialog, deleteConversation, type DeleteReason } from "@/components/chat/DeleteConversationDialog";

const UNDO_DELETE_MS = 7000;
import { ContextMenu, FloatingMenu, type FloatingMenuItem } from "@/components/chat/FloatingMenu";
import { MessageList, type MessageListHandle } from "@/components/chat/MessageList";
import { NewConversationDialog } from "@/components/chat/NewConversationDialog";
import { PriorityPill } from "@/components/chat/PriorityPill";
import { ChatTierBadge } from "@/components/TierBadge";
import { ReferralBadge } from "@/components/chat/ReferralBadge";
import type { TemplateChoice } from "@/components/chat/TemplatePicker";
import { TransferDialog } from "@/components/chat/TransferDialog";
import { CloseConversationDialog } from "@/components/chat/CloseConversationDialog";
import { alertsEnabled, disableAlerts, enableAlerts } from "@/lib/chat/alerts";
import { displayName, initials, relativeTime, waitingLabel } from "@/lib/chat/format";
import { usePhoneDisplay } from "@/hooks/usePhoneDisplay";
import { STATUS_LABELS, type ChatCounts, type ChatMessageItem, type ChatTab, type ConversationDetail, type ConversationItem, type ScheduledMessageItem } from "@/lib/chat/types";
import { usePulse } from "@/lib/chat/use-pulse";

const EMPTY_COUNTS: ChatCounts = { queue: 0, mine: 0, all: 0, closed: 0, unread: 0, campaigns: 0, followups: 0, followupsOverdue: 0, slaBreached: 0 };
const PANEL_KEY = "chat:painel-cliente";
/** Conversas por página e teto da recarga em tempo real (mesmos limites da API). */
const LIST_PAGE = 40;
const LIST_MAX = 200;

export type WorkspaceChannel = "whatsapp" | "instagram";
/** Endereço de cada canal: a conversa aberta fica em ?c=. */
const BASE_PATH: Record<WorkspaceChannel, string> = { whatsapp: "/chat", instagram: "/instagram" };

/** Tela de atendimento, a mesma para WhatsApp (/chat) e directs (/instagram): filas, funções e tamanhos iguais. */
function Workspace({ channel }: { channel: WorkspaceChannel }) {
  const instagram = channel === "instagram";
  const router = useRouter();
  const selectedId = useSearchParams().get("c");
  const tick = usePulse();
  const toast = useToast();

  const [tab, setTab] = useState<ChatTab>("queue");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [queueId, setQueueId] = useState("");
  const [priority, setPriority] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  // Loja/Estado: só aparecem (e o servidor só aplica) para visão global.
  const [storeCode, setStoreCode] = useState("");
  const [uf, setUf] = useState("");
  const [regionFilter, setRegionFilter] = useState<{ stores: { code: string; name: string; state: string | null }[]; states: string[] } | null>(null);
  const [attendants, setAttendants] = useState<Attendant[]>([]);
  const [silentTriage, setSilentTriage] = useState(false);
  const [items, setItems] = useState<ConversationItem[]>([]);
  const [counts, setCounts] = useState(EMPTY_COUNTS);
  const [loadingList, setLoadingList] = useState(true);
  // Lista que está na tela: diferente da pedida (aba/filtro novo) = carregando o filtro.
  const [shownListKey, setShownListKey] = useState("");
  const [listError, setListError] = useState(false);
  // Termo da última resposta da lista: diferente do digitado = busca pendente (debounce ou servidor).
  const [searchedTerm, setSearchedTerm] = useState("");
  const listAbort = useRef<AbortController | null>(null);
  // O que está carregado na tela: lista (aba/busca/filtros) e quantos itens vieram do servidor.
  const loadedList = useRef({ key: "", count: 0 });
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const loadingMoreRef = useRef(false);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [alertsOn, setAlertsOn] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessageItem | null>(null);
  const [sendError, setSendError] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [capabilities, setCapabilities] = useState<Record<string, boolean>>({});
  const [agentName, setAgentName] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const phoneDisplay = usePhoneDisplay();
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; campaign: string | null } | null>(null);
  /** Finalizar atendimento: diálogo com a escolha de enviar ou não a pesquisa NPS. */
  const [closeTarget, setCloseTarget] = useState<{ id: string; name: string } | null>(null);
  // Conversas excluídas aguardando o prazo do Desfazer: ocultas da lista mesmo se o recarregamento as trouxer.
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const pendingDeletes = useRef(new Map<string, DeleteReason>());
  const [queueOptions, setQueueOptions] = useState<{ id: string; name: string }[]>([]);
  const [showTransfer, setShowTransfer] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [newSearch, setNewSearch] = useState("");
  const [showPanel, setShowPanel] = useState(false);
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [followUpKey, setFollowUpKey] = useState(0);
  const [panelTab, setPanelTab] = useState<CustomerPanelTab>("cliente");
  const [summaryTarget, setSummaryTarget] = useState<{ id: string; name: string } | null>(null);
  const [composerDraft, setComposerDraft] = useState<{ text: string; nonce: number; append?: boolean } | null>(null);
  const [showCopilot, setShowCopilot] = useState(false);
  const [scheduled, setScheduled] = useState<ScheduledMessageItem[]>([]);
  const canWrite = capabilities["chat.assume"] === true;
  const listRequest = useRef(0);
  const messageList = useRef<MessageListHandle>(null);

  // O painel do cliente lembra se ficou aberto (preferência só deste navegador).
  useEffect(() => {
    try {
      setShowPanel(window.localStorage.getItem(PANEL_KEY) === "1");
    } catch {
      // Sem armazenamento local: o painel começa fechado.
    }
  }, []);

  const togglePanel = () => {
    setShowPanel((current) => {
      try {
        window.localStorage.setItem(PANEL_KEY, current ? "0" : "1");
      } catch {
        // Preferência não salva; o painel ainda abre e fecha.
      }
      return !current;
    });
    setShowCopilot(false);
  };

  /** Abre o painel direito já na aba pedida (ex.: "Sugestões IA" pelo menu da conversa). */
  const openPanelTab = (next: CustomerPanelTab) => {
    setPanelTab(next);
    setShowPanel(true);
    try {
      window.localStorage.setItem(PANEL_KEY, "1");
    } catch {
      // Preferência não salva; o painel abre do mesmo jeito.
    }
  };

  const toggleCopilot = () => {
    setShowCopilot((current) => !current);
  };
  const closeCopilot = useCallback(() => setShowCopilot(false), []);

  const loadScheduled = useCallback(async (id: string) => {
    const response = await fetch(`/api/chat/conversations/${id}/scheduled`, { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const items = ((await response.json()) as { items: ScheduledMessageItem[] }).items;
    // Agendados de outra conversa (resposta atrasada depois de trocar) nunca entram na timeline aberta.
    if (selectedRef.current !== id) return;
    setScheduled(items);
  }, []);

  useEffect(() => {
    setScheduled([]);
  }, [selectedId]);

  useEffect(() => {
    if (selectedId) void loadScheduled(selectedId);
  }, [selectedId, loadScheduled, tick]);

  const cancelScheduled = async (scheduledId: string) => {
    const response = await fetch(`/api/chat/scheduled/${scheduledId}`, { method: "DELETE" }).catch(() => null);
    if (response?.ok) {
      setScheduled((current) => current.filter((item) => item.id !== scheduledId));
      toast.success("Envio agendado cancelado");
    } else {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      toast.error("Não foi possível cancelar", data?.error);
      if (selectedId) void loadScheduled(selectedId);
    }
  };

  useEffect(() => {
    setAlertsOn(alertsEnabled());
    fetch("/api/me/chat")
      .then(async (response) => {
        if (!response.ok) return;
        const me = (await response.json()) as { name: string; isAdmin: boolean; capabilities: Record<string, boolean>; regionFilter?: { stores: { code: string; name: string; state: string | null }[]; states: string[] } | null };
        setCapabilities(me.capabilities);
        setRegionFilter(me.regionFilter ?? null);
        setAgentName(me.name);
        setIsAdmin(me.isAdmin);
      })
      .catch((error) => console.error("[chat]", error));
    fetch("/api/chat/ai-mode", { cache: "no-store" })
      .then(async (response) => {
        if (response.ok) setSilentTriage(((await response.json()) as { mode?: string }).mode === "triage_only");
      })
      .catch((error) => console.error("[chat]", error));
    fetch("/api/chat/queues")
      .then(async (response) => {
        if (!response.ok) return;
        const queues = ((await response.json()) as { data: { id: string; name: string; members?: { userId: string; name: string; online?: boolean }[] }[] }).data;
        setQueueOptions(queues.map((queue) => ({ id: queue.id, name: queue.name })));
        // Atendentes = membros de todas as filas (sem repetir).
        const byId = new Map<string, Attendant>();
        for (const queue of queues) for (const member of queue.members ?? []) {
          const known = byId.get(member.userId);
          byId.set(member.userId, { id: member.userId, name: member.name, online: Boolean(member.online || known?.online) });
        }
        setAttendants([...byId.values()]);
      })
      .catch((error) => console.error("[chat]", error));
  }, []);

  useEffect(() => {
    setReplyTo(null);
    setSendError("");
    if (selectedId) {
      void fetch(`/api/chat/conversations/${selectedId}/read`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    }
  }, [selectedId]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Lista que está na tela (aba + busca + filtros). Mudou = volta para a 1ª página.
  const listKey = JSON.stringify([tab, debouncedSearch, queueId, priority, tab !== "mine" ? assigneeId : "", storeCode, uf]);
  const filtering = !loadingList && shownListKey !== listKey;
  const listUrl = useCallback((extra: Record<string, number>) => {
    const params = new URLSearchParams({ tab, channel });
    if (debouncedSearch) params.set("search", debouncedSearch);
    if (queueId) params.set("queueId", queueId);
    if (priority) params.set("priority", priority);
    // Na aba "Minhas" a própria aba já filtra pelo atendente logado.
    if (assigneeId && tab !== "mine") params.set("assigneeId", assigneeId);
    if (storeCode) params.set("store", storeCode);
    if (uf) params.set("uf", uf);
    for (const [key, value] of Object.entries(extra)) params.set(key, String(value));
    return `/api/chat/conversations?${params}`;
  }, [tab, channel, debouncedSearch, queueId, priority, assigneeId, storeCode, uf]);

  /**
   * 1ª página (filtro/busca novos) ou recarga em tempo real. Na recarga da mesma lista, repõe de uma vez tudo o que
   * já estava carregado (até 200): a conversa com mensagem nova sobe para o topo sem duplicar nem sumir das páginas seguintes.
   */
  const loadList = useCallback(async () => {
    const requestId = ++listRequest.current;
    // Nova consulta cancela a anterior: resposta de termo/filtro antigo nunca chega à tela.
    listAbort.current?.abort();
    const controller = new AbortController();
    listAbort.current = controller;
    const sameList = loadedList.current.key === listKey;
    const limit = sameList ? Math.min(LIST_MAX, Math.max(LIST_PAGE, loadedList.current.count)) : LIST_PAGE;
    try {
      const response = await fetch(listUrl({ limit }), { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { items: ConversationItem[]; hasMore?: boolean; counts: ChatCounts };
      if (requestId !== listRequest.current) return;
      const hasMore = data.hasMore ?? data.items.length >= limit;
      setItems((current) => {
        if (!sameList || !hasMore) return data.items;
        // Página extra que chegou durante a recarga (além do trecho recarregado) continua na tela.
        const fresh = new Set(data.items.map((item) => item.id));
        return [...data.items, ...current.slice(limit).filter((item) => !fresh.has(item.id))];
      });
      loadedList.current = { key: listKey, count: Math.max(data.items.length, sameList ? loadedList.current.count : 0) };
      setCounts(data.counts);
      setHasMore(hasMore);
      setMoreError(false);
      setListError(false);
      setSearchedTerm(debouncedSearch);
      setShownListKey(listKey);
    } catch (error) {
      if ((error as { name?: string })?.name === "AbortError") return;
      console.error("[chat] falha ao carregar conversas:", error);
      if (requestId === listRequest.current) {
        setListError(true);
        setSearchedTerm(debouncedSearch);
        setShownListKey(listKey);
      }
    } finally {
      if (requestId === listRequest.current) setLoadingList(false);
    }
  }, [listKey, listUrl, debouncedSearch]);

  /** Próxima página, a partir do que já está na tela; descartada se a busca/filtro mudou enquanto carregava. */
  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || !hasMore || loadedList.current.key !== listKey) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setMoreError(false);
    const key = listKey;
    try {
      const response = await fetch(listUrl({ cursor: loadedList.current.count, limit: LIST_PAGE }), { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { items: ConversationItem[]; hasMore?: boolean };
      if (loadedList.current.key !== key) return;
      setItems((current) => {
        const loaded = new Set(current.map((item) => item.id));
        return [...current, ...data.items.filter((item) => !loaded.has(item.id))];
      });
      loadedList.current = { key, count: loadedList.current.count + data.items.length };
      setHasMore(data.hasMore ?? data.items.length >= LIST_PAGE);
    } catch (error) {
      console.error("[chat] falha ao carregar mais conversas:", error);
      if (loadedList.current.key === key) setMoreError(true);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, listKey, listUrl]);

  useEffect(() => {
    void loadList();
  }, [loadList, tick]);

  // Detalhe que chega depois de trocar de conversa é descartado (nunca mostra dados do cliente anterior).
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const loadDetail = useCallback(async (id: string, signal?: AbortSignal) => {
    const response = await fetch(`/api/chat/conversations/${id}`, { cache: "no-store", signal });
    const data = response.ok ? ((await response.json()) as ConversationDetail) : null;
    if (signal?.aborted || selectedRef.current !== id) return;
    // Avisos e links antigos apontam para /chat: conversa do outro canal abre na tela dela.
    if (data?.channel && data.channel !== channel) {
      router.replace(`${BASE_PATH[data.channel]}?c=${id}`);
      return;
    }
    setDetail(data);
  }, [channel, router]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    // Trocou de conversa (ou chegou novo evento): a requisição anterior é cancelada e nunca chega à tela.
    const controller = new AbortController();
    void loadDetail(selectedId, controller.signal).catch((error) => {
      if ((error as { name?: string })?.name !== "AbortError") console.error("[chat]", error);
    });
    return () => controller.abort();
  }, [selectedId, loadDetail, tick]);

  const select = (id: string | null) => {
    window.history.pushState(null, "", id ? `${BASE_PATH[channel]}?c=${id}` : BASE_PATH[channel]);
  };

  const toggleAlerts = async () => {
    if (alertsOn) {
      disableAlerts();
      setAlertsOn(false);
    } else {
      await enableAlerts();
      setAlertsOn(true);
    }
  };

  const postMessage = async (body: Record<string, unknown>, target = selectedId) => {
    // A sincronização espera o envio terminar para não trazer a mensagem antes da resposta do POST.
    const list = messageList.current;
    list?.holdRefresh();
    try {
      const response = await fetch(`/api/chat/conversations/${target}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as (ChatMessageItem & { error?: string; openConversationId?: string }) | null;
      // Encerrada, mas o cliente já voltou a falar em outra conversa: leva para ela.
      if (!response.ok && data?.openConversationId && window.location.search.includes(`c=${target}`)) {
        toast.error("Mensagem não enviada", data.error);
        select(data.openConversationId);
      }
      if (!response.ok) throw new Error(data?.error ?? "Não foi possível enviar a mensagem.");
      return data as ChatMessageItem;
    } finally {
      list?.releaseRefresh();
    }
  };

  /** Sobe a conversa na hora; o recarregamento da lista confirma a ordem do servidor. */
  const bumpToTop = (id: string, at: string) => {
    setItems((current) => {
      const item = current.find((entry) => entry.id === id);
      return item ? [{ ...item, lastMessageAt: at }, ...current.filter((entry) => entry.id !== id)] : current;
    });
  };

  const handleSend = async ({ text, internal, replyTo: quoted }: ComposerSend) => {
    const temporaryId = `temp-${Date.now()}`;
    // Conversa de origem: se a tela trocar durante o envio, a resposta não entra na timeline de outro cliente.
    const origin = selectedId;
    setSendError("");
    messageList.current?.add({
      id: temporaryId,
      author: "agent",
      authorName: null,
      text,
      delivery: internal ? null : "sending",
      failureReason: null,
      internal,
      replyTo: quoted && !internal ? { author: quoted.authorName ?? "Cliente", text: quoted.text, messageId: quoted.id } : null,
      createdAt: new Date().toISOString(),
      attachment: null,
    }, origin);
    if (!internal && origin) bumpToTop(origin, new Date().toISOString());
    try {
      const saved = await postMessage({ text, internal, replyToId: internal ? undefined : quoted?.id }, origin);
      messageList.current?.replace(temporaryId, saved, origin);
      setReplyTo(null);
      void loadList();
      if (origin) void loadDetail(origin);
      if (saved.delivery === "failed") {
        setSendError(saved.failureReason ?? "Falha no envio.");
        return false;
      }
      return true;
    } catch (error) {
      messageList.current?.remove(temporaryId, origin);
      setSendError(error instanceof Error ? error.message : "Não foi possível enviar a mensagem.");
      return false;
    }
  };

  const uploadAttachment = (file: File) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const request = new XMLHttpRequest();
      const form = new FormData();
      form.append("file", file);
      request.open("POST", "/api/chat/media");
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) setUploadProgress(Math.round((event.loaded / event.total) * 100));
      };
      request.onload = () => {
        const data = (() => {
          try {
            return JSON.parse(request.responseText) as Record<string, unknown>;
          } catch {
            return {};
          }
        })();
        if (request.status === 201) resolve(data);
        else reject(new Error(typeof data.error === "string" ? data.error : "Não foi possível enviar o arquivo."));
      };
      request.onerror = () => reject(new Error("Falha de conexão ao enviar o arquivo."));
      request.send(form);
    });

  const handleAttach = async (file: File, caption: string) => {
    const temporaryId = `temp-${Date.now()}`;
    const localUrl = URL.createObjectURL(file);
    const kind = file.type.startsWith("audio/") ? "audio" : file.type === "video/mp4" ? "video" : file.type === "image/jpeg" || file.type === "image/png" ? "image" : "document";
    const origin = selectedId;
    setSendError("");
    setUploadProgress(0);
    messageList.current?.add({
      id: temporaryId,
      author: "agent",
      authorName: null,
      text: caption,
      delivery: "sending",
      failureReason: null,
      internal: false,
      replyTo: null,
      createdAt: new Date().toISOString(),
      attachment: { kind, name: file.name, mime: file.type, size: file.size, localUrl },
    }, origin);
    try {
      const attachment = await uploadAttachment(file);
      const saved = await postMessage({ text: caption, attachment, replyToId: replyTo?.id }, origin);
      messageList.current?.replace(temporaryId, saved, origin);
      setReplyTo(null);
      void loadList();
      if (origin) void loadDetail(origin);
      if (saved.delivery === "failed") {
        setSendError(saved.failureReason ?? "Falha no envio.");
        return false;
      }
      return true;
    } catch (error) {
      messageList.current?.remove(temporaryId, origin);
      setSendError(error instanceof Error ? error.message : "Não foi possível enviar o arquivo.");
      return false;
    } finally {
      setUploadProgress(null);
      URL.revokeObjectURL(localUrl);
    }
  };

  const handleTemplate = async (template: TemplateChoice) => {
    setSendError("");
    try {
      await postMessage({ template });
      messageList.current?.refresh();
      void loadList();
      if (selectedId) void loadDetail(selectedId);
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Não foi possível enviar o modelo.");
    }
  };

  const refreshOpen = () => {
    void loadList();
    if (selectedId) void loadDetail(selectedId);
    messageList.current?.refresh();
  };

  const conversationAction = async (path: string, init?: RequestInit, id = selectedId, successTitle?: string) => {
    setSendError("");
    const response = await fetch(`/api/chat/conversations/${id}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, ...init }).catch(() => null);
    const data = (await response?.json().catch(() => null)) as { error?: string; openConversationId?: string } | null;
    if (response?.ok) {
      refreshOpen();
      if (successTitle) toast.success(successTitle);
    } else {
      const message = data?.error ?? "Não foi possível concluir a ação.";
      // Ação pelo clique direito: a conversa pode não estar aberta, então o erro vai em aviso.
      if (successTitle) toast.error("Ação não concluída", message);
      else setSendError(message);
      if (data?.openConversationId) select(data.openConversationId);
    }
  };

  const updateConversation = (body: Record<string, unknown>) => conversationAction("", { method: "PATCH", body: JSON.stringify(body) });

  const toggleBlock = async (phone: string, blocked: boolean) => {
    const response = await fetch(blocked ? `/api/chat/blocked?phone=${encodeURIComponent(phone)}` : "/api/chat/blocked", {
      method: blocked ? "DELETE" : "POST",
      headers: { "Content-Type": "application/json" },
      ...(blocked ? {} : { body: JSON.stringify({ phone }) }),
    }).catch(() => null);
    if (response?.ok) refreshOpen();
    else setSendError("Não foi possível alterar o bloqueio.");
  };

  /**
   * Exclusão com prazo para desfazer: some da lista na hora e só vai ao servidor quando o aviso expira.
   * Fechar a aba no meio do prazo conclui a exclusão (keepalive), para não ficar meio apagada.
   */
  const handleDeleteConfirmed = (id: string, reason: DeleteReason) => {
    setDeleteTarget(null);
    const wasOpen = selectedId === id;
    setHiddenIds((current) => new Set(current).add(id));
    if (wasOpen) select(null);
    const unhide = () => setHiddenIds((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    const commit = async () => {
      if (!pendingDeletes.current.delete(id)) return;
      const error = await deleteConversation(id, reason);
      if (error) {
        unhide();
        toast.error("Conversa não excluída", error);
        return;
      }
      setItems((current) => current.filter((item) => item.id !== id));
      unhide();
      void loadList();
    };
    pendingDeletes.current.set(id, reason);
    toast.withAction("Conversa excluída", "A conversa e o histórico serão removidos.", {
      label: "Desfazer",
      duration: UNDO_DELETE_MS,
      onAction: () => {
        pendingDeletes.current.delete(id);
        unhide();
        if (wasOpen) select(id);
        toast.success("Exclusão cancelada");
      },
      onExpire: () => void commit(),
    });
  };

  // Aba fechada ou recarregada com exclusão pendente: conclui agora.
  useEffect(() => {
    const flush = () => {
      for (const [id, reason] of pendingDeletes.current) void deleteConversation(id, reason);
      pendingDeletes.current.clear();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  // Abre na hora com o que a lista já tem (cabeçalho + mensagens em paralelo); o detalhe completo (bloqueio,
  // campanhas, atendimentos anteriores) completa quando chegar, sem segurar a conversa.
  const listedOpen = selectedId ? items.find((item) => item.id === selectedId) ?? null : null;
  const open: (ConversationItem & Partial<ConversationDetail>) | null = selectedId ? (detail?.id === selectedId ? detail : listedOpen) : null;

  // Mensagem que chega na conversa aberta já foi vista; depende do horário para respeitar "Marcar como não lida".
  const openHasUnread = !!open?.unreadCount;
  const openLastMessageAt = open?.lastMessageAt;
  useEffect(() => {
    if (!selectedId || !openHasUnread || document.hidden) return;
    void fetch(`/api/chat/conversations/${selectedId}/read`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, openLastMessageAt]);
  const waiting = open?.status === "waiting" ? waitingLabel(open.waitingSince).text : "";
  const lastContact = open?.lastMessageAt ? `último contato: ${relativeTime(open.lastMessageAt).toLowerCase()}` : "";
  const headerInfo = open
    ? [instagram ? open.handle && `@${open.handle}` : phoneDisplay.show(open.phone), STATUS_LABELS[open.status], open.assignee?.name, open.queue?.name, waiting ? `esperando há ${waiting}` : lastContact].filter(Boolean).join(" · ")
    : "";
  /** Gerente marca o atendimento como exemplo (anonimizado) para a IA conduzir conversas parecidas. */
  const saveGoldConversation = async (conversationId: string) => {
    try {
      const response = await fetch(`/api/chat/conversations/${conversationId}/padrao-ouro`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) toast.success("Atendimento salvo como padrão ouro", "A IA vai usar esta condução como referência em conversas parecidas.");
      else toast.error("Não foi possível salvar o atendimento", data.error);
    } catch {
      toast.error("Não foi possível salvar o atendimento", "Verifique a conexão e tente novamente.");
    }
  };
  /**
   * Ações da conversa: as mesmas nos 3 pontinhos e no clique direito da lista.
   * `blocked` só vem com o detalhe carregado; até lá a opção de bloqueio fica oculta.
   */
  const conversationMenu = (conversation: ConversationItem & { blocked?: boolean }, fromList = false): FloatingMenuItem[] => {
    // As ações só rodam no clique do item, nunca durante a renderização.
    // eslint-disable-next-line react-hooks/refs
    const run = (path: string, success: string, init?: RequestInit) => void conversationAction(path, init, conversation.id, fromList ? success : undefined);
    return [
      { label: "Assumir atendimento", icon: <Hand className="h-4 w-4" />, onSelect: () => run("/assume", "Atendimento assumido"), hidden: !canWrite || !!conversation.closedAt || !!conversation.assignee },
      { label: "Ver dados do cliente", icon: <UserRound className="h-4 w-4" />, onSelect: () => setShowDetails(true) },
      { label: "Sugestões de venda (IA)", icon: <ShoppingBag className="h-4 w-4" />, onSelect: () => openPanelTab("ia") },
      { label: "Resumir atendimento (IA)", icon: <Sparkles className="h-4 w-4" />, onSelect: () => setSummaryTarget({ id: conversation.id, name: conversation.name }) },
      // eslint-disable-next-line react-hooks/refs
      { label: "Salvar como atendimento padrão ouro", icon: <Award className="h-4 w-4" />, onSelect: () => void saveGoldConversation(conversation.id), hidden: !capabilities["chat.queues"] },
      { label: "Agendar retorno", icon: <CalendarClock className="h-4 w-4" />, onSelect: () => setShowFollowUp(true), hidden: !canWrite },
      { label: "Criar oportunidade", icon: <Target className="h-4 w-4" />, href: `/?oportunidade=${encodeURIComponent(conversation.contactId)}&contato=${encodeURIComponent(conversation.name)}`, hidden: !canWrite },
      { label: "Devolver para a IA", icon: <Bot className="h-4 w-4" />, onSelect: () => run("/ai-resume", "Conversa devolvida para a IA"), hidden: instagram || !canWrite || !!conversation.closedAt || (!conversation.assignee && conversation.status !== "in_progress" && conversation.status !== "waiting") },
      { label: "Transferir conversa", icon: <ArrowRightLeft className="h-4 w-4" />, onSelect: () => setShowTransfer(true), hidden: !capabilities["chat.transfer"] || !!conversation.closedAt },
      { label: "Marcar como não lida", icon: <Mail className="h-4 w-4" />, onSelect: () => run("/read", "Marcada como não lida", { body: JSON.stringify({ unread: true }) }), hidden: !!conversation.closedAt },
      { label: "Finalizar atendimento", icon: <CheckCircle2 className="h-4 w-4" />, onSelect: () => setCloseTarget({ id: conversation.id, name: displayName(phoneDisplay.name(conversation.name)) }), hidden: !capabilities["chat.close"] || !!conversation.closedAt },
      { label: "Reabrir atendimento", icon: <RotateCcw className="h-4 w-4" />, onSelect: () => run("/reopen", "Atendimento reaberto"), hidden: !capabilities["chat.reopen"] || !canWrite || !conversation.closedAt },
      {
        label: conversation.blocked ? "Desbloquear contato" : "Bloquear contato",
        icon: <Ban className="h-4 w-4" />,
        // eslint-disable-next-line react-hooks/refs
        onSelect: () => void toggleBlock(conversation.phone, !!conversation.blocked),
        danger: true,
        hidden: !capabilities["chat.queues"] || conversation.blocked === undefined,
      },
      { label: "Excluir conversa", icon: <Trash2 className="h-4 w-4" />, onSelect: () => setDeleteTarget({ id: conversation.id, name: conversation.name, campaign: conversation.campaign?.name ?? null }), danger: true, hidden: !isAdmin },
    ];
  };
  const menuItems: FloatingMenuItem[] = open ? conversationMenu(open) : [];
  // Clique direito na lista: abre a conversa alvo (as janelas de transferir/dados usam a conversa aberta).
  const contextItem = contextMenu ? items.find((item) => item.id === contextMenu.id) : undefined;
  const contextMenuItems = contextItem ? conversationMenu(detail?.id === contextItem.id ? detail : contextItem, true) : [];

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <div className="relative flex min-h-0 w-full flex-1 overflow-hidden border-t border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#07194f]">
        <div className={`flex min-h-0 flex-col border-r border-slate-200/80 dark:border-slate-800 ${selectedId ? "hidden md:flex" : "flex"} w-full md:w-[320px] md:shrink-0 lg:w-[340px] 2xl:w-[360px] laptop:w-[300px]`}>
          <ConversationList
            items={hiddenIds.size ? items.filter((item) => !hiddenIds.has(item.id)) : items}
            counts={counts}
            tab={tab}
            onTab={setTab}
            search={search}
            onSearch={setSearch}
            queueId={queueId}
            onQueue={setQueueId}
            priority={priority}
            onPriority={setPriority}
            queues={queueOptions}
            assigneeId={assigneeId}
            onAssignee={setAssigneeId}
            attendants={attendants}
            showAttendantFilter={isAdmin || capabilities["chat.viewAll"] === true}
            regionFilter={regionFilter}
            storeCode={storeCode}
            onStore={setStoreCode}
            uf={uf}
            onUf={setUf}
            silentTriage={silentTriage}
            loading={loadingList}
            searching={!loadingList && search.trim() !== searchedTerm}
            filtering={filtering}
            onRetry={() => void loadList()}
            error={listError}
            selectedId={selectedId}
            onSelect={select}
            onDelete={isAdmin ? (item) => setDeleteTarget({ id: item.id, name: item.name, campaign: item.campaign?.name ?? null }) : undefined}
            onContextMenu={(item, point) => {
              if (selectedId !== item.id) select(item.id);
              setContextMenu({ id: item.id, ...point });
            }}
            onEndReached={() => void loadMore()}
            hasMore={hasMore}
            // No Instagram só o cliente começa a conversa: não há "Nova" nem busca nos contatos.
            onSearchContacts={instagram ? undefined : (term) => { setNewSearch(term); setShowNew(true); }}
            loadingMore={loadingMore}
            moreError={moreError}
            actions={(
              <>
                {canWrite && !instagram && (
                  <button type="button" onClick={() => { setNewSearch(""); setShowNew(true); }} title="Nova conversa" className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#C4D600] px-2.5 text-xs font-semibold text-[#051647] shadow-xs transition-opacity hover:opacity-90">
                    <MessageSquarePlus className="h-4 w-4" />
                    Nova
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void toggleAlerts()}
                  title={alertsOn ? "Desligar som" : "Ligar som"}
                  aria-label={alertsOn ? "Desligar som" : "Ligar som"}
                  className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {alertsOn ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
                </button>
              </>
            )}
          />
        </div>

        <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${selectedId ? "flex" : "hidden md:flex"}`}>
          {open ? (
            <>
              <div className="flex min-h-14 shrink-0 items-center gap-2 border-b sm:gap-3 border-slate-200/80 bg-white px-3 py-2 xl:px-4 compact:py-1.5 dark:border-slate-800 dark:bg-[#07194f]">
                <button type="button" onClick={() => select(null)} aria-label="Voltar" className="md:hidden cursor-pointer rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="relative shrink-0">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#051647] text-sm font-bold text-white dark:bg-[#C4D600] dark:text-[#051647]">
                    <ContactAvatar url={open.avatarUrl}>{initials(open.name)}</ContactAvatar>
                  </div>
                  {open.windowOpen && !open.closedAt && (
                    <span title="Janela de 24h aberta" className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-[#C4D600] ring-2 ring-white dark:ring-[#07194f]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  {/* Celular: o nome fica na linha toda e as etiquetas (nível, indicação, prioridade) descem de linha, sem passar por cima dos botões. */}
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 sm:flex-nowrap">
                    <h3 title={phoneDisplay.name(open.name)} className="min-w-0 max-w-full truncate text-sm font-semibold text-slate-900 max-sm:basis-full dark:text-white">{displayName(phoneDisplay.name(open.name))}</h3>
                    <ChatTierBadge tier={open.tier ?? null} />
                    <ReferralBadge key={`${open.contactId}-ref`} contactId={open.contactId} />
                    <PriorityPill key={`${open.id}-priority`} priority={open.priority} onChange={canWrite && !open.closedAt ? (value) => void updateConversation({ priority: value }) : undefined} />
                  </div>
                  <p title={headerInfo} className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">{headerInfo}</p>
                </div>
                {/* Celular: Transferir e Finalizar ficam só no menu (⋮), que já tem os dois, para sobrar espaço ao nome. */}
                <div className="flex shrink-0 items-center gap-0.5 sm:gap-1 max-sm:[&>[data-desktop-only]]:hidden">
                  {capabilities["chat.vmset"] && (
                  <button
                    type="button"
                    onClick={toggleCopilot}
                    title={showCopilot ? "Fechar Copiloto VMSet" : "Consultar VMSet: faturas, estoque, compras e receitas"}
                    aria-label="Consultar VMSet"
                    aria-pressed={showCopilot}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${showCopilot ? "bg-[#002187] text-white dark:bg-[#C4D600] dark:text-[#051647]" : "bg-[#C4D600] text-[#051647] hover:bg-[#b3c400]"}`}
                  >
                    <Database className="h-4 w-4" />
                    <span className="hidden lg:inline">Consultar VMSet</span>
                  </button>
                  )}
                  {capabilities["chat.transfer"] && !open.closedAt && (
                    <button
                      type="button"
                      data-desktop-only
                      onClick={() => setShowTransfer(true)}
                      title="Transferir conversa"
                      aria-label="Transferir conversa"
                      className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10"
                    >
                      <ArrowRightLeft className="h-[18px] w-[18px]" />
                    </button>
                  )}
                  {capabilities["chat.close"] && !open.closedAt && (
                    <button
                      type="button"
                      data-desktop-only
                      onClick={() => setCloseTarget({ id: open.id, name: displayName(phoneDisplay.name(open.name)) })}
                      title="Finalizar atendimento"
                      aria-label="Finalizar atendimento"
                      className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors hover:bg-emerald-50 hover:text-emerald-600 dark:text-slate-400 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-300"
                    >
                      <CheckCircle2 className="h-[18px] w-[18px]" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={togglePanel}
                    title={showPanel ? "Fechar painel do cliente" : "Painel do cliente: dados, VMSet, campanha, retornos e sugestões da IA"}
                    aria-label="Painel do cliente"
                    aria-pressed={showPanel}
                    className={`grid h-9 w-9 cursor-pointer place-items-center rounded-lg transition-colors ${showPanel ? "bg-[#002187]/10 text-[#002187] dark:bg-[#C4D600]/15 dark:text-[#C4D600]" : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10"}`}
                  >
                    <PanelRight className="h-5 w-5" />
                  </button>
                  <FloatingMenu
                    key={`${open.id}-menu`}
                    label="Ações da conversa"
                    widthClassName="w-60"
                    triggerClassName="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10"
                    trigger={<MoreVertical className="h-5 w-5" />}
                    items={menuItems}
                  />
                </div>
              </div>
              <HandoffBriefCard key={`${open.id}-brief`} conversationId={open.id} tick={tick} />
              {/* Chaves únicas por irmão: chave repetida (lista e composer com o mesmo id) deixava o React manter a
                  timeline da conversa anterior montada ao trocar rápido, empilhando balões e duas rolagens. */}
              <MessageList
                key={`${open.id}-messages`}
                conversationId={open.id}
                tick={tick}
                onReply={canWrite ? setReplyTo : undefined}
                listRef={messageList}
                scheduled={scheduled}
                onCancelScheduled={canWrite ? (scheduledId) => void cancelScheduled(scheduledId) : undefined}
              />
              <FinancialApprovalCard key={`${open.id}-approval`} conversationId={open.id} tick={tick} canWrite={canWrite && !open.closedAt} onChanged={refreshOpen} />
              <Composer
                key={`${open.id}-composer`}
                conversation={open}
                agentName={agentName}
                canWrite={canWrite}
                canReopen={capabilities["chat.reopen"] === true}
                replyTo={replyTo}
                onCancelReply={() => setReplyTo(null)}
                onSend={handleSend}
                onTemplate={handleTemplate}
                onAttach={handleAttach}
                onError={setSendError}
                uploadProgress={uploadProgress}
                error={sendError}
                draft={composerDraft}
                onScheduled={() => {
                  toast.success("Mensagem agendada");
                  void loadScheduled(open.id);
                }}
              />
            </>
          ) : selectedId ? (
            <div className="flex flex-1 items-center justify-center"><LoadingSpinner label="Abrindo conversa..." size={32} /></div>
          ) : (
            <div className="hidden flex-1 flex-col items-center justify-center gap-4 md:flex">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#C4D600]/25">
  <MessageSquare className="h-10 w-10 text-[#051647] dark:text-[#C4D600]" />
              </div>
              <div className="text-center">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{instagram ? "Seus directs do Instagram" : "Suas conversas do WhatsApp"}</h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Selecione uma conversa na lista à esquerda para iniciar o atendimento</p>
              </div>
            </div>
          )}
        </div>

        {showPanel && open && (
          <CustomerPanel
            key={`${open.id}-panel`}
            conversationId={open.id}
            canWrite={canWrite}
            refreshKey={followUpKey}
            onNewFollowUp={() => setShowFollowUp(true)}
            onChanged={() => void loadList()}
            onClose={togglePanel}
            tab={panelTab}
            onTab={setPanelTab}
            campaign={open.campaign?.name ?? null}
            onOpenVmset={capabilities["chat.vmset"] ? () => setShowCopilot(true) : undefined}
            aiSlot={(
              <AiProductSuggestions
                key={`${open.id}-ia`}
                conversationId={open.id}
                autoLoad
                onUsePitch={canWrite && !open.closedAt ? (text) => setComposerDraft({ text, nonce: Date.now() }) : undefined}
              />
            )}
          />
        )}

        {open && capabilities["chat.vmset"] && (
          <VmsetCopilotPanel
            key={`${open.id}-copilot`}
            isOpen={showCopilot}
            conversationId={open.id}
            tick={tick}
            canInsert={canWrite && !open.closedAt}
            onInsert={(text) => setComposerDraft({ text, nonce: Date.now(), append: true })}
            onClose={closeCopilot}
          />
        )}

        {summaryTarget && (
          <AiSummaryDialog conversationId={summaryTarget.id} customerName={summaryTarget.name} onClose={() => setSummaryTarget(null)} />
        )}

        {showFollowUp && open && (
          <FollowUpDialog
            conversationId={open.id}
            customerName={open.name}
            onClose={() => setShowFollowUp(false)}
            onSaved={() => {
              setShowFollowUp(false);
              setFollowUpKey((value) => value + 1);
              toast.success("Retorno agendado", "Você recebe um aviso na hora marcada.");
              void loadList();
            }}
          />
        )}

        {showDetails && open && detail?.id === open.id && (
          <ContactDetailsDialog
            key={`${open.id}-details`}
            conversation={detail}
            canWrite={canWrite}
            onClose={() => setShowDetails(false)}
            onTagsChange={(tags) => void updateConversation({ tags })}
            onOpenConversation={(id) => { setShowDetails(false); select(id); }}
            onSaved={refreshOpen}
          />
        )}

        {showTransfer && open && (
          <TransferDialog conversationId={open.id} currentQueueId={open.queue?.id ?? null} onClose={() => setShowTransfer(false)} onDone={() => { setShowTransfer(false); refreshOpen(); }} />
        )}

        {closeTarget && (
          <CloseConversationDialog
            key={closeTarget.id}
            conversationId={closeTarget.id}
            name={closeTarget.name}
            onClose={() => setCloseTarget(null)}
            onConfirm={async (sendNps) => {
              await conversationAction("/close", { body: JSON.stringify({ sendNps }) }, closeTarget.id, sendNps ? "Atendimento finalizado" : "Atendimento finalizado sem NPS");
              setCloseTarget(null);
            }}
          />
        )}

        {deleteTarget && (
          <DeleteConversationDialog conversation={deleteTarget} onClose={() => setDeleteTarget(null)} onConfirm={handleDeleteConfirmed} />
        )}

        {showNew && (
          <NewConversationDialog initialSearch={newSearch} onClose={() => setShowNew(false)} onOpened={(id) => { setShowNew(false); setTab("mine"); select(id); void loadList(); }} />
        )}
        {contextMenu && contextItem && (
          <ContextMenu
            key={`${contextMenu.id}-${contextMenu.x}-${contextMenu.y}`}
            label={`Ações da conversa com ${contextItem.name}`}
            widthClassName="w-60"
            point={contextMenu}
            items={contextMenuItems}
            onClose={() => setContextMenu(null)}
          />
        )}
      </div>
    </div>
  );
}

export function ChatWorkspace({ channel }: { channel: WorkspaceChannel }) {
  return (
    <Suspense fallback={<div className="flex h-full items-center justify-center"><LoadingSpinner label="Carregando..." size={32} /></div>}>
      <Workspace channel={channel} />
    </Suspense>
  );
}
