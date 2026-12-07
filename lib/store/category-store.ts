"use client";

import { useMemo } from "react";
import { create } from "zustand";

import { parseCategoryCsv } from "@/lib/csv/import-worker";
import { groupProducts } from "@/lib/csv/group";
import { compareCategories } from "@/lib/category/dictionary";
import { seedCategories } from "@/lib/category/seed";
import {
  addCategoryClusters,
  deleteCategoryClusters,
  deleteDataset as dbDeleteDataset,
  getSetting,
  loadCategories,
  loadCategoryClusters,
  loadDatasets,
  loadProducts,
  putCategoryClusters,
  renameDataset as dbRenameDataset,
  putProducts,
  saveCategory,
  saveDataset,
  setSetting,
  deleteCategories,
  updateDatasetClusterCount,
} from "@/lib/db/idb";
import {
  applyReplacementsToTitle,
  computeWordReplacements,
} from "@/lib/title-rename";
import { datasetNameFromProducts } from "@/lib/dataset-name";
import { stripTableFileExtension } from "@/lib/file-name";
import { defaultGroupTitle } from "@/lib/grouping/cluster";
import { saveGroupedDataset } from "@/lib/grouping/persist";
import {
  DEFAULT_CARD_WIDTH,
  isCardWidth,
  normalizeCardWidth,
  type CardWidth,
} from "@/lib/card-size";
import { compareUk } from "@/lib/compare";
import {
  productCategoryId,
  productCategoryTitle,
  sortProductIds,
  UNCATEGORIZED,
} from "@/lib/product";
import { toggleInSet } from "@/lib/set";
import {
  CATEGORY_ACTIVE_DATASET_KEY,
  CATEGORY_CARD_SIZE_KEY,
  GROUPING_ACTIVE_DATASET_KEY,
} from "@/lib/settings-keys";
import type {
  CategoryCluster,
  CategoryEntry,
  CategoryRef,
  Dataset,
  NewCategoryCluster,
  Product,
} from "@/lib/types";

const UNDO_LIMIT = 20;

/**
 * Запись истории отмены — только разница, а не снимок всего файла.
 * Хранит прежние версии изменённых записей.
 */
interface CategoryUndoEntry {
  label: string;
  datasetId: number;
  /** Прежние версии изменённых и удалённых кластеров: id → кластер. */
  previousClusters: Map<number, CategoryCluster>;
  /** Кластеры, созданные операцией: при отмене удаляются. */
  addedClusterIds: number[];
  /** Прежние версии изменённых товаров: id → товар. */
  previousProducts: Map<number, Product>;
}

/** Прежние версии записей, которые изменились или исчезли в `after`. */
function previousVersions<T>(
  before: Map<number, T>,
  after: Map<number, T>,
): Map<number, T> {
  const previous = new Map<number, T>();
  for (const [id, item] of before) {
    if (after.get(id) !== item) previous.set(id, item);
  }
  return previous;
}

/** Псевдокатегория для смешанных групп без решения. */
export const ATTENTION_SECTION_ID = "__attention__";

/** Категория, в карточке которой должна показываться группа. */
export function effectiveCategoryId(
  cluster: CategoryCluster,
  products: Map<number, Product>,
): string {
  if (cluster.targetCategoryId) return cluster.targetCategoryId;
  const categories = clusterCategories(cluster, products);
  if (categories.length > 1) return ATTENTION_SECTION_ID;
  return categories[0]?.id ?? "";
}

/** Категория товаров кластера и сколько товаров в ней. */
export interface ClusterCategoryCount {
  id: string;
  title: string;
  count: number;
}

/** Производные данные кластера, которые нужны экрану и счётчикам. */
interface ClusterStats {
  categories: ClusterCategoryCount[];
  /** Сколько товаров изменят категорию или название. */
  changedProducts: number;
}

/**
 * Кэш статистики: Map товаров → кластер → статистика. Кластеры и Map
 * товаров при любом изменении заменяются новыми объектами, поэтому кэш по
 * ссылкам сбрасывается сам, а WeakMap не держит старые версии в памяти.
 * Так хуки секций, счётчиков и карточек не пересчитывают одно и то же.
 */
const statsCache = new WeakMap<
  Map<number, Product>,
  WeakMap<CategoryCluster, ClusterStats>
>();

function clusterStats(
  cluster: CategoryCluster,
  products: Map<number, Product>,
): ClusterStats {
  let byCluster = statsCache.get(products);
  if (!byCluster) {
    byCluster = new WeakMap();
    statsCache.set(products, byCluster);
  }
  const cached = byCluster.get(cluster);
  if (cached) return cached;

  const counts = new Map<string, ClusterCategoryCount>();
  let changedProducts = 0;
  for (const productId of cluster.productIds) {
    const product = products.get(productId);
    if (!product) continue;
    const id = productCategoryId(product);
    const existing = counts.get(id);
    if (existing) existing.count++;
    else {
      counts.set(id, {
        id,
        title: productCategoryTitle(product) || UNCATEGORIZED,
        count: 1,
      });
    }
    if (isProductChanged(cluster, product)) changedProducts++;
  }

  const stats: ClusterStats = {
    categories: [...counts.values()].sort((a, b) =>
      compareUk(a.title, b.title),
    ),
    changedProducts,
  };
  byCluster.set(cluster, stats);
  return stats;
}

