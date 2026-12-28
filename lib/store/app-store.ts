"use client";

import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { parseAndGroupCsv } from "@/lib/csv/import-worker";
import { buildImportPreview, type ImportPreviewSummary } from "@/lib/csv/preview";
import {
  addGroup,
  deleteDataset as dbDeleteDataset,
  getSetting,
  loadDatasets,
  loadGroups,
  loadProducts,
  putGroups,
  putProducts,
  renameDataset as dbRenameDataset,
  setSetting,
  updateDatasetAiCost,
  updateDatasetCleanupRuns,
  updateDatasetCounts,
  writeGroupsDiff,
} from "@/lib/db/idb";
import { datasetNameFromProducts } from "@/lib/dataset-name";
import { saveGroupedDataset } from "@/lib/grouping/persist";
import {
  defaultGroupTitle,
  normalizeTitle,
} from "@/lib/grouping/cluster";
import {
  capitalizeTitle,
  unescapeTitle,
} from "@/lib/grouping/title-text";
import { normalizeGroupNumbers } from "@/lib/grouping/numbering";
import { LlmNotConfiguredError, fetchCleanupStatus } from "@/lib/llm/client";
import { applySuggestedColors } from "@/lib/llm/color-suggestions";
import { MAX_AI_CLEANUP_RUNS } from "@/lib/ai-limits";
import { applyCleanedTitles, mergeIdenticalTitles } from "@/lib/cleanup/apply";
import { applyCommonCodes } from "@/lib/cleanup/common-code";
import type { CostMeter } from "@/lib/cleanup/cost";
import { runJevStage } from "@/lib/cleanup/jev";
import {
  buildCleanupInputs,
  cleanTitles,
  cleanupCandidates,
} from "@/lib/cleanup/titles";
import { mergeGroupsByArticleCode } from "@/lib/jev/code-merge";
import { applyJevDecisions } from "@/lib/jev/merge";
import type { MergeSuggestion } from "@/lib/jev/types";
import {
  DEFAULT_CARD_WIDTH,
  normalizeCardWidth,
  type CardWidth,
} from "@/lib/card-size";
import {
  DEFAULT_PAGE_SIZE,
  isPageSize,
  type PageSize,
} from "@/lib/pagination";
import { sortGroupProducts } from "@/lib/grouping/product-sort";
import { compareByCategoryAndTitle, compareUk } from "@/lib/compare";
import {
  matchesGroupQuery,
  sortProductIds,
  UNCATEGORIZED,
} from "@/lib/product";
import { toggleInSet } from "@/lib/set";
import { GROUPING_ACTIVE_DATASET_KEY } from "@/lib/settings-keys";
import { safeLocalStorage } from "@/lib/store/safe-storage";
import type {
  Dataset,
  Group,
  ImportContext,
  NewGroup,
  Product,
} from "@/lib/types";

/** Сортировка групп. */
export type SortBy = "order" | "title" | "count" | "category";

/** Быстрый фильтр групп. */
export type QuickFilter = "all" | "singles";

/** Сохраняемые настройки отображения для одного файла. */
export interface DatasetFilters {
  categoryFilter: string | null;
  quickFilter: QuickFilter;
  sortBy: SortBy;
  pageSize: PageSize;
  cardSize: CardWidth;
  /** Номер последней просмотренной группы — чтобы вернуться к ней после перезагрузки. */
  lastViewedGroupNumber: number | null;
}

/** Настройки по умолчанию. */
const DEFAULT_FILTERS: DatasetFilters = {
  categoryFilter: null,
  quickFilter: "all",
  sortBy: "category",
  pageSize: DEFAULT_PAGE_SIZE,
  cardSize: DEFAULT_CARD_WIDTH,
  lastViewedGroupNumber: null,
};

/** Запрос на восстановление позиции списка после загрузки/поиска. */
export interface RestoreGroupRequest {
  groupId: number | null;
  /** Смещение группы относительно верха списка. */
  offset: number;
  /** Куда прокрутить, если группу не удалось найти. */
  fallbackTop: number;
  /** Уникальный идентификатор запроса, чтобы обработать его один раз. */
  token: number;
}

let restoreRequestToken = 0;

function createRestoreGroupRequest(
  groupId: number | null,
  offset = 0,
  fallbackTop = 0,
): RestoreGroupRequest {
  restoreRequestToken += 1;
  return { groupId, offset, fallbackTop, token: restoreRequestToken };
}

/** Безопасное хранилище для SSR. */
const filterStorage = safeLocalStorage<
  Pick<AppState, "filtersByDataset" | "groupExpandedByDataset">
>();

/** Результат автоматической очистки названий. */
export interface CleanupRunResult {
  total: number;
  cleaned: number;
  merged: number;
  /** Сколько групп объединено вторым слоем Jev. */
  modelMerged: number;
  /** Сколько групп объединено по одинаковому артикулу. */
  codeMerged: number;
  /** Сколько товаров получили предложенный цвет. */
  colorsSuggested: number;
  /** Стоимость запросов ИИ за этот запуск, USD. */
  costUsd: number;
  /** Пары, которые Jev считает вероятными, но не автоматическими. */
  suggestions: MergeSuggestion[];
  failed: number;
  jevSkipped: boolean;
  jevFailed: boolean;
  skipped: boolean;
  /** Сколько пар-кандидатов подготовил код для Jev. */
  jevCandidates?: number;
  /** Сколько пар реально ушло в Jev. */
  jevPairs?: number;
  /** На сколько пар Jev вернул ответ. */
  jevAnswered?: number;
}

/** Результат очистки, в котором ничего не сделано. */
function emptyCleanupResult(
  total: number,
  overrides: Partial<CleanupRunResult> = {},
): CleanupRunResult {
  return {
    total,
    cleaned: 0,
    merged: 0,
    modelMerged: 0,
    codeMerged: 0,
    colorsSuggested: 0,
    costUsd: 0,
    suggestions: [],
    failed: 0,
    jevSkipped: false,
    jevFailed: false,
    skipped: false,
    ...overrides,
  };
}

/** Запись истории для undo. Хранит дифф вместо полного снимка всех групп. */
interface UndoEntry {
  label: string;
  /** Предыдущее состояние изменённых групп: id → группа. */
  changes: Map<number, Group>;
  /** Группы, которые были удалены в этой операции: id → группа. */
  deletedGroups: Map<number, Group>;
  /** ID групп, которые были добавлены в этой операции. */
  addedIds: number[];
  orderedGroupIds: number[];
}

/** Состояние приложения. */
interface AppState {
  datasets: Dataset[];
  activeDatasetId: number | null;

  products: Map<number, Product>;
  groups: Map<number, Group>;
  /** Стабильный порядок групп в списке. Меняется при сортировке, но не при переименовании. */
  orderedGroupIds: number[];
  /** Производный индекс: товар → группа. */
  productToGroup: Map<number, number>;

  search: string;
  categoryFilter: string | null;
  sortBy: SortBy;
  quickFilter: QuickFilter;
  /** Настройки фильтров по datasetId — переживают перезагрузку страницы. */
  filtersByDataset: Record<string, DatasetFilters>;
  /** Свернутость групп по датасетам: datasetId -> groupId -> isExpanded. */
  groupExpandedByDataset: Record<number, Record<number, boolean>>;
  /** Текущая страница списка групп (1-based). */
  page: number;
  pageSize: PageSize;
  /** Размер карточек товаров. */
  cardSize: CardWidth;
  /** Одноразовый запрос на прокрутку к группе. */
  restoreGroupRequest: RestoreGroupRequest | null;
  selectedGroupIds: Set<number>;
  selectedProductIds: Set<number>;
  /** Пары групп, которые Jev предлагает объединить, но не делает это сам. */
  mergeSuggestions: MergeSuggestion[];
  undoStack: UndoEntry[];
  isLoading: boolean;
  lastSavedAt: number | null;

