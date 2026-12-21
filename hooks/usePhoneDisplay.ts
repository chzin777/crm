"use client";
import { useCallback } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { formatPhone, isInstagramAddress, maskPhone } from "@/lib/chat/phone";

/**
 * Telefone do cliente conforme a permissão "Ver número completo do cliente" (contatos.verTelefone):
 * com ela, o número formatado; sem ela (ou enquanto carrega), só os 4 últimos dígitos.
 */
export function usePhoneDisplay() {
  const { can, isLoading } = usePermissions();
  const canSeeFull = !isLoading && can("contatos.verTelefone");
  const show = useCallback(
    (phone: string | null | undefined, format: (value: string) => string = formatPhone) => (phone && !isInstagramAddress(phone) ? (canSeeFull ? format(phone) : maskPhone(phone)) : ""),
    [canSeeFull],
  );
  /** Nome que é só o número (contato sem nome no WhatsApp vira "(62) 99999-9999"): oculto do mesmo jeito. */
  const name = useCallback(
    (value: string | null | undefined) => {
      const text = value ?? "";
      return canSeeFull || /\p{L}/u.test(text) || text.replace(/\D/g, "").length < 8 ? text : maskPhone(text);
    },
    [canSeeFull],
  );
  return { canSeeFull, show, name };
}
