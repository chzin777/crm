"use client";
import { useEffect } from "react";

/**
 * O CRM roda só no tema claro: ignora preferência escura do sistema/navegador e apaga escolha antiga de tema escuro.
 * `isDark` fica sempre falso e `toggleTheme` não faz nada (mantidos para quem ainda os lê).
 */
export function useCrmTheme() {
  useEffect(() => {
    document.documentElement.classList.remove("dark");
    try {
      window.localStorage.removeItem("crm-theme");
    } catch {
      // Armazenamento bloqueado: nada a limpar.
    }
  }, []);

  const toggleTheme = () => {};

  return { isDark: false as boolean, toggleTheme };
}