/**
 * Категории, которые сейчас есть у товаров кластера. Результат кэшируется —
 * не изменяйте возвращённый массив.
 */
export function clusterCategories(
  cluster: CategoryCluster,
  products: Map<number, Product>,
): readonly ClusterCategoryCount[] {
  return clusterStats(cluster, products).categories;
}

/** Категория, которая уйдёт в экспорт для товара. */
export function targetCategoryFor(
  cluster: CategoryCluster | undefined,
  product: Product,
): { id: string; title: string } {
  if (cluster?.targetCategoryId) {
    return {
      id: cluster.targetCategoryId,
      title:
        cluster.targetCategoryTitle ||
        product.originalCategoryTitle ||
        product.categoryTitle ||
        UNCATEGORIZED,
    };
  }
  return {
    id: productCategoryId(product),
    title: productCategoryTitle(product),
  };
}

/** Переносится ли товар в другую категорию решением по кластеру. */
export function isCategoryChanged(
  cluster: CategoryCluster,
  product: Product,
): boolean {
  return (
    Boolean(cluster.targetCategoryId) &&
    productCategoryId(product) !== cluster.targetCategoryId
  );
}

/** Изменится ли у товара категория или название относительно исходных. */
export function isProductChanged(
  cluster: CategoryCluster,
  product: Product,
): boolean {
  const titleChanged =
    product.goodsTitle !== (product.originalGoodsTitle ?? product.goodsTitle) ||
    product.goodsTitleUk !==
      (product.originalGoodsTitleUk ?? product.goodsTitleUk);
  return isCategoryChanged(cluster, product) || titleChanged;
}

/** Менялась ли категория кластера или название любого товара относительно исходной. */
export function isClusterChanged(
  cluster: CategoryCluster,
  products: Map<number, Product>,
): boolean {
  return clusterStats(cluster, products).changedProducts > 0;
}

/** Сколько товаров кластера изменят категорию или название. */
export function changedProductsCount(
  clusters: Iterable<CategoryCluster>,
  products: Map<number, Product>,
): number {
  let count = 0;
  for (const cluster of clusters) {
    count += clusterStats(cluster, products).changedProducts;
  }
  return count;
}

/** Название кластера по первому товару. */
function clusterTitle(
  productIds: number[],
  products: Map<number, Product>,
): string {
  const first = productIds
    .map((id) => products.get(id))
    .filter((product): product is Product => product !== undefined)
    .sort((a, b) => a.order - b.order)[0];
  return first ? defaultGroupTitle(first) : "Нова група";
}

/** Следующий свободный номер кластера. */
function nextClusterNumber(clusters: Map<number, CategoryCluster>): number {
  return Math.max(0, ...[...clusters.values()].map((cluster) => cluster.number)) + 1;
}

/** Следующий свободный порядок кластера. */
function nextClusterOrder(clusters: Map<number, CategoryCluster>): number {
  return Math.max(0, ...[...clusters.values()].map((cluster) => cluster.order)) + 1;
}

/** Обновляет счётчик кластеров в локальном списке файлов. */
function withClusterCount(
  datasets: Dataset[],
  datasetId: number,
  clusterCount: number,
): Dataset[] {
  return datasets.map((dataset) =>
    dataset.id === datasetId ? { ...dataset, clusterCount } : dataset,
  );
}

function isCategoryDataset(dataset: Dataset): boolean {
  return dataset.stage === "categories";
}

function resetState() {
  return {
    activeDatasetId: null,
    products: new Map<number, Product>(),
    clusters: new Map<number, CategoryCluster>(),
    selectedClusterIds: new Set<number>(),
    undoStack: [] as CategoryUndoEntry[],
  };
}

/** Результат добавления категории в общий справочник. */
export type CategoryAddResult = "ok" | "exists" | "invalid";

interface CategoryState {
  datasets: Dataset[];
  activeDatasetId: number | null;
  /** Глобальный справочник категорий — общий для всего сервиса. */
  dictionary: CategoryEntry[];

  products: Map<number, Product>;
  clusters: Map<number, CategoryCluster>;

  cardSize: CardWidth;
  selectedClusterIds: Set<number>;
  undoStack: CategoryUndoEntry[];
  isLoading: boolean;
  lastSavedAt: number | null;

  init: () => Promise<void>;
  switchDataset: (datasetId: number) => Promise<void>;
  importFile: (
    fileName: string,
    text: string,
    onStage?: (stage: "parsing" | "saving") => void,
  ) => Promise<{ datasetId: number; clusterCount: number }>;
  removeDataset: (datasetId: number) => Promise<void>;
  renameDataset: (datasetId: number, name: string) => Promise<boolean>;
  addCategory: (id: string, title: string) => Promise<CategoryAddResult>;
  /** Удаляет все категории, добавленные пользователем вручную. */
  clearUserCategories: () => Promise<number>;

  setCardSize: (value: CardWidth) => void;

  toggleClusterSelection: (clusterId: number) => void;
  addClusterSelection: (clusterIds: number[]) => void;
  removeClusterSelection: (clusterIds: number[]) => void;
  clearClusterSelection: () => void;

