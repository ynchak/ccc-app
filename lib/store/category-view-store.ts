"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { safeLocalStorage } from "@/lib/store/safe-storage";

import type { PageSize } from "@/lib/pagination";

/** Количество категорий на странице по умолчанию. */
export const CATEGORY_PAGE_SIZE_DEFAULT: PageSize = 25;

/**
 * Какие группы показывать. `pending` — не обработанные: без изменений и без
 * отметки «перевірено».
 */
export type ChangeFilter = "all" | "pending" | "changed" | "reviewed";

/** Сохраняемое состояние экрана категорий для одного файла. */
export interface CategoryViewState {
  collapsedSections: string[];
  categoryFilter: string | null;
  changeFilter: ChangeFilter;
  /** Ключи выбранных цветов (productColorKey); пусто — все цвета. */
  colorFilter: string[];
  /** Открытая страница категории; null — список всех категорий. */
  openedCategoryId: string | null;
  search: string;
  scrollTop: number;
  groupPages: Record<string, number>;
  groupPageSizes: Record<string, PageSize>;
  page: number;
  pageSize: PageSize;
}

const DEFAULT_VIEW: CategoryViewState = {
  collapsedSections: [],
  categoryFilter: null,
  changeFilter: "all",
  colorFilter: [],
  openedCategoryId: null,
  search: "",
  scrollTop: 0,
  groupPages: {},
  groupPageSizes: {},
  page: 1,
  pageSize: CATEGORY_PAGE_SIZE_DEFAULT,
};

/** v1 → v2: фильтр «Не змінені» стал фильтром «Не оброблені». */
export function migrateCategoryViews(
  persisted: unknown,
  version: number,
): Pick<CategoryViewStore, "views"> {
  const state = persisted as Pick<CategoryViewStore, "views">;
  if (version >= 2) return state;
  return {
    views: Object.fromEntries(
      Object.entries(state?.views ?? {}).map(([key, view]) => [
        key,
        (view.changeFilter as string) === "unchanged"
          ? { ...view, changeFilter: "pending" as const }
          : view,
      ]),
    ),
  };
}

const viewStorage = safeLocalStorage<Pick<CategoryViewStore, "views">>();

interface CategoryViewStore {
  views: Record<string, CategoryViewState>;
  updateView: (
    datasetId: string,
    partial: Partial<CategoryViewState>,
  ) => void;
}

export const useCategoryViewStore = create<CategoryViewStore>()(
  persist(
    (set) => ({
      views: {},
      updateView(datasetId, partial) {
        set((state) => ({
          views: {
            ...state.views,
            [datasetId]: {
              ...DEFAULT_VIEW,
              ...state.views[datasetId],
              ...partial,
            },
          },
        }));
      },
    }),
    {
      name: "ccc-category-views-v1",
      version: 2,
      migrate: migrateCategoryViews,
      storage: viewStorage,
      partialize: (state) => ({ views: state.views }),
    },
  ),
);

/** Настройки экрана для конкретного файла. */
export function useCategoryView(datasetId: number | null): CategoryViewState {
  const key = String(datasetId ?? "none");
  const view = useCategoryViewStore((state) => state.views[key]);
  return view ? { ...DEFAULT_VIEW, ...view } : DEFAULT_VIEW;
}