  init: () => Promise<void>;
  importFile: (
    fileName: string,
    text: string,
    onStage?: (stage: "grouping" | "saving") => void,
    onPreview?: (summary: ImportPreviewSummary) => Promise<boolean>,
    context?: ImportContext,
  ) => Promise<{ datasetId: number; autoMergedCount: number } | null>;
  switchDataset: (datasetId: number) => Promise<void>;
  removeDataset: (datasetId: number) => Promise<void>;
  renameDataset: (datasetId: number, name: string) => Promise<boolean>;

  setSearch: (value: string, page?: number) => void;
  setCategoryFilter: (value: string | null) => void;
  setSortBy: (value: SortBy) => void;
  resort: () => void;
  setQuickFilter: (value: QuickFilter) => void;
  setPage: (value: number) => void;
  setPageSize: (value: PageSize) => void;
  setCardSize: (value: CardWidth) => void;
  setLastViewedGroupNumber: (value: number | null) => void;
  requestRestoreGroup: (request: {
    groupId: number | null;
    offset?: number;
    fallbackTop?: number;
  }) => void;
  clearRestoreGroupRequest: () => void;
  toggleGroupExpanded: (datasetId: number | null, groupId: number) => void;
  toggleGroupSelection: (groupId: number) => void;
  clearGroupSelection: () => void;
  toggleProductSelection: (productId: number) => void;
  selectProducts: (productIds: number[]) => void;
  clearProductSelection: () => void;

  renameGroup: (groupId: number, newTitle: string) => Promise<boolean>;
  mergeGroups: (groupIds: number[], targetId: number) => Promise<boolean>;
  moveProducts: (productIds: number[], toGroupId: number) => Promise<boolean>;
  createGroupFromProducts: (
    productIds: number[],
    title?: string,
  ) => Promise<number | null>;
  removeProductFromGroup: (productId: number) => Promise<void>;
  detachProducts: (productIds: number[]) => Promise<boolean>;
  deleteGroup: (groupId: number) => Promise<void>;
  cleanTitlesWithLlm: (
    onProgress?: (done: number, total: number) => void,
    options?: {
      suggestColors?: boolean;
      countRun?: boolean;
      onModelProgress?: (done: number, total: number) => void;
    },
  ) => Promise<CleanupRunResult>;
  resetGroupTitle: (groupId: number) => Promise<boolean>;
  applyMergeSuggestion: (aId: number, bId: number) => Promise<boolean>;
  dismissMergeSuggestion: (aId: number, bId: number) => void;
  clearMergeSuggestions: () => void;
  undo: () => Promise<boolean>;
}

const UNDO_LIMIT = 20;

/**
 * Файлы режима Группировка. Файлы этапа Категорий живут в отдельном
 * разделе и не должны появляться в этом списке.
 */
async function loadGroupingDatasets(): Promise<Dataset[]> {
  return (await loadDatasets()).filter(
    (dataset) => dataset.stage !== "categories",
  );
}

/** Собирает индекс товар → группа. */
function buildProductToGroup(groups: Group[]): Map<number, number> {
  const index = new Map<number, number>();
  for (const group of groups) {
    for (const productId of group.productIds) index.set(productId, group.id);
  }
  return index;
}

/**
 * Убирает экранирование из названий, сохранённых в IndexedDB до появления
 * очистки. Возвращает обновлённые записи и те, которые нужно перезаписать.
 */
function unescapeStoredProductTitles(products: Product[]): {
  products: Product[];
  changed: Product[];
} {
  const changed: Product[] = [];
  const next = products.map((product) => {
    const goodsTitle = unescapeTitle(product.goodsTitle);
    if (goodsTitle === product.goodsTitle) return product;
    const updated = { ...product, goodsTitle };
    changed.push(updated);
    return updated;
  });
  return { products: next, changed };
}

/**
 * То же для названий групп: снимает экранирование и делает первую букву
 * заглавной. Вручную заданные названия не переписываем.
 */
function normalizeStoredGroupTitles(groups: Group[]): {
  groups: Group[];
  changed: Group[];
} {
  const changed: Group[] = [];
  const next = groups.map((group) => {
    const unescaped = unescapeTitle(group.title);
    const title =
      group.titleSource === "manual"
        ? unescaped
        : capitalizeTitle(unescaped);
    const titleRaw = unescapeTitle(group.titleRaw);
    if (title === group.title && titleRaw === group.titleRaw) return group;
    const updated = {
      ...group,
      title,
      titleRaw,
      titleKey: title === group.title ? group.titleKey : normalizeTitle(title),
    };
    changed.push(updated);
    return updated;
  });
  return { groups: next, changed };
}

/** Параметры фильтрации списка групп. */
export interface VisibleGroupsFilter {
  groups: Map<number, Group>;
  products: Map<number, Product>;
  orderedGroupIds: number[];
  sortBy: SortBy;
  search: string;
  categoryFilter: string | null;
  quickFilter: QuickFilter;
}

/** Ищет группу по номеру, а если её уже нет — ближайшую по номеру. */
export function findGroupIndexByNumber(
  groups: Group[],
  number: number,
): number {
  const exact = groups.findIndex((group) => group.number === number);
  if (exact >= 0) return exact;

  let bestIndex = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < groups.length; index++) {
    const distance = Math.abs(groups[index].number - number);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  }
  return bestIndex;
}

/**
 * Сортированный и отфильтрованный список групп.
 *
 * Вынесено из хука, чтобы тем же правилом пользоваться при восстановлении
 * последней просмотренной группы.
 */
export function filterVisibleGroups({
  groups,
  products,
  orderedGroupIds,
  sortBy,
  search,
  categoryFilter,
  quickFilter,
}: VisibleGroupsFilter): Group[] {
  const orderComplete =
    orderedGroupIds.length === groups.size &&
    orderedGroupIds.every((id) => groups.has(id));
  const order = orderComplete
    ? orderedGroupIds
    : buildStableOrder(orderedGroupIds, groups, sortBy);
  const query = search.trim().toLowerCase();

  return order
    .map((id) => groups.get(id))
    .filter((group): group is Group => group !== undefined)
    .filter((group) => {
      if (categoryFilter !== null && group.categoryId !== categoryFilter) {
        return false;
      }

      switch (quickFilter) {
        case "singles":
          if (group.productIds.length !== 1) return false;
          break;
      }

      return !query || matchesGroupQuery(group, query, products);
    });
}

/** Удаляет товары из всех групп, кроме указанной. */
function removeFromOtherGroups(
  groups: Map<number, Group>,
  productIds: Set<number>,
  keepGroupId: number,
): void {
  for (const [id, group] of groups) {
    if (id === keepGroupId) continue;
    if (!group.productIds.some((productId) => productIds.has(productId))) {
      continue;
    }
    groups.set(id, {
      ...group,
      productIds: group.productIds.filter(
        (productId) => !productIds.has(productId),
      ),
    });
  }
}

/**
 * Удаляет группы, которые опустели в результате операции.
 * Ранее созданные пустые группы не трогаем — пользователь мог оставить их
 * намеренно как место для будущих товаров.
 */
function dropEmptiedGroups(
  groups: Map<number, Group>,
  before: Map<number, Group>,
  keepId?: number,
): void {
  for (const [id, group] of groups) {
    if (id === keepId) continue;
    if (group.productIds.length > 0) continue;
    const previous = before.get(id);
    if (previous && previous.productIds.length > 0) groups.delete(id);
  }
}

