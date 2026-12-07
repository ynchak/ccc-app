import { openDB, type DBSchema, type IDBPDatabase } from "idb";

import type {
  CategoryCluster,
  CategoryEntry,
  Dataset,
  Group,
  NewCategoryCluster,
  NewGroup,
  NewGroupForDataset,
  NewProduct,
  Product,
} from "@/lib/types";

/**
 * Схема IndexedDB.
 *
 * Принадлежность товара к группе хранится только в `groups.productIds` —
 * это единственный источник истины. Обратный индекс строится в памяти,
 * поэтому две записи не могут разойтись.
 */
interface AppDB extends DBSchema {
  datasets: {
    key: number;
    value: Dataset;
    indexes: { "by-importedAt": number };
  };
  products: {
    key: number;
    value: Product;
    indexes: { "by-dataset": number; "by-goodsId": string };
  };
  groups: {
    key: number;
    value: Group;
    indexes: { "by-dataset": number; "by-titleKey": string };
  };
  categoryClusters: {
    key: number;
    value: CategoryCluster;
    indexes: { "by-dataset": number };
  };
  /** Глобальный справочник категорий — не привязан к файлам. */
  categories: {
    key: string;
    value: CategoryEntry;
  };
  settings: {
    key: string;
    value: { key: string; value: unknown };
  };
  llmCache: {
    key: string;
    value: {
      key: string;
      cleanedTitle: string;
      removed: string[];
      color?: string;
      confidence: number;
      model: string;
      promptVersion: string;
      createdAt: number;
    };
  };
}

const DB_NAME = "ccc-groups";
const DB_VERSION = 4;

let dbPromise: Promise<IDBPDatabase<AppDB>> | null = null;

