"use client";

import { useCallback, useEffect, useState } from "react";
import { LogOut, QrCode, RefreshCw } from "lucide-react";
import { WhatsAppIcon } from "@/components/WhatsAppIcon";

type Connection = { state?: string; number?: string | null; verifiedName?: string | null; error?: string };

const STATE_LABEL: Record<string, string> = { open: "Conectado", connecting: "Aguardando leitura do QR Code", close: "Desconectado" };

function formatPhone(value?: string | null) {
  if (!value) return "—";
  const digits = value.replace(/\D/g, "");
  const match = /^55(\d{2})(9?\d{4})(\d{4})$/.exec(digits);
  return match ? `+55 (${match[1]}) ${match[2]}-${match[3]}` : value;
}

/** Conexão do WhatsApp via Evolution: status do número e pareamento por QR Code. */
export function WhatsAppSettings() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [loading, setLoading] = useState(true);
  const [qrcode, setQrcode] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch("/api/whatsapp/connection", { cache: "no-store" });
      const data = (await response.json().catch(() => ({ error: "Falha ao consultar a conexão." }))) as Connection;
      setConnection(data);
      if (data.state === "open") {
        setQrcode(null);
        setPairingCode(null);
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Enquanto o QR Code está na tela, confere a cada 4s se o celular já leu.
  useEffect(() => {
    if (!qrcode) return;
    const timer = window.setInterval(() => void load(true), 4000);
    return () => window.clearInterval(timer);
  }, [qrcode, load]);

  async function connect() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/whatsapp/connection", { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as { qrcode?: string | null; pairingCode?: string | null; error?: string };
      if (!response.ok) throw new Error(data.error ?? "Falha ao gerar o QR Code.");
      setQrcode(data.qrcode ?? null);
      setPairingCode(data.pairingCode ?? null);
      if (!data.qrcode) await load(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Falha ao gerar o QR Code.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!window.confirm("Desconectar o WhatsApp do CRM? As conversas param de chegar até um novo pareamento.")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/whatsapp/connection", { method: "DELETE" });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "Falha ao desconectar.");
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Falha ao desconectar.");
    } finally {
      setBusy(false);
    }
  }

  const connected = connection?.state === "open";
  const stateLabel = loading ? "Verificando..." : STATE_LABEL[connection?.state ?? ""] ?? "Desconectado";
  const items = [
    { label: "Número", value: formatPhone(connection?.number) },
    { label: "Nome do perfil", value: connection?.verifiedName ?? "—" },
  ];

  return (
    <section className="av-card p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-av-acento-ghost text-av-acento"><WhatsAppIcon className="h-4 w-4" /></span>
          <div>
            <h2 className="text-[15px] font-semibold text-av-ink">WhatsApp</h2>
            <p className="mt-0.5 text-[12.5px] text-av-faint">Número conectado ao CRM pela Evolution para atender e enviar mensagens.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`mono inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-[12px] font-medium ${connected ? "bg-av-positive-ghost text-av-positive" : "bg-av-caution-ghost text-av-caution"}`}>
            <i className={connected ? "av-live-dot" : "h-[7px] w-[7px] rounded-full bg-current"} />
            {stateLabel}
          </span>
          <button type="button" onClick={() => void load()} disabled={loading} title="Atualizar" className="topbar-icon-button disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <div key={item.label} className="rounded-[10px] border border-av-line bg-av-sunken p-3">
            <p className="mono text-[10.5px] font-semibold uppercase tracking-[0.1em] text-av-faint">{item.label}</p>
            <p className="mt-1 truncate text-[14px] font-semibold text-av-ink">{item.value}</p>
          </div>
        ))}
      </div>

      {qrcode && !connected && (
        <div className="mt-4 flex flex-wrap items-center gap-5 rounded-[12px] border border-av-line bg-av-sunken p-4">
          <img src={qrcode} alt="QR Code para conectar o WhatsApp" className="h-52 w-52 rounded-[10px] bg-white p-2" />
          <div className="max-w-sm space-y-2 text-[13px] text-av-muted">
            <p className="font-semibold text-av-ink">Leia o QR Code com o celular do número da empresa</p>
            <p>No WhatsApp, abra <b>Configurações › Aparelhos conectados › Conectar aparelho</b> e aponte para o código.</p>
            {pairingCode && <p>Ou use o código de pareamento: <span className="mono font-semibold text-av-ink">{pairingCode}</span></p>}
            <p className="text-[12px] text-av-faint">O código expira em alguns segundos; gere outro se necessário.</p>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {!connected && (
          <button type="button" onClick={() => void connect()} disabled={busy || loading} className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-av-acento px-4 text-[13.5px] font-medium text-av-on-acento transition hover:shadow-[0_6px_18px_-6px_var(--av-acento)] disabled:opacity-60 cursor-pointer">
            <QrCode className="h-4 w-4" /> {qrcode ? "Gerar novo QR Code" : "Conectar WhatsApp"}
          </button>
        )}
        {connected && (
          <button type="button" onClick={() => void disconnect()} disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-av-critical-ghost px-4 text-[13.5px] font-medium text-av-critical disabled:opacity-60 cursor-pointer">
            <LogOut className="h-4 w-4" /> Desconectar
          </button>
        )}
      </div>

      {(error || connection?.error) && <p role="alert" className="mt-3 text-[12.5px] text-av-critical">{error || connection?.error}</p>}
    </section>
  );
}
