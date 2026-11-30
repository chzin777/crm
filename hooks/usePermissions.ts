"use client";
import { useEffect, useState } from "react";
import type { ModuleAccess } from "@/lib/permissions";

/** Telas (modules) e ações do cargo (`recurso.acao`, ex.: "brasil_points.lancar"), já resolvidas no servidor. */
type Access = { modules: ModuleAccess; permissions: Record<string, boolean> };
type PermissionsState = { isLoading: boolean; modules: ModuleAccess | null; permissions: Record<string, boolean> | null; can: (key: string) => boolean };

let cached: Promise<Access | null> | null = null;

const loadPermissions = () => {
  cached ??= fetch("/api/me/permissions")
    .then(async (res) => {
      if (res.ok) {
        const data = ((await res.json()) as { data: { modules: ModuleAccess; permissions?: Record<string, boolean> } }).data;
        return { modules: data.modules, permissions: data.permissions ?? {} };
      }
      // Senha provisória: nenhuma tela do CRM abre antes de criar a senha definitiva.
      const body = (await res.json().catch(() => null)) as { code?: string } | null;
      if (body?.code === "MUST_CHANGE_PASSWORD") window.location.replace("/primeiro-acesso");
      return null;
    })
    .catch(() => null);
  return cached;
};

export function usePermissions(): PermissionsState {
  const [access, setAccess] = useState<{ isLoading: boolean; value: Access | null }>({ isLoading: true, value: null });

  useEffect(() => {
    let active = true;
    void loadPermissions().then((value) => {
      if (!active) return;
      if (!value) cached = null;
      setAccess({ isLoading: false, value });
    });
    return () => {
      active = false;
    };
  }, []);

  const permissions = access.value?.permissions ?? null;
  return {
    isLoading: access.isLoading,
    modules: access.value?.modules ?? null,
    permissions,
    can: (key: string) => permissions?.[key] === true,
  };
}
