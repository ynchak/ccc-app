"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ComputerIcon,
  Moon02Icon,
  Sun03Icon,
} from "@hugeicons/core-free-icons";

type ThemeValue = "system" | "light" | "dark";

const THEME_LABELS: Record<ThemeValue, string> = {
  system: "Системна",
  light: "Світла",
  dark: "Темна",
};

const LIGHT_OLD_THEMES = new Set([
  "light",
  "soft",
  "soft-sand",
  "soft-sage",
  "soft-lavender",
  "soft-mist",
  "soft-olive",
  "soft-clay",
  "soft-rose",
  "rose-pine-dawn",
]);

const DARK_OLD_THEMES = new Set([
  "dark",
  "soft-charcoal",
  "soft-graphite",
  "soft-mocha",
  "rose-pine",
]);

const subscribe = () => () => {};

/** true только после гидратации — чтобы не было рассинхрона SSR. */
function useMounted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/** Переключатель темы: три иконки, выбор в один клик. */
export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const value: ThemeValue =
    mounted &&
    (theme === "light" || theme === "dark")
      ? theme
      : "system";

  // Миграция со старых наборов тем.
  useEffect(() => {
    try {
      const stored = localStorage.getItem("ccc-theme");
      const rawSoft = localStorage.getItem("ccc-soft-theme");
      if (!stored && !rawSoft) return;

      let oldSoft = false;
      if (rawSoft) {
        try {
          oldSoft = Boolean(JSON.parse(rawSoft)?.state?.soft);
        } catch {
          oldSoft = false;
        }
      }

      const systemDark = window.matchMedia(
        "(prefers-color-scheme: dark)",
      ).matches;
      let target: ThemeValue = "light";

      if (
        stored === "system" ||
        stored === "light" ||
        stored === "dark"
      ) {
        target = stored;
      } else if (stored === "paper" || stored === "sand") {
        target = "light";
      } else if (stored === "soft") {
        target = "light";
      } else if (stored && DARK_OLD_THEMES.has(stored)) {
        target = "dark";
      } else if (stored && LIGHT_OLD_THEMES.has(stored)) {
        target = "light";
      } else if (oldSoft) {
        target = systemDark ? "dark" : "light";
      }

      if (stored !== target) setTheme(target);
      localStorage.removeItem("ccc-soft-theme");
    } catch {
      // localStorage может быть недоступен.
    }
  }, [setTheme]);

  return (
    <div
      role="radiogroup"
      aria-label="Тема"
      className="inline-flex items-center gap-0.5 rounded-[10px] bg-foreground/[0.06] p-0.5"
    >
      {(["system", "light", "dark"] as const).map((themeValue) => {
        const active = mounted && value === themeValue;
        return (
          <button
            key={themeValue}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={THEME_LABELS[themeValue]}
            title={`Тема: ${THEME_LABELS[themeValue]}`}
            onClick={() => setTheme(themeValue)}
            className={`flex h-7 w-8 items-center justify-center rounded-lg transition-[color,background-color,box-shadow] duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/40 ${
              active
                ? "bg-card text-foreground shadow-e1 dark:bg-white/[0.12]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <HugeiconsIcon
              icon={
                themeValue === "system"
                  ? ComputerIcon
                  : themeValue === "light"
                    ? Sun03Icon
                    : Moon02Icon
              }
              className="size-4"
            />
          </button>
        );
      })}
    </div>
  );
}
