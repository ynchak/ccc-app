import { create } from "zustand";

import type { ExtensionImport } from "@/lib/extension-bridge";
import type { WorkspaceMode } from "@/lib/workspace-mode";

/**
 * Загрузка по ID, присланная расширением. Окна открывает только экран,
 * который был виден в момент прихода (`target`): второй экран смонтирован
 * скрытым и не должен показывать свои окна.
 *
 * Из Gomer всегда приходит задача на группировку, поэтому выбор режима не
 * показывается: сразу открывается загрузка для группировки.
 */
export interface PendingExtensionImport extends ExtensionImport {
  target: WorkspaceMode;
}

export const useExtensionImport = create<{
  request: PendingExtensionImport | null;
  receive: (value: ExtensionImport, target: WorkspaceMode) => void;
  clear: () => void;
}>((set) => ({
  request: null,
  receive: (value, target) => set({ request: { ...value, target } }),
  clear: () => set({ request: null }),
}));
