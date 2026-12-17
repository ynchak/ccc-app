"use client";

import { useMemo } from "react";
import { create } from "zustand";

import { parseCategoryCsv } from "@/lib/csv/import-worker";
import { groupProducts } from "@/lib/csv/group";
import { compareCategories } from "@/lib/category/dictionary";
import { seedCategories } from "@/lib/category/seed";
import { findLinkedGrouping } from "@/lib/category/flow";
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
  ImportContext,
  NewCategoryCluster,
  Product,
} from "@/lib/types";

/**
 * Запись хранит только разницу, поэтому история может быть длинной: отметки
 * «перевірено» ставятся подряд и не должны вытеснять из неё правки.
 */
const UNDO_LIMIT = 100;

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

/** Поле товара, к которому применяется массовая замена. */
export type BatchReplaceField = "goodsTitle" | "goodsTitleUk" | "color";

/** Одна пара «найти → заменить» для поля товара. */
export interface BatchReplaceRule {
  field: BatchReplaceField;
  find: string;
  replace: string;
}

/**
 * Готовит правила к применению. Пустые «найти» пропускаются; null —
 * применять нечего или регулярное выражение некорректно.
 */
export function compileBatchRules(
  rules: BatchReplaceRule[],
  useRegex: boolean,
): { field: BatchReplaceField; apply: (value: string) => string }[] | null {
  const compiled: { field: BatchReplaceField; apply: (value: string) => string }[] = [];
  for (const rule of rules) {
    if (!rule.find) continue;
    if (useRegex) {
      let regex: RegExp;
      try {
        regex = new RegExp(rule.find, "g");
      } catch {
        return null;
      }
      compiled.push({
        field: rule.field,
        apply: (value) => value.replace(regex, rule.replace),
      });
    } else {
      compiled.push({
        field: rule.field,
        apply: (value) => value.split(rule.find).join(rule.replace),
      });
    }
  }
  return compiled.length > 0 ? compiled : null;
}

/** Что именно изменилось в кластере относительно исходного файла. */
export type ClusterChangeKind = "category" | "title" | "color" | "regrouped";

/** Порядок и подписи видов изменений для карточки. */
export const CLUSTER_CHANGE_LABELS: Record<ClusterChangeKind, string> = {
  category: "категорія",
  title: "назва",
  color: "колір",
  regrouped: "склад",
};

const CHANGE_ORDER: ClusterChangeKind[] = [
  "category",
  "title",
  "color",
  "regrouped",
];