function getDb(): Promise<IDBPDatabase<AppDB>> {
  if (!dbPromise) {
    dbPromise = openDB<AppDB>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const datasets = db.createObjectStore("datasets", {
            keyPath: "id",
            autoIncrement: true,
          });
          datasets.createIndex("by-importedAt", "importedAt");

          const products = db.createObjectStore("products", {
            keyPath: "id",
            autoIncrement: true,
          });
          products.createIndex("by-dataset", "datasetId");
          products.createIndex("by-goodsId", "goodsId");

          const groups = db.createObjectStore("groups", {
            keyPath: "id",
            autoIncrement: true,
          });
          groups.createIndex("by-dataset", "datasetId");
          groups.createIndex("by-titleKey", "titleKey");

          db.createObjectStore("settings", { keyPath: "key" });
        }

        if (oldVersion < 2) {
          db.createObjectStore("llmCache", { keyPath: "key" });
        }

        if (oldVersion < 3) {
          const clusters = db.createObjectStore("categoryClusters", {
            keyPath: "id",
            autoIncrement: true,
          });
          clusters.createIndex("by-dataset", "datasetId");
        }

        if (oldVersion < 4) {
          // Справочник категорий общий для всего сервиса, ключ — строковый
          // goods_category_id.
          db.createObjectStore("categories", { keyPath: "id" });
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Группа для сохранения вместе с датасетом. Вместо `productIds` —
 * индексы товаров в переданном массиве: настоящие id товаров появятся
 * только при записи.
 */
export type GroupDraft = Omit<NewGroupForDataset, "productIds"> & {
  memberIndexes: number[];
};

/** Кластер этапа Категорий для сохранения вместе с датасетом. */
export type ClusterDraft = Omit<NewCategoryCluster, "productIds"> & {
  memberIndexes: number[];
};

/** Результат сохранения датасета: записи уже с id. */
export interface SavedDataset {
  datasetId: number;
  products: Product[];
  groups: Group[];
  clusters: CategoryCluster[];
}

/**
 * Сохраняет датасет с товарами, группами и кластерами одной транзакцией:
 * либо всё, либо ничего. Группы и кластеры сразу связываются с товарами
 * по `memberIndexes`.
 *
 * Ключи генерируются хранилищем, поэтому `id` в передаваемых объектах
 * отсутствует — иначе все записи получили бы один и тот же ключ.
 */
export async function saveDataset(
  dataset: Omit<Dataset, "id">,
  products: NewProduct[],
  groups: GroupDraft[] = [],
  clusters: ClusterDraft[] = [],
): Promise<SavedDataset> {
  const db = await getDb();
  const tx = db.transaction(
    ["datasets", "products", "groups", "categoryClusters"],
    "readwrite",
  );

  const datasetStore = tx.objectStore("datasets");
  const productStore = tx.objectStore("products");
  const groupStore = tx.objectStore("groups");
  const clusterStore = tx.objectStore("categoryClusters");

  const datasetId = (await datasetStore.add(dataset as Dataset)) as number;

  // Все запросы отправляем сразу, не дожидаясь каждого: так импорт больших
  // файлов проходит заметно быстрее.
  const savedProducts: Product[] = products.map((product) => ({
    ...product,
    datasetId,
  })) as Product[];
  const productIds = (await Promise.all(
    savedProducts.map((product) => productStore.add(product)),
  )) as number[];
  savedProducts.forEach((product, index) => {
    product.id = productIds[index];
  });

  const linkProducts = (memberIndexes: number[]) =>
    memberIndexes
      .map((index) => productIds[index])
      .filter((id): id is number => id !== undefined);

  const savedGroups: Group[] = groups.map(({ memberIndexes, ...group }) => ({
    ...group,
    datasetId,
    productIds: linkProducts(memberIndexes),
  })) as Group[];
  const savedClusters: CategoryCluster[] = clusters.map(
    ({ memberIndexes, ...cluster }) => ({
      ...cluster,
      datasetId,
      productIds: linkProducts(memberIndexes),
    }),
  ) as CategoryCluster[];

  const [groupIds, clusterIds] = (await Promise.all([
    Promise.all(savedGroups.map((group) => groupStore.add(group))),
    Promise.all(savedClusters.map((cluster) => clusterStore.add(cluster))),
  ])) as [number[], number[]];
  savedGroups.forEach((group, index) => {
    group.id = groupIds[index];
  });
  savedClusters.forEach((cluster, index) => {
    cluster.id = clusterIds[index];
  });

  await tx.done;
  return {
    datasetId,
    products: savedProducts,
    groups: savedGroups,
    clusters: savedClusters,
  };
}

/** Читает все товары датасета. */
export async function loadProducts(datasetId: number): Promise<Product[]> {
  const db = await getDb();
  return db.getAllFromIndex("products", "by-dataset", datasetId);
}

/** Читает все группы датасета. */
export async function loadGroups(datasetId: number): Promise<Group[]> {
  const db = await getDb();
  return db.getAllFromIndex("groups", "by-dataset", datasetId);
}

/** Читает кластеры категорий датасета. */
export async function loadCategoryClusters(
  datasetId: number,
): Promise<CategoryCluster[]> {
  const db = await getDb();
  return db.getAllFromIndex("categoryClusters", "by-dataset", datasetId);
}

/** Добавляет кластеры категорий и возвращает их id в порядке передачи. */
export async function addCategoryClusters(
  datasetId: number,
  clusters: NewCategoryCluster[],
): Promise<number[]> {
  if (clusters.length === 0) return [];
  const db = await getDb();
  const tx = db.transaction("categoryClusters", "readwrite");
  const requests = clusters.map((cluster) =>
    tx.store.add({ ...cluster, datasetId } as CategoryCluster),
  );
  const ids = (await Promise.all(requests)) as number[];
  await tx.done;
  return ids;
}

/** Записывает изменённые кластеры категорий. */
export async function putCategoryClusters(
  clusters: CategoryCluster[],
): Promise<void> {
  if (clusters.length === 0) return;
  const db = await getDb();
  const tx = db.transaction("categoryClusters", "readwrite");
  await Promise.all(clusters.map((cluster) => tx.store.put(cluster)));
  await tx.done;
}

/** Удаляет кластеры категорий. */
export async function deleteCategoryClusters(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const tx = db.transaction("categoryClusters", "readwrite");
  await Promise.all(ids.map((id) => tx.store.delete(id)));
  await tx.done;
}

/** Читает весь глобальный справочник категорий. */
export async function loadCategories(): Promise<CategoryEntry[]> {
  const db = await getDb();
  return db.getAll("categories");
}

/** Записывает категории справочника одной транзакцией. */
export async function putCategories(entries: CategoryEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDb();
  const tx = db.transaction("categories", "readwrite");
  await Promise.all(entries.map((entry) => tx.store.put(entry)));
  await tx.done;
}

/** Записывает одну категорию справочника. */
export async function saveCategory(entry: CategoryEntry): Promise<void> {
  const db = await getDb();
  await db.put("categories", entry);
}

/** Удаляет категории справочника по id. */
export async function deleteCategories(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const tx = db.transaction("categories", "readwrite");
  await Promise.all(ids.map((id) => tx.store.delete(id)));
  await tx.done;
}

/** Читает все датасеты. */
export async function loadDatasets(): Promise<Dataset[]> {
  const db = await getDb();
  const datasets = await db.getAll("datasets");
  return datasets.sort((a, b) => b.importedAt - a.importedAt);
}

/** Создаёт группу и возвращает её id. */
export async function addGroup(group: NewGroup): Promise<number> {
  const db = await getDb();
  return (await db.add("groups", group as Group)) as number;
}

/** Записывает несколько групп одной транзакцией. */
export async function putGroups(groups: Group[]): Promise<void> {
  if (groups.length === 0) return;
  const db = await getDb();
  const tx = db.transaction("groups", "readwrite");
  const store = tx.objectStore("groups");
  await Promise.all(groups.map((group) => store.put(group)));
  await tx.done;
}

/** Сохраняет изменённые товары. */
export async function putProducts(products: Product[]): Promise<void> {
  if (products.length === 0) return;
  const db = await getDb();
  const tx = db.transaction("products", "readwrite");
  await Promise.all(products.map((product) => tx.store.put(product)));
  await tx.done;
}

/**
 * Записывает изменённые и удаляет убранные группы одной транзакцией, чтобы
 * при сбое не остаться с наполовину применённым изменением.
 */
export async function writeGroupsDiff(
  changed: Group[],
  removedIds: number[],
): Promise<void> {
  if (changed.length === 0 && removedIds.length === 0) return;
  const db = await getDb();
  const tx = db.transaction("groups", "readwrite");
  await Promise.all([
    ...changed.map((group) => tx.store.put(group)),
    ...removedIds.map((groupId) => tx.store.delete(groupId)),
  ]);
  await tx.done;
}

/**
 * Изменяет запись датасета одной readwrite-транзакцией. Чтение и запись в
 * разных транзакциях могли бы затереть параллельное обновление другого поля.
 */
async function patchDataset(
  datasetId: number,
  patch: (dataset: Dataset) => Dataset,
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction("datasets", "readwrite");
  const dataset = await tx.store.get(datasetId);
  if (dataset) await tx.store.put(patch(dataset));
  await tx.done;
}

/** Обновляет счётчик групп в датасете. */
export async function updateDatasetCounts(
  datasetId: number,
  groupCount: number,
): Promise<void> {
  await patchDataset(datasetId, (dataset) => ({ ...dataset, groupCount }));
}

/** Обновляет количество кластеров на этапе категорий. */
export async function updateDatasetClusterCount(
  datasetId: number,
  clusterCount: number,
): Promise<void> {
  await patchDataset(datasetId, (dataset) => ({ ...dataset, clusterCount }));
}

/** Сохраняет количество ручных запусков очистки для файла. */
export async function updateDatasetCleanupRuns(
  datasetId: number,
  runs: number,
): Promise<void> {
  await patchDataset(datasetId, (dataset) => ({
    ...dataset,
    aiCleanupRuns: runs,
  }));
}

/** Увеличивает сохранённую стоимость ИИ для файла. */
export async function updateDatasetAiCost(
  datasetId: number,
  costUsd: number,
): Promise<void> {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return;
  await patchDataset(datasetId, (dataset) => ({
    ...dataset,
    aiCostUsd: (dataset.aiCostUsd ?? 0) + costUsd,
  }));
}

/** Переименовывает датасет. */
export async function renameDataset(
  datasetId: number,
  name: string,
): Promise<void> {
  await patchDataset(datasetId, (dataset) => ({ ...dataset, name }));
}

/** Удаляет датасет вместе с товарами и группами. */
export async function deleteDataset(datasetId: number): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(
    ["datasets", "products", "groups", "categoryClusters"],
    "readwrite",
  );

  const datasetStore = tx.objectStore("datasets");
  const productStore = tx.objectStore("products");
  const groupStore = tx.objectStore("groups");
  const clusterStore = tx.objectStore("categoryClusters");

  // Сначала получаем все ключи, затем удаляем записи параллельно.
  const [productKeys, groupKeys, clusterKeys] = await Promise.all([
    productStore.index("by-dataset").getAllKeys(datasetId),
    groupStore.index("by-dataset").getAllKeys(datasetId),
    clusterStore.index("by-dataset").getAllKeys(datasetId),
  ]);

  await Promise.all([
    datasetStore.delete(datasetId),
    ...productKeys.map((key) => productStore.delete(key)),
    ...groupKeys.map((key) => groupStore.delete(key)),
    ...clusterKeys.map((key) => clusterStore.delete(key)),
  ]);

  await tx.done;
}

/** Сохраняет значение в настройках. */
export async function setSetting(key: string, value: unknown): Promise<void> {
  const db = await getDb();
  await db.put("settings", { key, value });
}

/** Читает значение из настроек. */
export async function getSetting<T>(key: string): Promise<T | null> {
  const db = await getDb();
  const record = await db.get("settings", key);
  return (record?.value as T) ?? null;
}


/** Запись кэша очистки названия. */
export type LlmCacheEntry = AppDB["llmCache"]["value"];

/**
 * Читает несколько записей кэша одной транзакцией. Результат — в том же
 * порядке, что и ключи; отсутствующие записи — `undefined`.
 */
export async function getLlmCacheMany(
  keys: string[],
): Promise<(LlmCacheEntry | undefined)[]> {
  if (keys.length === 0) return [];
  const db = await getDb();
  const tx = db.transaction("llmCache", "readonly");
  const entries = await Promise.all(keys.map((key) => tx.store.get(key)));
  await tx.done;
  return entries;
}

/** Сохраняет несколько записей кэша одной транзакцией. */
export async function putLlmCacheMany(entries: LlmCacheEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const db = await getDb();
  const tx = db.transaction("llmCache", "readwrite");
  await Promise.all(entries.map((entry) => tx.store.put(entry)));
  await tx.done;
}
