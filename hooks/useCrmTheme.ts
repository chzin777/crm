"use client";
import { useEffect, useState } from "react";

const STORAGE_KEY = "avodah-crm-theme";

function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
}

/**
 * Tema claro/escuro. Vários componentes usam o hook ao mesmo tempo (shell, gráficos),
 * então todos observam a classe do <html> em vez de guardar um estado isolado.
 */
export function useCrmTheme() {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(STORAGE_KEY);
    } catch { /* armazenamento indisponível */ }
    if (stored === "dark" || stored === "light") applyTheme(stored === "dark");
    else if (!document.documentElement.classList.contains("dark") && window.matchMedia("(prefers-color-scheme: dark)").matches) applyTheme(true);

    const sync = () => setIsDark(document.documentElement.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  const toggleTheme = () => {
    const next = !document.documentElement.classList.contains("dark");
    applyTheme(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? "dark" : "light");
    } catch { /* armazenamento indisponível */ }
  };

  return { isDark, toggleTheme };
}