/**
 * Переносит товары групп-дубликатов в целевую группу и удаляет дубликаты.
 * Группы, опустевшие из-за переноса, тоже удаляются.
 */
function absorbDuplicates(
  groups: Map<number, Group>,
  targetId: number,
  duplicates: Group[],
  products: Map<number, Product>,
  before: Map<number, Group>,
): void {
  const movedIds = new Set(duplicates.flatMap((group) => group.productIds));
  removeFromOtherGroups(groups, movedIds, targetId);
  const target = groups.get(targetId);
  if (target) {
    groups.set(targetId, {
      ...target,
      productIds: sortProductIds(
        [...target.productIds, ...movedIds],
        products,
      ),
    });
  }
  for (const duplicate of duplicates) groups.delete(duplicate.id);
  dropEmptiedGroups(groups, before, targetId);
}

/**
 * Уникальное название группы внутри категории.
 * Нужно, когда новую группу создают из товара, а группа с таким названием
 * уже существует.
 */
function uniqueGroupTitle(
  groups: Map<number, Group>,
  categoryId: string,
  base: string,
): string {
  const title = base.trim() || "Нова група";
  const taken = new Set(
    [...groups.values()]
      .filter((group) => group.categoryId === categoryId)
      .map((group) => group.titleKey),
  );
  if (!taken.has(normalizeTitle(title))) return title;

  let counter = 2;
  while (taken.has(normalizeTitle(`${title} (${counter})`))) counter++;
  return `${title} (${counter})`;
}

/**
 * Обновляет автоматические названия групп после перемещения товаров.
 * Группы, переименованные вручную, и переданные исключения не трогаем.
 */
function refreshDerivedTitles(
  groups: Map<number, Group>,
  products: Map<number, Product>,
  skipIds?: Set<number>,
): void {
  for (const [id, group] of groups) {
    if (skipIds?.has(id)) continue;
    if (group.titleSource !== "derived" || group.productIds.length === 0) {
      continue;
    }
    const first = products.get(group.productIds[0]);
    if (!first) continue;
    const title = defaultGroupTitle(first);
    const titleKey = normalizeTitle(title);
    if (title === group.title && titleKey === group.titleKey) continue;
    groups.set(id, { ...group, title, titleKey });
  }
}

/**
 * После добавления товаров оставляет в очищенном названии только общую
 * часть артикулов. Исходные и заданные вручную названия не трогаем.
 */
function refreshCommonCodes(
  groups: Map<number, Group>,
  products: Map<number, Product>,
  groupId: number,
): void {
  if (groups.get(groupId)?.titleSource !== "llm") return;
  applyCommonCodes(groups, products, [groupId]);
}

