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
  refresh: () => Promise<void>;
}

export const useFilesStore = create<FilesState>((set) => ({
  datasets: [],
  async refresh() {
    set({ datasets: await loadDatasets() });
  },
}));
