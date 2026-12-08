"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Ключ localStorage: общий для Группировки и Категорий. */
const STORAGE_KEY = "ccc-sidebar-collapsed";

const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Синхронизация между вкладками.
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function write(value: boolean) {
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, "1");
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Хранилище недоступно (приватный режим) — состояние просто не запомнится.
  }
  for (const listener of listeners) listener();
}

/**
 * Свёрнут ли сайдбар на десктопе; переживает перезагрузку страницы.
 * На сервере и при гидратации — развёрнут, сразу после неё берётся
 * сохранённое значение (без рассинхрона SSR).
 */
export function useSidebarCollapsed(): [boolean, () => void] {
  const collapsed = useSyncExternalStore(subscribe, read, () => false);
  const toggle = useCallback(() => write(!read()), []);
  return [collapsed, toggle];
}