/** Помечает группы как изменённые вручную. */
function markManual(
  groups: Map<number, Group>,
  ids: Iterable<number>,
): void {
  for (const id of new Set(ids)) {
    const group = groups.get(id);
    if (!group || group.manual) continue;
    groups.set(id, { ...group, manual: true });
  }
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => {
      /** Первая загрузка из IndexedDB; повторные вызовы init ждут её. */
      let initPromise: Promise<void> | null = null;

      /**
       * Сверяет стор с IndexedDB. При первой загрузке всегда читает файл;
       * потом перечитывает только список файлов, а сам файл — лишь если
       * нужен другой (или текущий удалён).
       */
      const syncWithDb = async (initial: boolean) => {
        // Файлы этапа категорий живут в отдельном разделе и не должны
        // появляться в списке группировки.
        const datasets = await loadGroupingDatasets();
        set({ datasets });

        const storedId = await getSetting<number>(GROUPING_ACTIVE_DATASET_KEY);
        const currentId = get().activeDatasetId;
        const target =
          datasets.find((d) => d.id === storedId) ??
          datasets.find((d) => d.id === currentId) ??
          datasets[0];

        if (!target) {
          if (currentId !== null) {
            set({
              activeDatasetId: null,
              products: new Map(),
              groups: new Map(),
              orderedGroupIds: [],
              productToGroup: new Map(),
              page: 1,
              restoreGroupRequest: null,
              selectedGroupIds: new Set(),
              selectedProductIds: new Set(),
              mergeSuggestions: [],
              undoStack: [],
            });
          }
          return;
        }
        if (initial || target.id !== currentId) {
          await get().switchDataset(target.id);
        }
      };

      /** Пишет в IndexedDB только изменённые и удалённые группы. */
  const persistDiff = async (
    before: Map<number, Group>,
    after: Map<number, Group>,
  ) => {
    const changed = [...after.values()].filter(
      (group) => before.get(group.id) !== group,
    );
    const removed = [...before.keys()].filter((id) => !after.has(id));
    await writeGroupsDiff(changed, removed);
  };

  /** Фиксирует изменение групп, сохраняет его и добавляет запись в undo. */
  const commit = async (
    before: Map<number, Group>,
    after: Map<number, Group>,
    label: string,
  ) => {
    await persistDiff(before, after);

    const state = get();
    const datasetId = state.activeDatasetId;
    const datasets =
      datasetId === null
        ? state.datasets
        : state.datasets.map((dataset) =>
            dataset.id === datasetId
              ? { ...dataset, groupCount: after.size }
              : dataset,
          );

    // Вычисляем дифф: какие группы изменились, добавились или удалились.
    const changes = new Map<number, Group>();
    const deletedGroups = new Map<number, Group>();
    const addedIds: number[] = [];
    for (const [id, beforeGroup] of before) {
      const afterGroup = after.get(id);
      if (!afterGroup) {
        deletedGroups.set(id, beforeGroup);
      } else if (beforeGroup !== afterGroup) {
        changes.set(id, beforeGroup);
      }
    }
    for (const id of after.keys()) {
      if (!before.has(id)) {
        addedIds.push(id);
      }
    }

    set({
      groups: after,
      orderedGroupIds: buildStableOrder(
        state.orderedGroupIds,
        after,
        state.sortBy,
      ),
      productToGroup: buildProductToGroup([...after.values()]),
      mergeSuggestions: state.mergeSuggestions.filter(
        (suggestion) =>
          after.has(suggestion.aId) && after.has(suggestion.bId),
      ),
      datasets,
      undoStack: [
        ...state.undoStack,
        {
          label,
          changes,
          deletedGroups,
          addedIds,
          orderedGroupIds: [...state.orderedGroupIds],
        },
      ].slice(-UNDO_LIMIT),
      lastSavedAt: Date.now(),
      // Убираем из выбора группы, которых больше нет после операции.
      selectedGroupIds: new Set(
        [...state.selectedGroupIds].filter((id) => after.has(id)),
      ),
      selectedProductIds: new Set(),
    });

    if (datasetId !== null) {
      await updateDatasetCounts(datasetId, after.size);
    }
  };

  /** Настройки отображения, сохранённые для файла. */
  const getFiltersForDataset = (datasetId: number | null): DatasetFilters => {
    if (datasetId === null) return { ...DEFAULT_FILTERS };
    const saved = get().filtersByDataset[String(datasetId)];
    const pageSize =
      saved && isPageSize(saved.pageSize)
        ? saved.pageSize
        : DEFAULT_PAGE_SIZE;
    const cardSize = normalizeCardWidth(saved?.cardSize);
    return {
      ...DEFAULT_FILTERS,
      ...saved,
      // Страховка от старых сохранённых значений.
      quickFilter: saved?.quickFilter === "singles" ? "singles" : "all",
      pageSize,
      cardSize,
      lastViewedGroupNumber:
        typeof saved?.lastViewedGroupNumber === "number" &&
        Number.isInteger(saved.lastViewedGroupNumber) &&
        saved.lastViewedGroupNumber > 0
          ? saved.lastViewedGroupNumber
          : null,
    };
  };

  /** Обновляет сохранённые настройки активного файла. */
  const withSavedFilters = (
    state: AppState,
    partial: Partial<DatasetFilters>,
  ): Record<string, DatasetFilters> => {
    if (state.activeDatasetId === null) return state.filtersByDataset;
    const key = String(state.activeDatasetId);
    return {
      ...state.filtersByDataset,
      [key]: {
        ...DEFAULT_FILTERS,
        ...state.filtersByDataset[key],
        ...partial,
      },
    };
  };

  /**
   * Создаёт новую группу в IndexedDB и добавляет её в `groups`. Номер и
   * порядок — следующие после максимальных среди текущих групп.
   */
  const addNewGroup = async (
    groups: Map<number, Group>,
    fields: Pick<
      Group,
      "title" | "titleRaw" | "categoryId" | "categoryTitle" | "productIds"
    >,
  ): Promise<number> => {
    let maxOrder = 0;
    let maxNumber = 0;
    for (const group of groups.values()) {
      if (group.order > maxOrder) maxOrder = group.order;
      if ((group.number || 0) > maxNumber) maxNumber = group.number || 0;
    }
    const draft: NewGroup = {
      ...fields,
      datasetId: get().activeDatasetId ?? 0,
      number: maxNumber + 1,
      titleKey: normalizeTitle(fields.title),
      titleSource: "derived",
      manual: true,
      order: maxOrder + 1,
    };
    const id = await addGroup(draft);
    groups.set(id, { ...draft, id });
    return id;
  };

  /**
   * Возвращает группу товара в его собственную группу или в существующую
   * группу с тем же названием. Используется при отделении товара и удалении
   * группы.
   */
  const ensureOwnGroup = async (
    groups: Map<number, Group>,
    product: Product,
    keepGroupId: number,
  ): Promise<void> => {
    const title = defaultGroupTitle(product);
    const titleKey = normalizeTitle(title);

    const existing = [...groups.values()].find(
      (group) =>
        group.id !== keepGroupId &&
        group.categoryId === product.categoryId &&
        group.titleKey === titleKey,
    );

    if (existing) {
      const next = groups.get(existing.id);
      if (next && !next.productIds.includes(product.id)) {
        groups.set(existing.id, {
          ...next,
          manual: true,
          productIds: sortProductIds(
            [...next.productIds, product.id],
            get().products,
          ),
        });
      }
    } else {
      await addNewGroup(groups, {
        title,
        titleRaw: product.goodsTitle,
        categoryId: product.categoryId,
        categoryTitle: product.categoryTitle,
        productIds: [product.id],
      });
    }
  };

  return {
    datasets: [],
    activeDatasetId: null,
    products: new Map(),
    groups: new Map(),
    orderedGroupIds: [],
    productToGroup: new Map(),

    search: "",
    categoryFilter: null,
    sortBy: "category",
    quickFilter: "all",
    filtersByDataset: {},
    groupExpandedByDataset: {},
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    cardSize: DEFAULT_CARD_WIDTH,
    restoreGroupRequest: null,
    selectedGroupIds: new Set(),
    selectedProductIds: new Set(),
    mergeSuggestions: [],
    undoStack: [],
    isLoading: false,
    lastSavedAt: null,

    async init() {
      // Экран группировки не размонтируется при смене режима, а init
      // вызывается при каждом его показе. Полностью файл читается один раз,
      // дальше — только сверка с IndexedDB: другой режим мог создать,
      // удалить или выбрать файл группировки через настройку.
      if (!initPromise) {
        initPromise = syncWithDb(true).catch((error) => {
          initPromise = null;
          throw error;
        });
        return initPromise;
      }
      await initPromise;
      await syncWithDb(false);
    },

    async importFile(fileName, text, onStage, onPreview, context) {
      set({ isLoading: true });
      try {
        onStage?.("grouping");
        const {
          products: parsed,
          header,
          columnMap,
          groups: merged,
          autoMergedCount,
        } = await parseAndGroupCsv(text);

        if (onPreview) {
          set({ isLoading: false });
          const proceed = await onPreview(
            buildImportPreview(parsed, merged),
          );
          if (!proceed) return null;
          set({ isLoading: true });
        }

        onStage?.("saving");
        const importedAt = Date.now();
        const saved = await saveGroupedDataset(
          {
            name: datasetNameFromProducts(
              parsed,
              importedAt,
              context?.taskId ?? context?.seller,
            ),
            importedAt,
            rowCount: parsed.length,
            groupCount: merged.length,
            autoMergedCount,
            columnMap,
            header,
            ...(context?.taskId ? { taskId: context.taskId } : {}),
          },
          parsed,
          merged,
        );
        const datasetId = saved.datasetId;
        const storedProducts = saved.products;
        const storedGroups = saved.groups;

        const datasets = await loadGroupingDatasets();
        const groupsMap = new Map(storedGroups.map((g) => [g.id, g]));
        const filters: DatasetFilters = { ...DEFAULT_FILTERS };

        set({
          datasets,
          activeDatasetId: datasetId,
          products: new Map(storedProducts.map((p) => [p.id, p])),
          groups: groupsMap,
          orderedGroupIds: orderGroupIds(groupsMap, filters.sortBy),
          productToGroup: buildProductToGroup(storedGroups),
          search: "",
          categoryFilter: filters.categoryFilter,
          quickFilter: filters.quickFilter,
          sortBy: filters.sortBy,
          page: 1,
          pageSize: filters.pageSize,
          cardSize: filters.cardSize,
          restoreGroupRequest: null,
          filtersByDataset: {
            ...get().filtersByDataset,
            [String(datasetId)]: filters,
          },
          selectedGroupIds: new Set(),
          selectedProductIds: new Set(),
          mergeSuggestions: [],
          undoStack: [],
          lastSavedAt: Date.now(),
        });
        await setSetting(GROUPING_ACTIVE_DATASET_KEY, datasetId);

        return { datasetId, autoMergedCount };
      } finally {
        set({ isLoading: false });
      }
    },

    async switchDataset(datasetId) {
      set({ isLoading: true });
      try {
        const [storedProducts, storedGroups] = await Promise.all([
          loadProducts(datasetId),
          loadGroups(datasetId),
        ]);

        // Файлы, импортированные до появления очистки, могли сохранить
        // экранированные названия — чиним их при загрузке.
        const productsWithTitles = unescapeStoredProductTitles(storedProducts);
        if (productsWithTitles.changed.length > 0) {
          await putProducts(productsWithTitles.changed);
        }
        const products = productsWithTitles.products;

        const { groups: numberedGroups, changed: renumbered } =
          normalizeGroupNumbers(storedGroups);
        const { groups: titledGroups, changed: retitled } =
          normalizeStoredGroupTitles(numberedGroups);
        const changedGroups = new Map<number, Group>();
        for (const group of renumbered) changedGroups.set(group.id, group);
        for (const group of retitled) changedGroups.set(group.id, group);
        if (changedGroups.size > 0) {
          await putGroups([...changedGroups.values()]);
        }

        const groupsMap = new Map(titledGroups.map((g) => [g.id, g]));
        const saved = getFiltersForDataset(datasetId);
        const availableCategories = new Set(
          titledGroups.map((group) => group.categoryId),
        );
        const filters: DatasetFilters = {
          ...saved,
          // Если категория исчезла из файла, сбрасываем фильтр.
          categoryFilter:
            saved.categoryFilter !== null &&
            availableCategories.has(saved.categoryFilter)
              ? saved.categoryFilter
              : null,
        };
        const productsMap = new Map(products.map((product) => [product.id, product]));
        const orderedGroupIds = orderGroupIds(groupsMap, filters.sortBy);
        const visibleGroups = filterVisibleGroups({
          groups: groupsMap,
          products: productsMap,
          orderedGroupIds,
          sortBy: filters.sortBy,
          search: "",
          categoryFilter: filters.categoryFilter,
          quickFilter: filters.quickFilter,
        });
        const lastViewedNumber =
          typeof filters.lastViewedGroupNumber === "number" &&
          Number.isInteger(filters.lastViewedGroupNumber)
            ? filters.lastViewedGroupNumber
            : null;
        const lastViewedIndex =
          lastViewedNumber === null
            ? -1
            : findGroupIndexByNumber(visibleGroups, lastViewedNumber);
        const lastViewedGroup =
          lastViewedIndex >= 0 ? visibleGroups[lastViewedIndex] : null;

        set({
          activeDatasetId: datasetId,
          products: productsMap,
          groups: groupsMap,
          orderedGroupIds,
          productToGroup: buildProductToGroup(titledGroups),
          search: "",
          categoryFilter: filters.categoryFilter,
          quickFilter: filters.quickFilter,
          sortBy: filters.sortBy,
          page: lastViewedGroup
            ? Math.floor(lastViewedIndex / filters.pageSize) + 1
            : 1,
          pageSize: filters.pageSize,
          cardSize: filters.cardSize,
          restoreGroupRequest: lastViewedGroup
            ? createRestoreGroupRequest(lastViewedGroup.id)
            : null,
          filtersByDataset: {
            ...get().filtersByDataset,
            [String(datasetId)]: filters,
          },
          selectedGroupIds: new Set(),
          selectedProductIds: new Set(),
          mergeSuggestions: [],
          undoStack: [],
          lastSavedAt: Date.now(),
        });
        await setSetting(GROUPING_ACTIVE_DATASET_KEY, datasetId);
      } finally {
        set({ isLoading: false });
      }
    },

    async removeDataset(datasetId) {
      const state = get();
      const wasActive = state.activeDatasetId === datasetId;
      const datasets = state.datasets.filter(
        (dataset) => dataset.id !== datasetId,
      );
      const filtersByDataset = { ...state.filtersByDataset };
      delete filtersByDataset[String(datasetId)];

      // Очищаем свернутость групп удалённого датасета.
      const nextExpanded = { ...state.groupExpandedByDataset };
      delete nextExpanded[datasetId];

      // Файл исчезает из интерфейса сразу, а очистка IndexedDB идёт фоном.
      set({
        datasets,
        filtersByDataset,
        groupExpandedByDataset: nextExpanded,
        undoStack: [],
        isLoading: true,
      });

      try {
        if (wasActive) {
          if (datasets.length > 0) {
            await get().switchDataset(datasets[0].id);
          } else {
            set({
              activeDatasetId: null,
              products: new Map(),
              groups: new Map(),
              orderedGroupIds: [],
              productToGroup: new Map(),
              page: 1,
              pageSize: DEFAULT_PAGE_SIZE,
              cardSize: DEFAULT_CARD_WIDTH,
              restoreGroupRequest: null,
              selectedGroupIds: new Set(),
              selectedProductIds: new Set(),
              mergeSuggestions: [],
            });
          }
        }

        await dbDeleteDataset(datasetId);
      } finally {
        set({ isLoading: false });
      }
    },

    async renameDataset(datasetId, name) {
      const value = name.trim();
      if (!value) return false;
      await dbRenameDataset(datasetId, value);
      set((state) => ({
        datasets: state.datasets.map((dataset) =>
          dataset.id === datasetId ? { ...dataset, name: value } : dataset,
        ),
      }));
      return true;
    },

    setSearch(value, page) {
      set({ search: value, page: value.trim() ? 1 : (page ?? 1) });
    },

    setLastViewedGroupNumber(value) {
      set((state) => {
        if (state.activeDatasetId === null) return state;
        const key = String(state.activeDatasetId);
        const current =
          state.filtersByDataset[key]?.lastViewedGroupNumber ?? null;
        if (current === value) return state;
        return {
          filtersByDataset: withSavedFilters(state, {
            lastViewedGroupNumber: value,
          }),
        };
      });
    },

    requestRestoreGroup(request) {
      set({
        restoreGroupRequest: createRestoreGroupRequest(
          request.groupId,
          request.offset,
          request.fallbackTop,
        ),
      });
    },

    clearRestoreGroupRequest() {
      set({ restoreGroupRequest: null });
    },

    /** Переключает свернутость группы в рамках активного датасета. */
    toggleGroupExpanded(datasetId: number | null, groupId: number) {
      if (datasetId === null) return;
      set((state) => {
        const byDataset = state.groupExpandedByDataset[datasetId] ?? {};
        const nextByDataset = { ...byDataset };
        // Дефолт (запись отсутствует) — развёрнуто (true).
        // Первый клик на развёрнутую группу → сворачиваем (false).
        // Клик на свёрнутую (false) → разворачиваем (удаляем запись, возвращаемся к дефолту true).
        if (byDataset[groupId] === false) {
          delete nextByDataset[groupId];
        } else {
          nextByDataset[groupId] = false;
        }
        return {
          groupExpandedByDataset: {
            ...state.groupExpandedByDataset,
            [datasetId]: nextByDataset,
          },
        };
      });
    },

    setCategoryFilter(value) {
      set((state) => ({
        categoryFilter: value,
        page: 1,
        filtersByDataset: withSavedFilters(state, { categoryFilter: value }),
      }));
    },

    setSortBy(value) {
      set((state) => ({
        sortBy: value,
        page: 1,
        orderedGroupIds: orderGroupIds(state.groups, value),
        filtersByDataset: withSavedFilters(state, { sortBy: value }),
      }));
    },

    resort() {
      set({
        page: 1,
        orderedGroupIds: orderGroupIds(get().groups, get().sortBy),
      });
    },

    setQuickFilter(value) {
      set((state) => ({
        quickFilter: value,
        page: 1,
        filtersByDataset: withSavedFilters(state, { quickFilter: value }),
      }));
    },

    setPage(value) {
      set({ page: Math.max(1, Math.floor(value) || 1) });
    },

    setPageSize(value) {
      if (!isPageSize(value)) return;
      set((state) => ({
        pageSize: value,
        page: 1,
        filtersByDataset: withSavedFilters(state, { pageSize: value }),
      }));
    },

    setCardSize(value) {
      const cardSize = normalizeCardWidth(value);
      set((state) => ({
        cardSize,
        filtersByDataset: withSavedFilters(state, { cardSize }),
      }));
    },

    toggleGroupSelection(groupId) {
      set({ selectedGroupIds: toggleInSet(get().selectedGroupIds, groupId) });
    },

    clearGroupSelection() {
      set({ selectedGroupIds: new Set() });
    },

    toggleProductSelection(productId) {
      set({
        selectedProductIds: toggleInSet(get().selectedProductIds, productId),
      });
    },

    selectProducts(productIds) {
      if (productIds.length === 0) return;
      const next = new Set(get().selectedProductIds);
      for (const id of productIds) next.add(id);
      set({ selectedProductIds: next });
    },

    clearProductSelection() {
      set({ selectedProductIds: new Set() });
    },

    async renameGroup(groupId, newTitle) {
      const state = get();
      const group = state.groups.get(groupId);
      if (!group) return false;

      const title = newTitle.trim();
      if (!title) return false;

      const titleKey = normalizeTitle(title);
      const duplicates = [...state.groups.values()].filter(
        (candidate) =>
          candidate.id !== groupId &&
          candidate.categoryId === group.categoryId &&
          (candidate.titleKey || normalizeTitle(candidate.title)) === titleKey,
      );

      if (duplicates.length === 0 && group.title === title) return true;

      const next = new Map(state.groups);
      next.set(groupId, {
        ...group,
        title,
        titleKey,
        titleSource: "manual",
        manual: true,
      });
      // Название совпало с другими группами — объединяем их в эту.
      absorbDuplicates(next, groupId, duplicates, state.products, state.groups);

      await commit(
        state.groups,
        next,
        duplicates.length === 0
          ? "Групу перейменовано"
          : duplicates.length === 1
            ? "Групи об’єднано"
            : "Кілька груп об’єднано",
      );
      return true;
    },

    async mergeGroups(groupIds, targetId) {
      const state = get();
      const target = state.groups.get(targetId);
      if (!target) return false;

      const sources = groupIds
        .filter((id) => id !== targetId)
        .map((id) => state.groups.get(id))
        .filter((group): group is Group => group !== undefined);

      if (sources.length === 0) return false;

      // Группы из разных категорий не объединяем.
      if (sources.some((group) => group.categoryId !== target.categoryId)) {
        return false;
      }

      const productIds = sortProductIds(
        [
          ...new Set([
            ...target.productIds,
            ...sources.flatMap((group) => group.productIds),
          ]),
        ],
        state.products,
      );

      const next = new Map(state.groups);
      next.set(targetId, { ...target, manual: true, productIds });
      for (const source of sources) next.delete(source.id);
      refreshCommonCodes(next, state.products, targetId);

      await commit(
        state.groups,
        next,
        sources.length === 1 ? "Групи об’єднано" : "Кілька груп об’єднано",
      );

      // Действие завершено — снимаем выбор полностью, иначе остаётся одна
      // целевая группа и предложение объединить её саму с собой.
      set({ selectedGroupIds: new Set() });
      return true;
    },

    async moveProducts(productIds, toGroupId) {
      const state = get();
      const target = state.groups.get(toGroupId);
      if (!target || productIds.length === 0) return false;

      const uniqueIds = [...new Set(productIds)];
      const products = uniqueIds
        .map((id) => state.products.get(id))
        .filter((product): product is Product => product !== undefined);
      if (products.length === 0) return false;

      // Товар нельзя переносить в группу другой категории.
      if (products.some((product) => product.categoryId !== target.categoryId)) {
        return false;
      }

      const idSet = new Set(products.map((product) => product.id));
      const affectedGroupIds = new Set<number>([toGroupId]);
      for (const product of products) {
        const sourceGroupId = state.productToGroup.get(product.id);
        if (sourceGroupId !== undefined) affectedGroupIds.add(sourceGroupId);
      }
      const next = new Map(state.groups);
      removeFromOtherGroups(next, idSet, toGroupId);

      const currentTarget = next.get(toGroupId) ?? target;
      next.set(toGroupId, {
        ...currentTarget,
        manual: true,
        productIds: sortProductIds(
          [
            ...currentTarget.productIds.filter((id) => !idSet.has(id)),
            ...idSet,
          ],
          state.products,
        ),
      });
      markManual(next, affectedGroupIds);

      dropEmptiedGroups(next, state.groups, toGroupId);
      refreshDerivedTitles(next, state.products, new Set([toGroupId]));
      refreshCommonCodes(next, state.products, toGroupId);
      await commit(state.groups, next, "Товари переміщено");
      return true;
    },

    async createGroupFromProducts(productIds, title) {
      const state = get();
      const uniqueIds = [...new Set(productIds)];
      const products = uniqueIds
        .map((id) => state.products.get(id))
        .filter((product): product is Product => product !== undefined)
        .sort((a, b) => a.order - b.order);
      if (products.length === 0) return null;

      const categoryId = products[0].categoryId;
      if (products.some((product) => product.categoryId !== categoryId)) {
        return null;
      }

      const next = new Map(state.groups);
      const idSet = new Set(uniqueIds);
      const affectedGroupIds = new Set<number>();
      for (const productId of uniqueIds) {
        const sourceGroupId = state.productToGroup.get(productId);
        if (sourceGroupId !== undefined) affectedGroupIds.add(sourceGroupId);
      }

      // Сначала забираем товары из старых групп. Если группа опустела,
      // она удалится, а её название освободится для новой группы.
      removeFromOtherGroups(next, idSet, -1);
      dropEmptiedGroups(next, state.groups);
      markManual(next, affectedGroupIds);
      refreshDerivedTitles(next, state.products);

      const baseTitle = title?.trim() || defaultGroupTitle(products[0]);
      const groupTitle = uniqueGroupTitle(next, categoryId, baseTitle);
      const groupId = await addNewGroup(next, {
        title: groupTitle,
        titleRaw: products[0].goodsTitle,
        categoryId,
        categoryTitle: products[0].categoryTitle,
        productIds: sortProductIds(uniqueIds, state.products),
      });

      await commit(state.groups, next, "Створено нову групу");

      // Показываем страницу, на которой оказалась новая группа.
      const updated = get();
      const index = updated.orderedGroupIds.indexOf(groupId);
      if (index !== -1) {
        set({ page: Math.floor(index / updated.pageSize) + 1 });
      }
      return groupId;
    },

    async removeProductFromGroup(productId) {
      const state = get();
      const groupId = state.productToGroup.get(productId);
      if (groupId === undefined) return;

      const group = state.groups.get(groupId);
      if (!group || group.productIds.length === 1) return;

      const product = state.products.get(productId);
      if (!product) return;

      const next = new Map(state.groups);
      const withoutProduct = group.productIds.filter((id) => id !== productId);
      next.set(groupId, { ...group, manual: true, productIds: withoutProduct });

      await ensureOwnGroup(next, product, groupId);
      dropEmptiedGroups(next, state.groups, groupId);
      refreshDerivedTitles(next, state.products);
      await commit(state.groups, next, "Товар винесено в окрему групу");
    },

    async detachProducts(productIds) {
      const state = get();
      const uniqueIds = [...new Set(productIds)];
      const next = new Map(state.groups);
      let changed = false;

      for (const productId of uniqueIds) {
        const groupId = state.productToGroup.get(productId);
        if (groupId === undefined) continue;
        const group = next.get(groupId);
        if (!group || group.productIds.length <= 1) continue;
        const product = state.products.get(productId);
        if (!product) continue;

        next.set(groupId, {
          ...group,
          manual: true,
          productIds: group.productIds.filter((id) => id !== productId),
        });
        await ensureOwnGroup(next, product, groupId);
        changed = true;
      }

      if (!changed) return false;

      dropEmptiedGroups(next, state.groups);
      refreshDerivedTitles(next, state.products);
      await commit(state.groups, next, "Товари винесено в окремі групи");
      return true;
    },

    async deleteGroup(groupId) {
      const state = get();
      const group = state.groups.get(groupId);
      if (!group) return;

      const next = new Map(state.groups);

      for (const productId of [...group.productIds]) {
        const product = state.products.get(productId);
        if (product) await ensureOwnGroup(next, product, groupId);
      }

      next.delete(groupId);
      dropEmptiedGroups(next, state.groups);

      const selectedGroupIds = new Set(state.selectedGroupIds);
      selectedGroupIds.delete(groupId);
      const selectedProductIds = new Set(state.selectedProductIds);
      for (const productId of group.productIds) {
        selectedProductIds.delete(productId);
      }
      set({ selectedGroupIds, selectedProductIds });

      await commit(state.groups, next, "Групу видалено");
    },

    async cleanTitlesWithLlm(onProgress, options) {
      const state = get();
      const datasetId = state.activeDatasetId;
      const candidates = cleanupCandidates(state.groups.values());
      const total = candidates.length;
      if (total === 0) return emptyCleanupResult(0);

      const activeDataset = () =>
        get().datasets.find((item) => item.id === datasetId);
      if (
        options?.countRun &&
        (activeDataset()?.aiCleanupRuns ?? 0) >= MAX_AI_CLEANUP_RUNS
      ) {
        throw new Error("Ліміт ручних очищень для цього файлу вичерпано.");
      }

      // Пока шли запросы, пользователь мог переключить или удалить файл.
      const isCancelled = () => get().activeDatasetId !== datasetId;
      // Стоимость запросов к ИИ. Записывается в finally, чтобы не потерять
      // уже оплаченные запросы при раннем выходе или ошибке.
      const cost: CostMeter = { usd: 0 };
      const notConfigured = () =>
        emptyCleanupResult(total, { jevSkipped: true, skipped: true });

      set({ isLoading: true });
      try {
        let status;
        try {
          status = await fetchCleanupStatus();
        } catch (error) {
          if (error instanceof LlmNotConfiguredError) return notConfigured();
          throw error;
        }
        if (!status.configured) return notConfigured();

        if (options?.countRun && datasetId !== null) {
          const nextRuns = (activeDataset()?.aiCleanupRuns ?? 0) + 1;
          await updateDatasetCleanupRuns(datasetId, nextRuns);
          set({
            datasets: get().datasets.map((item) =>
              item.id === datasetId
                ? { ...item, aiCleanupRuns: nextRuns }
                : item,
            ),
          });
        }

        // 1. Очистка названий через LLM (с кэшем).
        const cleaned = await cleanTitles(
          buildCleanupInputs(candidates, state.products),
          status,
          cost,
          onProgress,
        );
        if (cleaned.notConfigured) return notConfigured();
        if (isCancelled()) {
          return emptyCleanupResult(total, {
            costUsd: cost.usd,
            failed: total,
          });
        }

        // 2. Цвета из названий — по желанию.
        let products = state.products;
        let colorsSuggested = 0;
        if (options?.suggestColors) {
          const titleColors = new Map<number, string | undefined>();
          for (const group of state.groups.values()) {
            titleColors.set(
              group.id,
              cleaned.results.get(String(group.id))?.color,
            );
          }
          const applied = applySuggestedColors(
            state.groups.values(),
            state.products,
            titleColors,
          );
          if (applied.changed.length > 0) {
            products = applied.products;
            colorsSuggested = applied.count;
            await putProducts(applied.changed);
          }
        }

        // 3. Новые названия и слияние совпавших.
        let next = new Map(state.groups);
        const cleanedCount = applyCleanedTitles(
          next,
          candidates,
          cleaned.results,
        );
        const merged = mergeIdenticalTitles(next, state.products);

        // 4. Группы с одинаковым полным артикулом в одной категории и бренде
        // объединяем без Jev. Общую базу артикула проверяет Jev.
        const articleMerged = mergeGroupsByArticleCode(next, state.products);
        next = articleMerged.groups;
        const codeMerged = articleMerged.merged;

        // 5. Jev проверяет пары с разными названиями, но, возможно, одной
        // моделью.
        const jev = await runJevStage(next, state.products, cost, {
          onProgress: options?.onModelProgress,
          isCancelled,
        });
        const jevCounts = {
          jevSkipped: jev.skipped,
          jevFailed: jev.failed,
          jevCandidates: jev.candidates,
          jevPairs: jev.pairs,
          jevAnswered: jev.answered,
        };
        if (jev.cancelled) {
          return emptyCleanupResult(total, {
            costUsd: cost.usd,
            failed: total,
            ...jevCounts,
          });
        }

        let modelMerged = 0;
        let suggestions: MergeSuggestion[] = [];
        if (jev.decisions.length > 0) {
          const applied = applyJevDecisions(
            next,
            jev.decisions,
            state.products,
          );
          next = applied.groups;
          modelMerged = applied.merged;
          suggestions = applied.suggestions;
        }

        // 6. Состав групп окончательный: в названии остаётся только общая
        // часть артикулов. Не раньше, иначе разные модели могли бы совпасть.
        const codesTrimmed = applyCommonCodes(
          next,
          state.products,
          // Без ответа LLM в названии остались цвет и размер — не трогаем,
          // чтобы оно не выглядело очищенным.
          candidates
            .map((group) => group.id)
            .filter((id) => cleaned.results.has(String(id))),
        );

        if (
          cleanedCount > 0 ||
          merged > 0 ||
          codeMerged > 0 ||
          modelMerged > 0 ||
          codesTrimmed > 0
        ) {
          await commit(
            state.groups,
            next,
            modelMerged > 0
              ? "Назви очищено, групи об’єднано за моделлю"
              : codeMerged > 0
                ? "Назви очищено, групи об’єднано за артикулом"
                : "Назви очищено ШІ",
          );
          // После автоматической обработки названия изменились, а порядок
          // групп остался от исходных — показываем список так же, как это
          // делает кнопка «Пересортувати». Ручные переименования по-прежнему
          // не двигают группы.
          get().resort();
        }
        set({ mergeSuggestions: suggestions, products });

        return {
          total,
          cleaned: cleanedCount,
          merged,
          codeMerged,
          modelMerged,
          colorsSuggested,
          costUsd: cost.usd,
          suggestions,
          failed: cleaned.failed,
          ...jevCounts,
          skipped: false,
        };
      } finally {
        const costUsd = cost.usd;
        if (costUsd > 0 && datasetId !== null) {
          try {
            await updateDatasetAiCost(datasetId, costUsd);
            set({
              datasets: get().datasets.map((dataset) =>
                dataset.id === datasetId
                  ? {
                      ...dataset,
                      aiCostUsd: (dataset.aiCostUsd ?? 0) + costUsd,
                    }
                  : dataset,
              ),
            });
          } catch (error) {
            console.error("[cleanup] не вдалося зберегти вартість ШІ:", error);
          }
        }
        set({ isLoading: false });
      }
    },

    async resetGroupTitle(groupId) {
      const state = get();
      const group = state.groups.get(groupId);
      if (!group) return false;
      const title = capitalizeTitle(unescapeTitle(group.titleRaw.trim()));
      if (!title) return false;

      const titleKey = normalizeTitle(title);
      const next = new Map(state.groups);
      next.set(groupId, {
        ...group,
        title,
        titleKey,
        titleSource: "derived",
        manual: true,
      });

      const duplicates = [...next.values()].filter(
        (candidate) =>
          candidate.id !== groupId &&
          candidate.categoryId === group.categoryId &&
          candidate.titleKey === titleKey &&
          candidate.titleSource !== "manual",
      );
      absorbDuplicates(next, groupId, duplicates, state.products, state.groups);

      await commit(state.groups, next, "Назву групи відновлено");
      return true;
    },

    async applyMergeSuggestion(aId, bId) {
      const state = get();
      const a = state.groups.get(aId);
      const b = state.groups.get(bId);
      if (!a || !b || a.id === b.id) return false;

      const [target, source] =
        a.number <= b.number ? [a, b] : [b, a];
      const ok = await get().mergeGroups([source.id], target.id);
      if (!ok) return false;

      set({
        mergeSuggestions: get().mergeSuggestions.filter(
          (suggestion) =>
            !(
              (suggestion.aId === aId && suggestion.bId === bId) ||
              (suggestion.aId === bId && suggestion.bId === aId)
            ),
        ),
      });
      return true;
    },

    dismissMergeSuggestion(aId, bId) {
      set({
        mergeSuggestions: get().mergeSuggestions.filter(
          (suggestion) =>
            !(
              (suggestion.aId === aId && suggestion.bId === bId) ||
              (suggestion.aId === bId && suggestion.bId === aId)
            ),
        ),
      });
    },

    clearMergeSuggestions() {
      set({ mergeSuggestions: [] });
    },

    async undo() {
      const state = get();
      const entry = state.undoStack[state.undoStack.length - 1];
      if (!entry) return false;

      // Восстанавливаем состояние через дифф: отменяем изменения, возвращаем удалённые
      // группы и убираю добавленные в этой операции группы.
      const restored = new Map(state.groups);
      for (const [id, previousGroup] of entry.changes) {
        restored.set(id, previousGroup);
      }
      for (const [id, previousGroup] of entry.deletedGroups) {
        restored.set(id, previousGroup);
      }
      for (const id of entry.addedIds) {
        restored.delete(id);
      }

      // Синхронизируем с IndexedDB.
      await persistDiff(state.groups, restored);

      const datasetId = state.activeDatasetId;
      const datasets =
        datasetId === null
          ? state.datasets
          : state.datasets.map((dataset) =>
              dataset.id === datasetId
                ? { ...dataset, groupCount: restored.size }
                : dataset,
            );

      set({
        groups: restored,
        orderedGroupIds: buildStableOrder(
          entry.orderedGroupIds,
          restored,
          state.sortBy,
        ),
        productToGroup: buildProductToGroup([...restored.values()]),
        datasets,
        undoStack: state.undoStack.slice(0, -1),
        selectedGroupIds: new Set(),
        selectedProductIds: new Set(),
        lastSavedAt: Date.now(),
      });

      if (datasetId !== null) {
        await updateDatasetCounts(datasetId, restored.size);
      }
      return true;
    },
      };
    },
    {
      name: "ccc-filters-v1",
      version: 1,
      storage: filterStorage,
      partialize: (state) => ({
        filtersByDataset: state.filtersByDataset,
        groupExpandedByDataset: state.groupExpandedByDataset,
      }),
    },
  ),
);