  setClusterTarget: (
    clusterId: number,
    categoryId: string | null,
    categoryTitle: string | null,
  ) => Promise<boolean>;
  renameClusterProducts: (
    clusterId: number,
    clusterTitleRu: string,
    clusterTitleUk?: string,
    productUpdates?: Map<
      number,
      { goodsTitle: string; goodsTitleUk?: string }
    >,
  ) => Promise<boolean>;
  /** Массовая замена подстроки в названиях товаров выбранных кластеров. */
  renameClustersBatch: (
    clusterIds: number[],
    findText: string,
    replaceText: string,
    options?: { titleRu?: boolean; titleUk?: boolean; useRegex?: boolean },
  ) => Promise<number>;
  /** Меняет цвет у отдельных наборов товаров кластера (по цветовым блокам). */
  updateClusterColors: (
    clusterId: number,
    updates: { productIds: number[]; color: string | null }[],
  ) => Promise<boolean>;
  moveClustersToCategory: (
    clusterIds: number[],
    categoryId: string,
    categoryTitle: string,
  ) => Promise<number>;
  splitClusterByCategory: (clusterId: number) => Promise<boolean>;
  detachProducts: (clusterId: number, productIds: number[]) => Promise<boolean>;
  mergeClusters: (firstId: number, secondId: number) => Promise<boolean>;
  undo: () => Promise<boolean>;

  transitionToGrouping: () => Promise<number | null>;
}

