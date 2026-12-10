import { create } from "zustand";

import type { ImportMode } from "@/components/import/import-chooser";
import type { ExtensionImport } from "@/lib/extension-bridge";
import type { WorkspaceMode } from "@/lib/workspace-mode";

/**
 * Загрузка по ID, присланная расширением. Окна открывает только экран,
 * который был виден в момент прихода (`target`): второй экран смонтирован
 * скрытым и не должен показывать свои окна.
 */
export interface PendingExtensionImport extends ExtensionImport {
  target: WorkspaceMode;
  /** Выбранный режим; null — ещё показываем выбор режима. */
  mode: ImportMode | null;
}

export const useExtensionImport = create<{
  request: PendingExtensionImport | null;
  receive: (value: ExtensionImport, target: WorkspaceMode) => void;
  choose: (mode: ImportMode) => void;
  clear: () => void;
}>((set) => ({
  request: null,
  receive: (value, target) => set({ request: { ...value, target, mode: null } }),
  choose: (mode) =>
    set((state) =>
      state.request ? { request: { ...state.request, mode } } : state,
    ),
  clear: () => set({ request: null }),
}));
