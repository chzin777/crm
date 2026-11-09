"use client";

import { Moon, Sun } from "lucide-react";

interface ThemeSwitchProps {
  isDark: boolean;
  onToggle: () => void;
}

/** Alternador segmentado Claro / Escuro, como no kit Avodah. */
export function ThemeSwitch({ isDark, onToggle }: ThemeSwitchProps) {
  return (
    <div className="av-theme-toggle" role="group" aria-label="Tema">
      <button
        type="button"
        aria-pressed={!isDark}
        title="Tema claro"
        onClick={() => isDark && onToggle()}
      >
        <Sun className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        aria-pressed={isDark}
        title="Tema escuro"
        onClick={() => !isDark && onToggle()}
      >
        <Moon className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
