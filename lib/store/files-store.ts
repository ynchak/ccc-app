import { create } from "zustand";

import { loadDatasets } from "@/lib/db/idb";
import type { Dataset } from "@/lib/types";

/**
 * Все файлы обоих режимов — для общего списка в сайдбаре. Сторы режимов
 * держат только свои файлы; этот список перечитывается из IndexedDB, когда
 * они меняются.
 */
interface FilesState {
  datasets: Dataset[];
  /**
   * Файлы, которые удаляются: из списка они уходят сразу (с анимацией),
   * хотя очистка IndexedDB у большого файла занимает заметное время.
   */
  removingIds: ReadonlySet<number>;
  refresh: () => Promise<void>;
  setRemoving: (ids: number[], removing: boolean) => void;
}

export const useFilesStore = create<FilesState>((set) => ({
  datasets: [],
  removingIds: new Set(),
  async refresh() {
    set({ datasets: await loadDatasets() });
  },
  setRemoving(ids, removing) {
    set((state) => {
      const next = new Set(state.removingIds);
      for (const id of ids) {
        if (removing) next.add(id);
        else next.delete(id);
      }
      return { removingIds: next };
    });
  },
}));
