"use client";

import { Activity, useEffect } from "react";

import { AppShell } from "@/components/app-shell";
import { CategoryApp } from "@/components/categories/category-app";
import { ExtensionBridge } from "@/components/extension-bridge";
import { useAppStore } from "@/lib/store/app-store";
import { useCategoryStore } from "@/lib/store/category-store";
import { useWorkspaceMode } from "@/lib/workspace-mode";

/**
 * Оба режима живут на одном экране: неактивный скрыт через Activity, но
 * не размонтирован, поэтому переключение мгновенное и без перезагрузки
 * данных.
 */
export function Workspace() {
  const mode = useWorkspaceMode();

  // Неактивный режим подгружается фоном, чтобы первый переход в него
  // тоже был мгновенным. Скрытый Activity эффекты не запускает, поэтому
  // загрузку запускаем отсюда; init идемпотентен.
  useEffect(() => {
    const handle = window.setTimeout(() => {
      void useAppStore.getState().init();
      void useCategoryStore.getState().init();
    }, 300);
    return () => window.clearTimeout(handle);
  }, []);

  return (
    <>
      <ExtensionBridge />
      <Activity mode={mode === "grouping" ? "visible" : "hidden"}>
        <AppShell />
      </Activity>
      <Activity mode={mode === "categories" ? "visible" : "hidden"}>
        <CategoryApp />
      </Activity>
    </>
  );
}