/* ───────────────  Селекторы  ─────────────── */

/** Сравнение групп для выбранного режима сортировки. */
function compareGroups(a: Group, b: Group, sortBy: SortBy): number {
  switch (sortBy) {
    case "title":
      return compareUk(a.title, b.title);
    case "count":
      return b.productIds.length - a.productIds.length;
    case "category":
      return compareByCategoryAndTitle(a, b);
    default:
      return a.order - b.order;
  }
}

/** Полный порядок групп по выбранной сортировке. */
function orderGroupIds(
  groups: Map<number, Group>,
  sortBy: SortBy,
): number[] {
  return [...groups.values()]
    .sort((a, b) => compareGroups(a, b, sortBy))
    .map((group) => group.id);
}

/**
 * Сохраняет прежний порядок уже показанных групп и вставляет новые группы
 * на место по текущей сортировке. Благодаря этому переименование не двигает
 * группу, а созданная группа не оказывается в случайном месте.
 */
function buildStableOrder(
  previousIds: number[],
  groups: Map<number, Group>,
  sortBy: SortBy,
): number[] {
  const ordered: number[] = [];
  const used = new Set<number>();

  for (const id of previousIds) {
    if (!groups.has(id) || used.has(id)) continue;
    ordered.push(id);
    used.add(id);
  }

  const newGroups = [...groups.values()]
    .filter((group) => !used.has(group.id))
    .sort((a, b) => compareGroups(a, b, sortBy));

  for (const group of newGroups) {
    let index = ordered.length;
    for (let i = 0; i < ordered.length; i++) {
      const existing = groups.get(ordered[i]);
      if (existing && compareGroups(group, existing, sortBy) < 0) {
        index = i;
        break;
      }
    }
    ordered.splice(index, 0, group.id);
  }

  return ordered;
}

