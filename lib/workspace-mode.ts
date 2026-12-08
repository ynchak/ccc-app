"use client";

import { usePathname } from "next/navigation";

/** Режим рабочего экрана: у каждого свой адрес, но экран один. */
export type WorkspaceMode = "grouping" | "categories";

const MODE_PATHS: Record<WorkspaceMode, string> = {
  grouping: "/",
  categories: "/categories",
};

export function modeFromPathname(pathname: string): WorkspaceMode {
  return pathname === MODE_PATHS.categories ||
    pathname.startsWith(`${MODE_PATHS.categories}/`)
    ? "categories"
    : "grouping";
}

export function useWorkspaceMode(): WorkspaceMode {
  return modeFromPathname(usePathname());
}

/**
 * Переключает режим без перехода по маршруту: оба экрана уже смонтированы,
 * меняется только адрес. Next синхронизирует pushState с usePathname, а
 * «Назад» в браузере возвращает предыдущий режим.
 */
export function openWorkspaceMode(mode: WorkspaceMode) {
  const path = MODE_PATHS[mode];
  if (window.location.pathname === path) return;
  window.history.pushState(null, "", path);
}