export const useCategoryStore = create<CategoryState>((set, get) => {
  /**
   * Добавляет запись в историю отмены. Вызывается после `set()` с новым
   * состоянием: разница считается между `before` и текущим состоянием.
   */
  const recordUndo = (
    before: Map<number, CategoryCluster>,
    label: string,
    beforeProducts?: Map<number, Product>,
  ) => {
    const state = get();
    if (state.activeDatasetId === null) return;
    const entry: CategoryUndoEntry = {
      label,
      datasetId: state.activeDatasetId,
      previousClusters: previousVersions(before, state.clusters),
      addedClusterIds: [...state.clusters.keys()].filter(
        (id) => !before.has(id),
      ),
      previousProducts: beforeProducts
        ? previousVersions(beforeProducts, state.products)
        : new Map(),
    };
    set({ undoStack: [...state.undoStack, entry].slice(-UNDO_LIMIT) });
  };

  return {
  datasets: [],
  activeDatasetId: null,
  dictionary: [],
  products: new Map(),
  clusters: new Map(),
  cardSize: DEFAULT_CARD_WIDTH,
  selectedClusterIds: new Set(),
  undoStack: [],
  isLoading: false,
  lastSavedAt: null,

  async init() {
    const storedCardSize = await getSetting<number>(CATEGORY_CARD_SIZE_KEY);
    if (isCardWidth(storedCardSize)) {
      set({ cardSize: storedCardSize });
    }

    // Справочник категорий общий для всего сервиса, поэтому при загрузке
    // страницы он сверяется с categorise.json и читается из IndexedDB.
    const [allDatasets, dictionary] = await Promise.all([
      loadDatasets(),
      seedCategories().then(() => loadCategories()),
    ]);
    const datasets = allDatasets.filter(isCategoryDataset);
    set({ datasets, dictionary: [...dictionary].sort(compareCategories) });
    if (datasets.length === 0) return;

    const storedId = await getSetting<number>(CATEGORY_ACTIVE_DATASET_KEY);
    const stored =
      typeof storedId === "number" &&
      datasets.some((dataset) => dataset.id === storedId)
        ? datasets.find((dataset) => dataset.id === storedId)
        : undefined;
    await get().switchDataset(stored?.id ?? datasets[0].id);
  },

  async switchDataset(datasetId) {
    const dataset = get().datasets.find((item) => item.id === datasetId);
    if (!dataset) return;

    set({ isLoading: true });
    try {
      const [storedProducts, storedClusters] = await Promise.all([
        loadProducts(datasetId),
        loadCategoryClusters(datasetId),
      ]);

      // В файлах, созданных до появления исходной категории, она совпадает
      // с текущей.
      const products = storedProducts.map((product) =>
        product.originalCategoryId === undefined
          ? {
              ...product,
              originalCategoryId: product.categoryId,
              originalCategoryTitle: product.categoryTitle,
            }
          : product,
      );

      set({
        activeDatasetId: datasetId,
        products: new Map(products.map((product) => [product.id, product])),
        clusters: new Map(
          storedClusters.map((cluster) => [cluster.id, cluster]),
        ),
        selectedClusterIds: new Set(),
        undoStack: [],
        lastSavedAt: Date.now(),
      });
      await setSetting(CATEGORY_ACTIVE_DATASET_KEY, datasetId);
    } finally {
      set({ isLoading: false });
    }
  },

  async importFile(fileName, text, onStage) {
    set({ isLoading: true });
    try {
      onStage?.("parsing");
      const parsed = await parseCategoryCsv(text);
      onStage?.("saving");

      const importedAt = Date.now();
      const datasetName = datasetNameFromProducts(parsed.products, importedAt);
      const draft: Omit<Dataset, "id"> = {
        name: datasetName,
        importedAt,
        rowCount: parsed.products.length,
        groupCount: parsed.clusters.length,
        clusterCount: parsed.clusters.length,
        autoMergedCount: 0,
        columnMap: parsed.columnMap,
        header: parsed.header,
        stage: "categories",
        flow: "categories",
      };

      // Датасет, товары и кластеры — одной транзакцией.
      const saved = await saveDataset(
        draft,
        parsed.products,
        [],
        parsed.clusters.map((cluster) => ({
          number: cluster.number,
          title: cluster.title,
          titleUk: cluster.titleUk,
          order: cluster.order,
          memberIndexes: cluster.memberIndexes,
          targetCategoryId: null,
          targetCategoryTitle: null,
        })),
      );
      const clusters = saved.clusters;
      const products = saved.products;
      const datasets = (await loadDatasets()).filter(isCategoryDataset);

      set({
        datasets,
        activeDatasetId: saved.datasetId,
        products: new Map(products.map((product) => [product.id, product])),
        clusters: new Map(clusters.map((cluster) => [cluster.id, cluster])),
        selectedClusterIds: new Set(),
        undoStack: [],
        lastSavedAt: Date.now(),
      });
      await setSetting(CATEGORY_ACTIVE_DATASET_KEY, saved.datasetId);

      return {
        datasetId: saved.datasetId,
        clusterCount: clusters.length,
      };
    } finally {
      set({ isLoading: false });
    }
  },

  async removeDataset(datasetId) {
    const state = get();
    const datasets = state.datasets.filter((dataset) => dataset.id !== datasetId);
    const wasActive = state.activeDatasetId === datasetId;
    set({ datasets, isLoading: true });

    try {
      if (wasActive) {
        if (datasets.length > 0) await get().switchDataset(datasets[0].id);
        else set(resetState());
      }
      await dbDeleteDataset(datasetId);
    } finally {
      set({ isLoading: false });
    }
  },

  async renameDataset(datasetId, name) {
    const value = name.trim();
    if (!value) return false;
    if (!get().datasets.some((item) => item.id === datasetId)) return false;
    await dbRenameDataset(datasetId, value);
    set({
      datasets: get().datasets.map((item) =>
        item.id === datasetId ? { ...item, name: value } : item,
      ),
    });
    return true;
  },

  /**
   * Добавляет категорию в общий справочник сервиса — она не привязана к файлу
   * и будет доступна везде.
   */
  async addCategory(id, title) {
    const categoryId = id.trim();
    const categoryTitle = title.trim();
    if (!categoryId || !categoryTitle) return "invalid";

    const state = get();
    if (state.dictionary.some((item) => item.id === categoryId)) {
      return "exists";
    }

    const entry: CategoryEntry = {
      id: categoryId,
      title: categoryTitle,
      source: "user",
    };
    await saveCategory(entry);
    set({
      dictionary: [...state.dictionary, entry].sort(compareCategories),
    });
    return "ok";
  },

  async clearUserCategories() {
    const state = get();
    const userEntries = state.dictionary.filter(
      (item) => item.source === "user",
    );
    if (userEntries.length === 0) return 0;
    await deleteCategories(userEntries.map((item) => item.id));
    set({
      dictionary: state.dictionary.filter((item) => item.source !== "user"),
    });
    return userEntries.length;
  },

  setCardSize(value) {
    const cardSize = normalizeCardWidth(value);
    set({ cardSize });
    void setSetting(CATEGORY_CARD_SIZE_KEY, cardSize);
  },

  toggleClusterSelection(clusterId) {
    set({ selectedClusterIds: toggleInSet(get().selectedClusterIds, clusterId) });
  },

  addClusterSelection(clusterIds) {
    const next = new Set(get().selectedClusterIds);
    for (const id of clusterIds) next.add(id);
    set({ selectedClusterIds: next });
  },

  removeClusterSelection(clusterIds) {
    const next = new Set(get().selectedClusterIds);
    for (const id of clusterIds) next.delete(id);
    set({ selectedClusterIds: next });
  },

  clearClusterSelection() {
    set({ selectedClusterIds: new Set() });
  },

  async setClusterTarget(clusterId, categoryId, categoryTitle) {
    const state = get();
    const before = state.clusters;
    const cluster = state.clusters.get(clusterId);
    if (!cluster) return false;
    const updated: CategoryCluster = {
      ...cluster,
      targetCategoryId: categoryId,
      targetCategoryTitle: categoryTitle,
      manual: true,
    };
    await putCategoryClusters([updated]);
    set({
      clusters: new Map(state.clusters).set(clusterId, updated),
      selectedClusterIds: new Set(
        [...state.selectedClusterIds].filter((id) => id !== clusterId),
      ),
      lastSavedAt: Date.now(),
    });
    recordUndo(before, "Категорію групи змінено");
    return true;
  },

  /**
   * Изменяет цвет товаров кластера по блокам: каждому набору товаров —
   * свой цвет. Товары не из этого кластера игнорируются. Заголовок кластера
   * не меняется. Все изменения — одна запись в истории отмены.
   */
  async updateClusterColors(clusterId, updates) {
    const state = get();
    const cluster = state.clusters.get(clusterId);
    if (!cluster) return false;

    const beforeClusters = state.clusters;
    const beforeProducts = state.products;
    const members = new Set(cluster.productIds);

    const nextProducts = new Map(state.products);
    const updatedProducts: Product[] = [];
    for (const { productIds, color } of updates) {
      for (const productId of productIds) {
        if (!members.has(productId)) continue;
        const product = nextProducts.get(productId);
        if (!product) continue;
        if ((product.color ?? null) === color) continue;
        const updated: Product = {
          ...product,
          color,
          colorSource: undefined,
        };
        nextProducts.set(productId, updated);
        updatedProducts.push(updated);
      }
    }

    if (updatedProducts.length === 0) return false;

    await putProducts(updatedProducts);

    set({
      products: nextProducts,
      lastSavedAt: Date.now(),
    });

    recordUndo(beforeClusters, "Змінено колір товарів групи", beforeProducts);
    return true;
  },

  /**
   * Переименовывает название кластера (RU + UA) и применяет замену ко всем
   * товарам кластера (поля goodsTitle и goodsTitleUk).
   *
   * Если передан `productUpdates`, используются именно эти значения для
   * указанных товаров (ручная правка в превью). Иначе вычисляется замена по
   * индексам слов между старым и новым названием группы.
   * Заголовок кластера тоже обновляется.
   */
  async renameClusterProducts(
    clusterId: number,
    clusterTitleRu: string,
    clusterTitleUk?: string,
    productUpdates?: Map<
      number,
      { goodsTitle: string; goodsTitleUk?: string }
    >,
  ) {
    const state = get();
    const cluster = state.clusters.get(clusterId);
    if (!cluster) return false;

    const beforeClusters = state.clusters;
    const beforeProducts = state.products;

    const nextClusters = new Map(state.clusters);
    const updatedCluster: CategoryCluster = {
      ...cluster,
      title: clusterTitleRu,
      titleUk: clusterTitleUk ?? undefined,
      manual: true,
    };
    nextClusters.set(clusterId, updatedCluster);

    const nextProducts = new Map(state.products);
    const updatedProducts: Product[] = [];

    if (productUpdates) {
      for (const [productId, updates] of productUpdates) {
        const product = nextProducts.get(productId);
        if (!product) continue;
        const updated: Product = {
          ...product,
          goodsTitle: updates.goodsTitle,
          goodsTitleUk: updates.goodsTitleUk ?? undefined,
        };
        nextProducts.set(productId, updated);
        updatedProducts.push(updated);
      }
    } else {
      const ruReplacements = computeWordReplacements(
        cluster.title,
        clusterTitleRu,
      );
      const ukReplacements = cluster.titleUk && clusterTitleUk
        ? computeWordReplacements(cluster.titleUk, clusterTitleUk)
        : [];

      if (
        ruReplacements.length === 0 &&
        (!clusterTitleUk || clusterTitleUk === cluster.titleUk)
      ) {
        return false;
      }

      for (const productId of cluster.productIds) {
        const product = nextProducts.get(productId);
        if (!product) continue;
        const updated: Product = {
          ...product,
          goodsTitle: applyReplacementsToTitle(
            product.goodsTitle,
            ruReplacements,
          ),
          goodsTitleUk: applyReplacementsToTitle(
            product.goodsTitleUk,
            ukReplacements,
          ),
        };
        nextProducts.set(productId, updated);
        updatedProducts.push(updated);
      }
    }

    if (updatedProducts.length === 0) {
      return false;
    }

    await putProducts(updatedProducts);
    await putCategoryClusters([updatedCluster]);

    set({
      clusters: nextClusters,
      products: nextProducts,
      lastSavedAt: Date.now(),
    });

    recordUndo(beforeClusters, "Перейменовано товари групи", beforeProducts);
    return true;
  },

  /**
   * Массовая замена подстроки в названиях товаров выбранных кластерів.
   *
   * Для кожного кластера беруться всі його товари, в полях goodsTitle і
   * goodsTitleUk підрядок `findText` замінюється на `replaceText`.
   * Якщо `useRegex = true`, `findText` трактується як регулярне вираження.
   * Кластери позначуються як змінені вручну (manual = true).
   *
   * Повертає кількість оновлених товарів.
   */
  async renameClustersBatch(
    clusterIds,
    findText,
    replaceText,
    options = {},
  ) {
    const state = get();
    const ids = [...new Set(clusterIds)].filter((id) =>
      state.clusters.has(id),
    );
    if (ids.length === 0 || !findText) return 0;

    const beforeClusters = state.clusters;
    const beforeProducts = state.products;

    const nextClusters = new Map(state.clusters);
    const nextProducts = new Map(state.products);
    const updatedProducts: Product[] = [];
    let updatedCount = 0;

    const { titleRu = true, titleUk = true, useRegex = false } = options;

    let regex: RegExp | null = null;
    if (useRegex) {
      try {
        const re = new RegExp(findText);
        // Замінюємо всі входження, додаючи прапорець g якщо його немає
        const flags = re.flags.includes('g') ? re.flags : 'g' + re.flags;
        regex = new RegExp(findText, flags);
      } catch {
        return 0;
      }
    }

    for (const clusterId of ids) {
      const cluster = nextClusters.get(clusterId);
      if (!cluster) continue;

      let clusterChanged = false;

      for (const productId of cluster.productIds) {
        const product = nextProducts.get(productId);
        if (!product) continue;

        let nextTitle = product.goodsTitle;
        let nextTitleUk = product.goodsTitleUk;

        if (titleRu && nextTitle) {
          nextTitle = useRegex && regex
            ? nextTitle.replace(regex, replaceText)
            : nextTitle.split(findText).join(replaceText);
        }
        if (titleUk && nextTitleUk) {
          nextTitleUk = useRegex && regex
            ? nextTitleUk.replace(regex, replaceText)
            : nextTitleUk.split(findText).join(replaceText);
        }

        const titleChanged = nextTitle !== product.goodsTitle;
        const titleUkChanged = nextTitleUk !== product.goodsTitleUk;

        if (!titleChanged && !titleUkChanged) continue;

        const updated: Product = {
          ...product,
          goodsTitle: titleChanged ? nextTitle : product.goodsTitle,
          goodsTitleUk: titleUkChanged ? nextTitleUk : product.goodsTitleUk,
        };
        nextProducts.set(productId, updated);
        updatedProducts.push(updated);
        updatedCount++;
        clusterChanged = true;
      }

      // Перерахувати назву кластера на основі першого товару (як і при створенні кластерів).
      if (clusterChanged) {
        const firstProductId = cluster.productIds[0];
        const firstProduct = nextProducts.get(firstProductId);
        if (firstProduct) {
          const newTitle = defaultGroupTitle(firstProduct);
          const updatedCluster: CategoryCluster = {
            ...nextClusters.get(clusterId)!,
            title: newTitle,
            manual: true,
          };
          nextClusters.set(clusterId, updatedCluster);
        }
      }
    }

    if (updatedCount === 0) return 0;

    await putProducts(updatedProducts);
    await putCategoryClusters([...nextClusters.values()].filter(
      (c) => ids.includes(c.id),
    ));

    set({
      clusters: nextClusters,
      products: nextProducts,
      selectedClusterIds: new Set(),
      lastSavedAt: Date.now(),
    });

    recordUndo(
      beforeClusters,
      "Масове перейменування назв товарів",
      beforeProducts,
    );
    return updatedCount;
  },

  async moveClustersToCategory(clusterIds, categoryId, categoryTitle) {
    const state = get();
    const ids = [...new Set(clusterIds)].filter((id) => state.clusters.has(id));
    if (ids.length === 0 || !categoryId) return 0;
    const before = state.clusters;

    const next = new Map(state.clusters);
    const updated: CategoryCluster[] = [];
    for (const id of ids) {
      const cluster = next.get(id);
      if (!cluster) continue;
      const changed = {
        ...cluster,
        targetCategoryId: categoryId,
        targetCategoryTitle: categoryTitle,
        manual: true,
      };
      next.set(id, changed);
      updated.push(changed);
    }
    if (updated.length === 0) return 0;

    await putCategoryClusters(updated);
    set({
      clusters: next,
      selectedClusterIds: new Set(),
      lastSavedAt: Date.now(),
    });
    recordUndo(before, "Групи перенесено");
    return updated.length;
  },

  async splitClusterByCategory(clusterId) {
    const state = get();
    const before = state.clusters;
    const cluster = state.clusters.get(clusterId);
    if (!cluster) return false;

    const buckets = new Map<string, number[]>();
    for (const productId of cluster.productIds) {
      const product = state.products.get(productId);
      if (!product) continue;
      const categoryId = productCategoryId(product);
      const list = buckets.get(categoryId);
      if (list) list.push(productId);
      else buckets.set(categoryId, [productId]);
    }
    if (buckets.size < 2) return false;

    const definitions: NewCategoryCluster[] = [];
    let order = cluster.order;
    let number = nextClusterNumber(state.clusters);
    for (const productIds of buckets.values()) {
      definitions.push({
        number,
        title: clusterTitle(productIds, state.products),
        order,
        productIds: sortProductIds(productIds, state.products),
        targetCategoryId: null,
        targetCategoryTitle: null,
        manual: true,
      });
      order++;
      number++;
    }

    const ids = await addCategoryClusters(cluster.datasetId, definitions);
    await deleteCategoryClusters([clusterId]);

    const next = new Map(state.clusters);
    next.delete(clusterId);
    const created = definitions.map((definition, index) => ({
      ...definition,
      id: ids[index],
      datasetId: cluster.datasetId,
    }));
    for (const item of created) next.set(item.id, item);

    set({
      clusters: next,
      datasets: withClusterCount(
        state.datasets,
        cluster.datasetId,
        next.size,
      ),
      selectedClusterIds: new Set(),
      lastSavedAt: Date.now(),
    });
    await updateDatasetClusterCount(cluster.datasetId, next.size);
    recordUndo(before, "Групу розділено");
    return true;
  },

  async detachProducts(clusterId, productIds) {
    const state = get();
    const before = state.clusters;
    const cluster = state.clusters.get(clusterId);
    if (!cluster) return false;
    const selected = new Set(productIds);
    const moved = cluster.productIds.filter((id) => selected.has(id));
    const remaining = cluster.productIds.filter((id) => !selected.has(id));
    if (moved.length === 0 || remaining.length === 0) return false;

    const buckets = new Map<string, number[]>();
    for (const productId of moved) {
      const product = state.products.get(productId);
      if (!product) continue;
      const categoryId = productCategoryId(product);
      const list = buckets.get(categoryId);
      if (list) list.push(productId);
      else buckets.set(categoryId, [productId]);
    }
    if (buckets.size === 0) return false;

    const updated: CategoryCluster = {
      ...cluster,
      title: clusterTitle(remaining, state.products),
      productIds: sortProductIds(remaining, state.products),
      manual: true,
    };

    let order = nextClusterOrder(state.clusters);
    let number = nextClusterNumber(state.clusters);
    const definitions: NewCategoryCluster[] = [];
    for (const ids of buckets.values()) {
      definitions.push({
        number,
        title: clusterTitle(ids, state.products),
        order,
        productIds: sortProductIds(ids, state.products),
        targetCategoryId: null,
        targetCategoryTitle: null,
        manual: true,
      });
      order++;
      number++;
    }

    await putCategoryClusters([updated]);
    const createdIds = await addCategoryClusters(
      cluster.datasetId,
      definitions,
    );

    const next = new Map(state.clusters);
    next.set(clusterId, updated);
    definitions.forEach((definition, index) => {
      const id = createdIds[index];
      next.set(id, {
        ...definition,
        id,
        datasetId: cluster.datasetId,
      });
    });

    set({
      clusters: next,
      datasets: withClusterCount(
        state.datasets,
        cluster.datasetId,
        next.size,
      ),
      selectedClusterIds: new Set(),
      lastSavedAt: Date.now(),
    });
    await updateDatasetClusterCount(cluster.datasetId, next.size);
    recordUndo(before, "Товари відокремлено");
    return true;
  },

  async mergeClusters(firstId, secondId) {
    if (firstId === secondId) return false;
    const state = get();
    const before = state.clusters;
    const first = state.clusters.get(firstId);
    const second = state.clusters.get(secondId);
    if (!first || !second) return false;

    const targetCategoryId =
      first.targetCategoryId &&
      first.targetCategoryId === second.targetCategoryId
        ? first.targetCategoryId
        : null;
    const targetCategoryTitle =
      targetCategoryId !== null &&
      first.targetCategoryTitle === second.targetCategoryTitle
        ? first.targetCategoryTitle
        : null;
    const productIds = sortProductIds(
      [...first.productIds, ...second.productIds],
      state.products,
    );
    const [target, source] =
      first.number <= second.number ? [first, second] : [second, first];
    const updated: CategoryCluster = {
      ...target,
      title: clusterTitle(productIds, state.products),
      productIds,
      targetCategoryId,
      targetCategoryTitle,
      manual: true,
    };

    await putCategoryClusters([updated]);
    await deleteCategoryClusters([source.id]);

    const next = new Map(state.clusters);
    next.set(target.id, updated);
    next.delete(source.id);

    set({
      clusters: next,
      datasets: withClusterCount(
        state.datasets,
        target.datasetId,
        next.size,
      ),
      selectedClusterIds: new Set(),
      lastSavedAt: Date.now(),
    });
    await updateDatasetClusterCount(target.datasetId, next.size);
    recordUndo(before, "Групи об’єднано");
    return true;
  },

  async undo() {
    const state = get();
    const entry = state.undoStack[state.undoStack.length - 1];
    if (!entry || entry.datasetId !== state.activeDatasetId) return false;

    const restoredClusters = new Map(state.clusters);
    for (const [id, cluster] of entry.previousClusters) {
      restoredClusters.set(id, cluster);
    }
    for (const id of entry.addedClusterIds) restoredClusters.delete(id);

    const restoredProducts = new Map(state.products);
    for (const [id, product] of entry.previousProducts) {
      restoredProducts.set(id, product);
    }

    // В IndexedDB переписываем только то, что затронула операция.
    await putCategoryClusters([...entry.previousClusters.values()]);
    await deleteCategoryClusters(entry.addedClusterIds);
    await putProducts([...entry.previousProducts.values()]);

    set({
      clusters: restoredClusters,
      products:
        entry.previousProducts.size > 0 ? restoredProducts : state.products,
      datasets: withClusterCount(
        state.datasets,
        entry.datasetId,
        restoredClusters.size,
      ),
      selectedClusterIds: new Set(),
      undoStack: state.undoStack.slice(0, -1),
      lastSavedAt: Date.now(),
    });
    await updateDatasetClusterCount(entry.datasetId, restoredClusters.size);
    return true;
  },

  async transitionToGrouping() {
    const state = get();
    const dataset =
      state.activeDatasetId === null
        ? null
        : state.datasets.find((item) => item.id === state.activeDatasetId);
    if (!dataset) return null;

    set({ isLoading: true });
    try {
      const clusterByProduct = new Map<number, CategoryCluster>();
      for (const cluster of state.clusters.values()) {
        for (const productId of cluster.productIds) {
          clusterByProduct.set(productId, cluster);
        }
      }

      const products = [...state.products.values()]
        .sort((a, b) => a.order - b.order)
        .map((product) => {
          const cluster = clusterByProduct.get(product.id);
          const target = targetCategoryFor(cluster, product);
          return {
            ...product,
            categoryId: target.id,
            categoryTitle: target.title,
          };
        });

      const { groups, autoMergedCount } = groupProducts(products);
      if (groups.length === 0) return null;

      // Товары сохраняются новыми записями: id и datasetId проставит
      // хранилище. memberIndexes групп указывают на позиции в этом массиве.
      const productsForSave = products.map((product) => {
        const { id, datasetId, ...rest } = product;
        void id;
        void datasetId;
        return rest;
      });

      const saved = await saveGroupedDataset(
        {
          name: `${stripTableFileExtension(dataset.name)} · групи.csv`,
          importedAt: Date.now(),
          rowCount: products.length,
          groupCount: groups.length,
          autoMergedCount,
          columnMap: dataset.columnMap,
          header: dataset.header,
          stage: "grouping",
          flow: "categories",
          sourceDatasetId: dataset.id,
        },
        productsForSave,
        groups,
      );
      await setSetting(GROUPING_ACTIVE_DATASET_KEY, saved.datasetId);

      return saved.datasetId;
    } finally {
      set({ isLoading: false });
    }
  },
  };
});