/**
 * Отсортированные и отфильтрованные группы активного датасета.
 *
 * Селекторы берут из стора только стабильные ссылки (Map, строки), а
 * производные данные считаются в useMemo. Если отдавать наружу новые
 * объекты/массивы, `useSyncExternalStore` будет считать снимок изменившимся
 * на каждом рендере и уйдёт в бесконечный цикл.
 *
 * Порядок групп «замораживается» между изменениями данных: если
 * переименовать группу, она не перескочит на новое место в отсортированном
 * списке. Полная пересортировка происходит при смене режима сортировки,
 * загрузке/смене файла или по кнопке «Пересортировать».
 */
/**
 * Видимые группы. `search` — запрос вместо текущего из стора (экран
 * группировки передаёт отложенный, чтобы ввод не ждал перерисовки).
 */
export function useVisibleGroups(search?: string): Group[] {
  const groups = useAppStore((s) => s.groups);
  const products = useAppStore((s) => s.products);
  const orderedGroupIds = useAppStore((s) => s.orderedGroupIds);
  const sortBy = useAppStore((s) => s.sortBy);
  const storeSearch = useAppStore((s) => s.search);
  const query = search ?? storeSearch;
  const categoryFilter = useAppStore((s) => s.categoryFilter);
  const quickFilter = useAppStore((s) => s.quickFilter);

  return useMemo(
    () =>
      filterVisibleGroups({
        groups,
        products,
        orderedGroupIds,
        sortBy,
        search: query,
        categoryFilter,
        quickFilter,
      }),
    [
      groups,
      products,
      orderedGroupIds,
      sortBy,
      query,
      categoryFilter,
      quickFilter,
    ],
  );
}