/** Производные данные кластера, которые нужны экрану и счётчикам. */
interface ClusterStats {
  categories: ClusterCategoryCount[];
  /** Сколько товаров изменят категорию, название или цвет. */
  changedProducts: number;
  /** Виды изменений кластера в порядке CHANGE_ORDER. */
  changes: ClusterChangeKind[];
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
  const kinds = new Set<ClusterChangeKind>();
  if (cluster.regrouped) kinds.add("regrouped");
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
    const categoryChanged = isCategoryChanged(cluster, product);
    const titleChanged = isTitleChanged(product);
    const colorChanged = isColorChanged(product);
    if (categoryChanged) kinds.add("category");
    if (titleChanged) kinds.add("title");
    if (colorChanged) kinds.add("color");
    if (categoryChanged || titleChanged || colorChanged) changedProducts++;
  }

  const stats: ClusterStats = {
    categories: [...counts.values()].sort((a, b) =>
      compareUk(a.title, b.title),
    ),
    changedProducts,
    changes: CHANGE_ORDER.filter((kind) => kinds.has(kind)),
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

/** Отличается ли название товара (рус. или укр.) от исходного. */
function isTitleChanged(product: Product): boolean {
  return (
    product.goodsTitle !== (product.originalGoodsTitle ?? product.goodsTitle) ||
    product.goodsTitleUk !==
      (product.originalGoodsTitleUk ?? product.goodsTitleUk)
  );
}

/**
 * Отличается ли цвет от исходного. Сравнение то же, что в экспорте
 * (lib/export/change-rows.ts), чтобы счётчики совпадали с файлом.
 */
function isColorChanged(product: Product): boolean {
  return product.color !== (product.originalColor ?? null);
}

/** Изменится ли у товара категория, название или цвет относительно исходных. */
export function isProductChanged(
  cluster: CategoryCluster,
  product: Product,
): boolean {
  return (
    isCategoryChanged(cluster, product) ||
    isTitleChanged(product) ||
    isColorChanged(product)
  );
}

/** Что изменилось в кластере; пустой список — кластер как в исходном файле. */
export function clusterChanges(
  cluster: CategoryCluster,
  products: Map<number, Product>,
): ClusterChangeKind[] {
  return clusterStats(cluster, products).changes;
}

/** Отличается ли кластер от исходного: товары или состав группы. */
export function isClusterChanged(
  cluster: CategoryCluster,
  products: Map<number, Product>,
): boolean {
  return clusterStats(cluster, products).changes.length > 0;
}

/** Ещё не обработан: кластер не меняли и не отметили проверенным. */
export function isClusterPending(
  cluster: CategoryCluster,
  products: Map<number, Product>,
): boolean {
  return !cluster.reviewed && !isClusterChanged(cluster, products);
}

/** Сколько товаров кластера изменят категорию, название или цвет. */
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

/** Ручная правка одного товара: заданы только изменяемые поля. */
export interface ProductEdit {
  productId: number;
  goodsTitle?: string;
  goodsTitleUk?: string;
  /** Пустая строка или null очищает цвет. */
  color?: string | null;
}

/** Товар с применённой правкой; без изменений возвращается тот же объект. */
export function applyProductEdit(product: Product, edit: ProductEdit): Product {
  // Пустое название RU не сохраняется: товар без названия не бывает.
  const goodsTitle = edit.goodsTitle?.trim() || product.goodsTitle;
  const goodsTitleUk =
    edit.goodsTitleUk === undefined
      ? product.goodsTitleUk
      : edit.goodsTitleUk.trim() || undefined;
  const color =
    edit.color === undefined
      ? (product.color ?? null)
      : edit.color?.trim() || null;

  const titleChanged = goodsTitle !== product.goodsTitle;
  const titleUkChanged = (goodsTitleUk ?? "") !== (product.goodsTitleUk ?? "");
  const colorChanged = color !== (product.color ?? null);
  if (!titleChanged && !titleUkChanged && !colorChanged) return product;

  return {
    ...product,
    goodsTitle,
    goodsTitleUk,
    color,
    // Цвет, проставленный вручную, больше не подсказка.
    colorSource: colorChanged ? undefined : product.colorSource,
  };
}

function resetState() {
  return {
    activeDatasetId: null,
    linkedGroupingId: null,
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
  /**
   * Группировка, собранная из активного файла. Пока она есть, категории
   * зафиксированы: правки запрещены, переход открывает её же.
   */
  linkedGroupingId: number | null;

  init: () => Promise<void>;
  switchDataset: (datasetId: number) => Promise<void>;
  importFile: (
    fileName: string,
    text: string,
    onStage?: (stage: "parsing" | "saving") => void,
    context?: ImportContext,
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
  /**
   * Сохраняет ручные правки товаров группы (названия RU/UA, цвет) одной
   * записью в истории отмены. Возвращает число изменённых товаров.
   */
  editClusterProducts: (
    clusterId: number,
    edits: ProductEdit[],
  ) => Promise<number>;
  /**
   * Меняет цвет товарам из разных групп: каждому набору — свой цвет.
   * Одна запись в истории отмены. Возвращает число изменённых товаров.
   */
  recolorProducts: (
    changes: { productIds: number[]; color: string | null }[],
  ) => Promise<number>;
  /** Массовая замена в названиях и цвете товаров выбранных кластеров. */
  replaceInClustersBatch: (
    clusterIds: number[],
    rules: BatchReplaceRule[],
    options?: { useRegex?: boolean },
  ) => Promise<number>;
  /** Массовая замена подстроки в названиях товаров выбранных кластеров. */
  renameClustersBatch: (
    clusterIds: number[],
    findText: string,
    replaceText: string,
    options?: { titleRu?: boolean; titleUk?: boolean; useRegex?: boolean },
  ) => Promise<number>;
  moveClustersToCategory: (
    clusterIds: number[],
    categoryId: string,
    categoryTitle: string,
  ) => Promise<number>;
  /**
   * Ставит или снимает отметку «перевірено». Возвращает число групп, у
   * которых отметка изменилась.
   */
  setClustersReviewed: (
    clusterIds: number[],
    reviewed: boolean,
  ) => Promise<number>;
  splitClusterByCategory: (clusterId: number) => Promise<boolean>;
  detachProducts: (clusterId: number, productIds: number[]) => Promise<boolean>;
  mergeClusters: (firstId: number, secondId: number) => Promise<boolean>;
  undo: () => Promise<boolean>;

  transitionToGrouping: () => Promise<number | null>;
  /** Снимает фиксацию: удаляет связанную группировку вместе с её правками. */
  unlockCategories: () => Promise<boolean>;
}

export const useCategoryStore = create<CategoryState>((set, get) => {
  /** Первая загрузка из IndexedDB; повторные вызовы init ждут её. */
  let initPromise: Promise<void> | null = null;

  const loadInitial = async () => {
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
  };

  /**
   * Повторный показ экрана: перечитывает список файлов и связь с
   * группировкой (их мог поменять другой режим), а сам файл — только если
   * нужен другой или текущий удалён.
   */
  const syncWithDb = async () => {
    const allDatasets = await loadDatasets();
    const datasets = allDatasets.filter(isCategoryDataset);
    set({ datasets });

    const storedId = await getSetting<number>(CATEGORY_ACTIVE_DATASET_KEY);
    const currentId = get().activeDatasetId;
    const target =
      datasets.find((dataset) => dataset.id === storedId) ??
      datasets.find((dataset) => dataset.id === currentId) ??
      datasets[0];

    if (!target) {
      if (currentId !== null) set(resetState());
      return;
    }
    if (target.id !== currentId) {
      await get().switchDataset(target.id);
      return;
    }
    set({
      linkedGroupingId: findLinkedGrouping(allDatasets, target.id)?.id ?? null,
    });
  };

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
  linkedGroupingId: null,

  async init() {
    // Экран категорий не размонтируется при смене режима, а init
    // вызывается при каждом его показе. Полностью файл читается один раз,
    // дальше — только сверка с IndexedDB.
    if (!initPromise) {
      initPromise = loadInitial().catch((error) => {
        initPromise = null;
        throw error;
      });
      return initPromise;
    }
    await initPromise;
    await syncWithDb();
  },

  async switchDataset(datasetId) {
    const dataset = get().datasets.find((item) => item.id === datasetId);
    if (!dataset) return;

    set({ isLoading: true });
    try {
      const [storedProducts, storedClusters, allDatasets] = await Promise.all([
        loadProducts(datasetId),
        loadCategoryClusters(datasetId),
        loadDatasets(),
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
        linkedGroupingId:
          findLinkedGrouping(allDatasets, datasetId)?.id ?? null,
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

  async importFile(fileName, text, onStage, context) {
    set({ isLoading: true });
    try {
      onStage?.("parsing");
      const parsed = await parseCategoryCsv(text);
      onStage?.("saving");

      const importedAt = Date.now();
      const datasetName = datasetNameFromProducts(
        parsed.products,
        importedAt,
        context?.taskId ?? context?.seller,
      );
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
        ...(context?.taskId ? { taskId: context.taskId } : {}),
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
        linkedGroupingId: null,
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
    // Группировка из этого файла — его второй шаг: удаляется вместе с ним.
    const linked = findLinkedGrouping(await loadDatasets(), datasetId);
    const state = get();
    const datasets = state.datasets.filter((dataset) => dataset.id !== datasetId);
    const wasActive = state.activeDatasetId === datasetId;
    set({ datasets, isLoading: true });

    try {
      if (wasActive) {
        if (datasets.length > 0) await get().switchDataset(datasets[0].id);
        else set(resetState());
      }
      // Экран уже переключён — сами записи удаляются после этого.
      if (linked) await dbDeleteDataset(linked.id);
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
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return false;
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

  async editClusterProducts(clusterId, edits) {
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return 0;
    const state = get();
    const cluster = state.clusters.get(clusterId);
    if (!cluster) return 0;

    const members = new Set(cluster.productIds);
    const nextProducts = new Map(state.products);
    const updatedProducts: Product[] = [];
    for (const edit of edits) {
      if (!members.has(edit.productId)) continue;
      const product = nextProducts.get(edit.productId);
      if (!product) continue;
      const updated = applyProductEdit(product, edit);
      if (updated === product) continue;
      nextProducts.set(product.id, updated);
      updatedProducts.push(updated);
    }
    if (updatedProducts.length === 0) return 0;

    // Название группы берётся из первого товара. Если его не меняли
    // вручную, оно идёт за новым названием первого товара.
    const firstId = sortProductIds(cluster.productIds, state.products)[0];
    const firstBefore = state.products.get(firstId);
    const firstAfter = nextProducts.get(firstId);
    let nextCluster = cluster;
    if (firstBefore && firstAfter && firstBefore !== firstAfter) {
      const title =
        cluster.title === defaultGroupTitle(firstBefore)
          ? defaultGroupTitle(firstAfter)
          : cluster.title;
      const titleUk =
        (cluster.titleUk ?? "") === (firstBefore.goodsTitleUk ?? "")
          ? firstAfter.goodsTitleUk || undefined
          : cluster.titleUk;
      if (title !== cluster.title || titleUk !== cluster.titleUk) {
        nextCluster = { ...cluster, title, titleUk };
      }
    }

    const beforeClusters = state.clusters;
    const beforeProducts = state.products;
    await putProducts(updatedProducts);
    if (nextCluster !== cluster) await putCategoryClusters([nextCluster]);

    set({
      products: nextProducts,
      clusters:
        nextCluster === cluster
          ? state.clusters
          : new Map(state.clusters).set(clusterId, nextCluster),
      lastSavedAt: Date.now(),
    });
    recordUndo(beforeClusters, "Змінено товари групи", beforeProducts);
    return updatedProducts.length;
  },

  async recolorProducts(changes) {
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return 0;
    const state = get();
    const nextProducts = new Map(state.products);
    const updatedProducts: Product[] = [];
    for (const { productIds, color } of changes) {
      for (const productId of productIds) {
        const product = nextProducts.get(productId);
        if (!product) continue;
        const updated = applyProductEdit(product, { productId, color });
        if (updated === product) continue;
        nextProducts.set(productId, updated);
        updatedProducts.push(updated);
      }
    }
    if (updatedProducts.length === 0) return 0;

    const beforeProducts = state.products;
    await putProducts(updatedProducts);
    set({ products: nextProducts, lastSavedAt: Date.now() });
    recordUndo(state.clusters, "Змінено кольори товарів", beforeProducts);
    return updatedProducts.length;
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
  renameClustersBatch(clusterIds, findText, replaceText, options = {}) {
    const { titleRu = true, titleUk = true, useRegex = false } = options;
    const rules: BatchReplaceRule[] = [];
    if (titleRu) rules.push({ field: "goodsTitle", find: findText, replace: replaceText });
    if (titleUk) rules.push({ field: "goodsTitleUk", find: findText, replace: replaceText });
    return get().replaceInClustersBatch(clusterIds, rules, { useRegex });
  },

  /**
   * Массовая замена в выбранных кластерах: у каждого поля (название RU,
   * UA, цвет) своя пара «найти → заменить», всё одной операцией и одной
   * отменой. Правило меняет только товары, где нашёлся его текст.
   * Названия групп меняются теми же правилами, что и названия товаров.
   *
   * Возвращает количество изменённых товаров.
   */
  async replaceInClustersBatch(clusterIds, rules, options = {}) {
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return 0;
    const state = get();
    const ids = [...new Set(clusterIds)].filter((id) =>
      state.clusters.has(id),
    );
    const replacers = compileBatchRules(rules, options.useRegex ?? false);
    if (ids.length === 0 || !replacers) return 0;
    const replaceField = (field: BatchReplaceField, value: string): string =>
      replacers
        .filter((rule) => rule.field === field)
        .reduce((current, rule) => rule.apply(current), value);
    const hasField = (field: BatchReplaceField) =>
      replacers.some((rule) => rule.field === field);

    const beforeClusters = state.clusters;
    const beforeProducts = state.products;
    const nextClusters = new Map(state.clusters);
    const nextProducts = new Map(state.products);
    const updatedProducts: Product[] = [];
    const updatedClusters: CategoryCluster[] = [];

    for (const clusterId of ids) {
      const cluster = nextClusters.get(clusterId);
      if (!cluster) continue;

      let clusterChanged = false;
      for (const productId of cluster.productIds) {
        const product = nextProducts.get(productId);
        if (!product) continue;

        // В правку идут только поля, где замена что-то нашла: иначе
        // applyProductEdit обрезал бы пробелы и «менял» чужие товары.
        const changedValue = (field: BatchReplaceField, value: string) => {
          if (!hasField(field)) return undefined;
          const next = replaceField(field, value);
          return next === value ? undefined : next;
        };
        const updated = applyProductEdit(product, {
          productId,
          goodsTitle: changedValue("goodsTitle", product.goodsTitle),
          goodsTitleUk: changedValue("goodsTitleUk", product.goodsTitleUk ?? ""),
          color: changedValue("color", product.color ?? ""),
        });
        if (updated === product) continue;
        nextProducts.set(productId, updated);
        updatedProducts.push(updated);
        clusterChanged = true;
      }

      if (!clusterChanged) continue;
      const titleUk = cluster.titleUk
        ? replaceField("goodsTitleUk", cluster.titleUk)
        : cluster.titleUk;
      const nextCluster: CategoryCluster = {
        ...cluster,
        title: replaceField("goodsTitle", cluster.title).trim() || cluster.title,
        titleUk,
        manual: true,
      };
      nextClusters.set(clusterId, nextCluster);
      updatedClusters.push(nextCluster);
    }

    if (updatedProducts.length === 0) return 0;

    await putProducts(updatedProducts);
    await putCategoryClusters(updatedClusters);

    set({
      clusters: nextClusters,
      products: nextProducts,
      selectedClusterIds: new Set(),
      lastSavedAt: Date.now(),
    });

    recordUndo(beforeClusters, "Масова заміна в назвах і кольорах", beforeProducts);
    return updatedProducts.length;
  },

  async moveClustersToCategory(clusterIds, categoryId, categoryTitle) {
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return 0;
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

  async setClustersReviewed(clusterIds, reviewed) {
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return 0;
    const ids = new Set(clusterIds);
    const withMark = (clusters: Map<number, CategoryCluster>) =>
      [...ids].flatMap((id) => {
        const cluster = clusters.get(id);
        return cluster && Boolean(cluster.reviewed) !== reviewed
          ? [{ ...cluster, reviewed: reviewed || undefined }]
          : [];
      });

    const stored = withMark(get().clusters);
    if (stored.length === 0) return 0;
    await putCategoryClusters(stored);

    // Карточки отмечают быстро одну за другой: пока шла запись, состояние
    // могло измениться, поэтому берём его заново.
    const state = get();
    const before = state.clusters;
    const updated = withMark(before);
    if (updated.length === 0) return 0;
    const next = new Map(before);
    for (const cluster of updated) next.set(cluster.id, cluster);
    set({
      clusters: next,
      selectedClusterIds: new Set(
        [...state.selectedClusterIds].filter((id) => !ids.has(id)),
      ),
      lastSavedAt: Date.now(),
    });
    recordUndo(before, reviewed ? "Групи перевірено" : "Позначку знято");
    return updated.length;
  },

  async splitClusterByCategory(clusterId) {
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return false;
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
        regrouped: true,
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
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return false;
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
      regrouped: true,
      // Состав другой — прежняя отметка «перевірено» к нему не относится.
      reviewed: undefined,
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
        regrouped: true,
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
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return false;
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
      regrouped: true,
      // Состав другой — прежняя отметка «перевірено» к нему не относится.
      reviewed: undefined,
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
    // Категории зафиксированы, пока есть собранная из них группировка.
    if (get().linkedGroupingId !== null) return false;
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

    // Группировка уже собрана — открываем её, а не создаём копию.
    if (state.linkedGroupingId !== null) {
      await setSetting(GROUPING_ACTIVE_DATASET_KEY, state.linkedGroupingId);
      return state.linkedGroupingId;
    }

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
          ...(dataset.taskId ? { taskId: dataset.taskId } : {}),
        },
        productsForSave,
        groups,
      );
      await setSetting(GROUPING_ACTIVE_DATASET_KEY, saved.datasetId);
      set({
        linkedGroupingId: saved.datasetId,
        selectedClusterIds: new Set(),
        undoStack: [],
      });

      return saved.datasetId;
    } finally {
      set({ isLoading: false });
    }
  },

  async unlockCategories() {
    const groupingId = get().linkedGroupingId;
    if (groupingId === null) return false;
    set({ isLoading: true });
    try {
      await dbDeleteDataset(groupingId);
      if ((await getSetting<number>(GROUPING_ACTIVE_DATASET_KEY)) === groupingId) {
        await setSetting(GROUPING_ACTIVE_DATASET_KEY, null);
      }
      set({ linkedGroupingId: null });
      return true;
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
      pendingClusters: list.filter((cluster) =>
        isClusterPending(cluster, products),
      ).length,
      reviewedClusters: list.filter((cluster) => cluster.reviewed).length,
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

/** Все категории, которые есть у товаров файла. */
export function useCategoryOptions(): CategoryRef[] {
  const products = useCategoryStore((s) => s.products);

  return useMemo(() => {
    const map = new Map<string, CategoryRef>();
    for (const product of products.values()) {
      const id = productCategoryId(product);
      const title = productCategoryTitle(product) || UNCATEGORIZED;
      if (!map.has(id)) map.set(id, { id, title });
    }
    return [...map.values()].sort((a, b) => compareUk(a.title, b.title));
  }, [products]);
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