/** Счётчики для шапки и фильтров. */
export function useCategoryCounters() {
  const products = useCategoryStore((s) => s.products);
  const clusters = useCategoryStore((s) => s.clusters);

  return useMemo(() => {
    const list = [...clusters.values()];
    const mixed = list.filter(
      (cluster) => clusterCategories(cluster, products).length > 1,
    );
    return {
      products: products.size,
      clusters: list.length,
      mixed: mixed.length,
      attention: mixed.filter((cluster) => !cluster.targetCategoryId).length,
      changedProducts: changedProductsCount(list, products),
      changedClusters: list.filter((cluster) =>
        isClusterChanged(cluster, products),
      ).length,
    };
  }, [products, clusters]);
}

/** Секция категории на главном экране. */
export interface CategorySection {
  id: string;
  title: string;
  isAttention: boolean;
  clusters: CategoryCluster[];
  groupCount: number;
  productCount: number;
  changedCount: number;
  mixedCount: number;
}

/** Группы, разложенные по категориям, в которых их нужно показать. */
export function useCategorySections(): CategorySection[] {
  const clusters = useCategoryStore((s) => s.clusters);
  const products = useCategoryStore((s) => s.products);
  const categories = useCategoryOptions();

  return useMemo(() => {
    const byId = new Map<string, CategoryCluster[]>();
    const attention: CategoryCluster[] = [];

    for (const cluster of clusters.values()) {
      const id = effectiveCategoryId(cluster, products);
      if (id === ATTENTION_SECTION_ID) {
        attention.push(cluster);
        continue;
      }
      const list = byId.get(id);
      if (list) list.push(cluster);
      else byId.set(id, [cluster]);
    }

    const makeSection = (
      id: string,
      title: string,
      isAttention: boolean,
      list: CategoryCluster[],
    ): CategorySection => {
      const sorted = [...list].sort(
        (a, b) => compareUk(a.title, b.title) || a.number - b.number,
      );
      return {
        id,
        title,
        isAttention,
        clusters: sorted,
        groupCount: sorted.length,
        productCount: sorted.reduce(
          (sum, cluster) => sum + cluster.productIds.length,
          0,
        ),
        changedCount: sorted.filter((cluster) =>
          isClusterChanged(cluster, products),
        ).length,
        mixedCount: sorted.filter(
          (cluster) => clusterCategories(cluster, products).length > 1,
        ).length,
      };
    };

    const known = new Set(categories.map((category) => category.id));
    const sections = categories.map((category) =>
      makeSection(
        category.id,
        category.title,
        false,
        byId.get(category.id) ?? [],
      ),
    );

    for (const [id, list] of byId) {
      if (known.has(id)) continue;
      const first = list[0];
      const firstProduct = first ? products.get(first.productIds[0]) : undefined;
      sections.push(
        makeSection(
          id,
          first?.targetCategoryTitle ||
            firstProduct?.originalCategoryTitle ||
            firstProduct?.categoryTitle ||
            UNCATEGORIZED,
          false,
          list,
        ),
      );
    }

    sections.sort((a, b) => compareUk(a.title, b.title));

    const attentionSection = makeSection(
      ATTENTION_SECTION_ID,
      "Потребують уваги",
      true,
      attention,
    );

    return attention.length > 0 ? [attentionSection, ...sections] : sections;
  }, [clusters, products, categories]);
}

