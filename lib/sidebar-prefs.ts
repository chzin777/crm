"use client";

import { useSyncExternalStore } from "react";

/** Como a pessoa deixou o menu (recolhido e grupos abertos ou fechados), guardado neste navegador. */
export type SidebarPrefs = { collapsed: boolean; groups: Record<string, boolean> };

const KEY = "crm-sidebar";
const DEFAULT: SidebarPrefs = { collapsed: false, groups: {} };
const listeners = new Set<() => void>();
let current: SidebarPrefs | null = null;

/** Valor guardado inválido ou de outro formato volta ao padrão, sem quebrar o menu. */
export function parseSidebarPrefs(raw: string | null): SidebarPrefs {
  try {
    const value = JSON.parse(raw ?? "null") as Partial<SidebarPrefs> | null;
    const groups = value?.groups && typeof value.groups === "object" ? Object.entries(value.groups).filter(([, open]) => typeof open === "boolean") : [];
    return { collapsed: value?.collapsed === true, groups: Object.fromEntries(groups) };
  } catch {
    return DEFAULT;
  }
}

function read() {
  if (!current) {
    try { current = parseSidebarPrefs(window.localStorage.getItem(KEY)); } catch { current = DEFAULT; }
  }
  return current;
}

export function updateSidebarPrefs(change: (prefs: SidebarPrefs) => SidebarPrefs) {
  current = change(read());
  try { window.localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* navegador sem armazenamento: vale só nesta página */ }
  listeners.forEach((notify) => notify());
}

const subscribe = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify); }; };

export const useSidebarPrefs = () => useSyncExternalStore(subscribe, read, () => DEFAULT);