/** Товары группы в порядке исходного файла. */
export function useGroupProducts(group: Group | undefined): Product[] {
  const products = useAppStore((s) => s.products);
  const productIds = group?.productIds;
  return useMemo(() => {
    if (!productIds) return [];
    return sortGroupProducts(
      productIds
        .map((id) => products.get(id))
        .filter((p): p is Product => p !== undefined),
    );
  }, [products, productIds]);
}

/** Выбранные товары в порядке исходного файла. */
export function useSelectedProducts(): Product[] {
  const products = useAppStore((s) => s.products);
  const selectedProductIds = useAppStore((s) => s.selectedProductIds);

  return useMemo(
    () =>
      [...selectedProductIds]
        .map((id) => products.get(id))
        .filter((p): p is Product => p !== undefined)
        .sort((a, b) => a.order - b.order),
    [products, selectedProductIds],
  );
}

/** Список категорий с количеством групп. */
export function useCategories() {
  const groups = useAppStore((s) => s.groups);

  return useMemo(() => {
    const map = new Map<
      string,
      { id: string; title: string; count: number }
    >();
    for (const group of groups.values()) {
      const existing = map.get(group.categoryId);
      if (existing) existing.count++;
      else
        map.set(group.categoryId, {
          id: group.categoryId,
          title: group.categoryTitle || UNCATEGORIZED,
          count: 1,
        });
    }
    return [...map.values()].sort((a, b) => compareUk(a.title, b.title));
  }, [groups]);
}

/** Счётчики для тулбара. */
export function useCounters() {
  const products = useAppStore((s) => s.products);
  const groups = useAppStore((s) => s.groups);

  return useMemo(() => {
    const groupList = [...groups.values()];
    return {
      products: products.size,
      groups: groupList.length,
      singles: groupList.filter((g) => g.productIds.length === 1).length,
      productsWithoutPhotos: [...products.values()].filter(
        (p) => p.imageUrls.length === 0,
      ).length,
    };
  }, [products, groups]);
}