/** Все категории файла: из товаров и добавленные вручную. */
export function useCategoryOptions(): CategoryRef[] {
  const activeDatasetId = useCategoryStore((s) => s.activeDatasetId);
  const datasets = useCategoryStore((s) => s.datasets);
  const products = useCategoryStore((s) => s.products);

  return useMemo(() => {
    const map = new Map<string, CategoryRef>();
    for (const product of products.values()) {
      const id = productCategoryId(product);
      const title = productCategoryTitle(product) || UNCATEGORIZED;
      if (!map.has(id)) map.set(id, { id, title });
    }
    const dataset = datasets.find((item) => item.id === activeDatasetId);
    for (const category of dataset?.extraCategories ?? []) {
      map.set(category.id, category);
    }
    return [...map.values()].sort((a, b) => compareUk(a.title, b.title));
  }, [activeDatasetId, datasets, products]);
}

/**
 * Категории для выбора целевой категории: общий справочник сервиса плюс
 * категории, которых нет в справочнике, но есть в текущем файле.
 */
export function useCategoryPickerOptions(): CategoryRef[] {
  const dictionary = useCategoryStore((s) => s.dictionary);
  const options = useCategoryOptions();

  return useMemo(() => {
    const map = new Map<string, CategoryRef>();
    for (const category of dictionary) map.set(category.id, category);
    for (const category of options) {
      if (!map.has(category.id)) map.set(category.id, category);
    }
    return [...map.values()].sort(compareCategories);
  }, [dictionary, options]);
}
