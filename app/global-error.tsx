"use client";

import { useEffect, useState } from "react";

const RELOAD_KEY = "crm:global-error-reload";

/**
 * Erro fora das páginas (ex.: navegação logo depois de um deploy, com a aba ainda na versão anterior). Recarrega a
 * página sozinho uma vez (no máximo a cada 30 s, para não entrar em laço); se voltar a falhar, mostra o botão.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    console.error("[crm] erro global:", error);
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
      if (Date.now() - last > 30_000) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        // eslint-disable-next-line react-hooks/set-state-in-effect -- mostra "Recarregando" antes do reload
        setReloading(true);
        window.location.reload();
      }
    } catch {
      /* sem sessionStorage: fica o botão */
    }
  }, [error]);

  return (
    <html lang="pt-BR">
      <body style={{ margin: 0, minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f5f7fb", fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif", color: "#051647", padding: 24, boxSizing: "border-box" }}>
        <main style={{ maxWidth: 360, width: "100%", textAlign: "center", overflowWrap: "break-word" }}>
          <h1 style={{ fontSize: 18, fontWeight: 700, margin: "0 0 8px" }}>{reloading ? "Atualizando o CRM..." : "Não foi possível abrir esta tela"}</h1>
          <p style={{ fontSize: 14, color: "#475569", margin: "0 0 20px" }}>
            {reloading ? "Uma nova versão acabou de ser publicada. Carregando de novo." : "Toque em recarregar para tentar de novo."}
          </p>
          {!reloading && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ cursor: "pointer", border: 0, borderRadius: 10, background: "#051647", color: "#fff", fontWeight: 600, fontSize: 14, padding: "12px 20px", minHeight: 44 }}
            >
              Recarregar
            </button>
          )}
        </main>
      </body>
    </html>
  );
}
