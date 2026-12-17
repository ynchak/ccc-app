import { articleBase } from "@/lib/jev/candidates";
import type { CategoryCluster, Product } from "@/lib/types";
import { compareUk } from "@/lib/compare";
import {
  productCategoryId,
  productCategoryTitle,
  UNCATEGORIZED,
} from "@/lib/product";

/** Подпись для группы, товары которой лежат в разных категориях. */
export const MIXED_CATEGORIES_LABEL = "Різні категорії";

/**
 * Категория, в которой группа сейчас показана: выбранная целевая, иначе
 * общая исходная категория товаров, иначе — «Різні категорії».
 */
export function clusterCategoryLabel(
  cluster: CategoryCluster,
  products: Map<number, Product>,
): string {
  if (cluster.targetCategoryId) {
    return cluster.targetCategoryTitle || cluster.targetCategoryId;
  }
  let id: string | null = null;
  let title = "";
  for (const productId of cluster.productIds) {
    const product = products.get(productId);
    if (!product) continue;
    const categoryId = productCategoryId(product);
    if (id === null) {
      id = categoryId;
      title = productCategoryTitle(product);
    } else if (id !== categoryId) {
      return MIXED_CATEGORIES_LABEL;
    }
  }
  return title || UNCATEGORIZED;
}

/** Признак, по которому кластеры считаются возможной одной моделью. */
export type ModelLinkKind = "article" | "mdg" | "title";

/** Мягкая связь между кластерами. */
export interface ModelLink {
  clusterId: number;
  number: number;
  kind: ModelLinkKind;
  key: string;
  title: string;
  categoryTitle: string;
  productCount: number;
  /** Первый товар другой группы — для визуального превью. */
  productId: number | null;
  /** Все товары другой группы — чтобы показать, что будет добавлено. */
  productIds: number[];
}

const TITLE_MODEL_RE = /\b[A-Z]{2,}[_-]?\d{2,}\b/gi;
const DIGIT_MODEL_RE = /\b\d{5,}\b/g;

function normalize(value: string | null | undefined): string {
  return (value ?? "").trim().toLocaleLowerCase("uk");
}

function usable(value: string | null | undefined): string {
  const normalized = normalize(value);
  if (
    !normalized ||
    normalized === "<nil>" ||
    normalized === "nil" ||
    normalized === "none" ||
    normalized === "null" ||
    normalized === "0"
  ) {
    return "";
  }
  return normalized;
}

/**
 * Ключи, по которым товары одной модели можно связать между категориями.
 * Это только подсказки: жёстко по ним не объединяем.
 */
export function modelKeys(product: Product): string[] {
  let keys = keysCache.get(product);
  if (!keys) keysCache.set(product, (keys = computeModelKeys(product)));
  return keys;
}

/** Товар при правке заменяется новым объектом, поэтому кэш не устаревает. */
const keysCache = new WeakMap<Product, string[]>();

function computeModelKeys(product: Product): string[] {
  const keys = new Set<string>();
  const article = usable(articleBase(product.goodsArticle));
  if (article.length >= 4) keys.add(`article:${article}`);

  // У вариантов одной модели артикул часто выглядит как 600001265_4.
  // Корень даёт более широкую, но всё ещё полезную подсказку.
  const articleRoot = usable(product.goodsArticle.split(/[-_/]+/)[0]);
  if (articleRoot.length >= 5 && /\d/.test(articleRoot)) {
    keys.add(`article:${articleRoot}`);
  }

  const mdg = usable(product.mdg);
  if (mdg.length >= 4) keys.add(`mdg:${mdg}`);

  const title = product.goodsTitle ?? "";
  for (const match of title.matchAll(TITLE_MODEL_RE)) {
    const token = match[0].toUpperCase();
    if (token.length >= 5) keys.add(`title:${token}`);
  }
  for (const match of title.matchAll(DIGIT_MODEL_RE)) {
    keys.add(`title:${match[0]}`);
  }

  return [...keys];
}

/** Пользователь решил, что это разные товары. */
function isNotSame(a: CategoryCluster, b: CategoryCluster): boolean {
  return Boolean(a.notSameAs?.includes(b.id) || b.notSameAs?.includes(a.id));
}

/**
 * Кластеры по ключам модели. Ключ, который есть у одного кластера, ничего
 * не связывает, а у слишком многих — это бренд или серия, а не модель.
 */
function clustersByModelKey(
  clusters: Iterable<CategoryCluster>,
  products: Map<number, Product>,
): Map<string, CategoryCluster[]> {
  const clustersByKey = new Map<string, CategoryCluster[]>();
  for (const cluster of clusters) {
    const keys = new Set<string>();
    for (const productId of cluster.productIds) {
      const product = products.get(productId);
      if (!product) continue;
      for (const key of modelKeys(product)) keys.add(key);
    }
    for (const key of keys) {
      const list = clustersByKey.get(key);
      if (list) list.push(cluster);
      else clustersByKey.set(key, [cluster]);
    }
  }
  for (const [key, list] of clustersByKey) {
    if (list.length < 2 || list.length > 10) clustersByKey.delete(key);
  }
  return clustersByKey;
}

function keyKind(key: string): ModelLinkKind {
  return key.slice(0, key.indexOf(":")) as ModelLinkKind;
}

function keyValue(key: string): string {
  return key.slice(key.indexOf(":") + 1);
}

/** Насколько можно верить набору: общий артикул/модель или код в названии. */
export type MergeSetKind = "article" | "title";

/** Группы, которые, возможно, стоит объединить. */
export interface MergeSet {
  kind: MergeSetKind;
  /** Общие артикулы или коды, по которым набор собран. */
  keys: string[];
  /** Id групп по порядку номеров; не меньше двух. */
  clusterIds: number[];
}

function collectSets(
  kind: MergeSetKind,
  byKey: [string, CategoryCluster[]][],
): MergeSet[] {
  const parent = new Map<number, number>();
  const root = (id: number): number => {
    let current = id;
    while (parent.has(current)) current = parent.get(current)!;
    return current;
  };
  const numbers = new Map<number, number>();
  const keysOf = new Map<number, Set<string>>();
  for (const [key, list] of byKey) {
    for (const [index, a] of list.entries()) {
      for (const b of list.slice(index + 1)) {
        if (isNotSame(a, b)) continue;
        for (const cluster of [a, b]) {
          numbers.set(cluster.id, cluster.number);
          const keys = keysOf.get(cluster.id) ?? new Set();
          keysOf.set(cluster.id, keys.add(keyValue(key)));
        }
        const [rootA, rootB] = [root(a.id), root(b.id)];
        if (rootA !== rootB) parent.set(rootB, rootA);
      }
    }
  }

  const sets = new Map<number, number[]>();
  const ordered = [...numbers.keys()].sort(
    (a, b) => numbers.get(a)! - numbers.get(b)!,
  );
  for (const id of ordered) {
    const key = root(id);
    sets.set(key, [...(sets.get(key) ?? []), id]);
  }
  return [...sets.values()].map((clusterIds) => ({
    kind,
    keys: [...new Set(clusterIds.flatMap((id) => [...keysOf.get(id)!]))],
    clusterIds,
  }));
}

/**
 * Наборы групп, похожих на одну модель. Сначала по общему артикулу или
 * модели, затем по коду в названии — кроме наборов, которые целиком уже
 * есть среди первых. Это подсказки: решает пользователь.
 */
export function buildMergeSets(
  clusters: Iterable<CategoryCluster>,
  products: Map<number, Product>,
): MergeSet[] {
  const entries = [...clustersByModelKey(clusters, products)];
  const isTitle = ([key]: [string, unknown]) => keyKind(key) === "title";
  const article = collectSets(
    "article",
    entries.filter((entry) => !isTitle(entry)),
  );
  const setOf = new Map<number, number>();
  article.forEach((set, index) => {
    for (const id of set.clusterIds) setOf.set(id, index);
  });
  const title = collectSets("title", entries.filter(isTitle)).filter((set) => {
    const index = setOf.get(set.clusterIds[0]);
    return (
      index === undefined ||
      set.clusterIds.some((id) => setOf.get(id) !== index)
    );
  });
  return [...article, ...title];
}

/** Собирает мягкие связи между кластерами. */
export function buildModelLinks(
  clusters: Iterable<CategoryCluster>,
  products: Map<number, Product>,
): Map<number, ModelLink[]> {
  const clustersByKey = clustersByModelKey(clusters, products);

  const categoryLabels = new Map<number, string>();
  const categoryLabel = (cluster: CategoryCluster) => {
    let label = categoryLabels.get(cluster.id);
    if (label === undefined) {
      label = clusterCategoryLabel(cluster, products);
      categoryLabels.set(cluster.id, label);
    }
    return label;
  };

  const links = new Map<number, ModelLink[]>();
  for (const [key, keyClusters] of clustersByKey) {
    for (const cluster of keyClusters) {
      const kind = keyKind(key);
      for (const other of keyClusters) {
        if (other.id === cluster.id || isNotSame(cluster, other)) continue;
        const otherFirst =
          other.productIds
            .map((productId) => products.get(productId))
            .find((product) => product && product.imageUrls.length > 0) ??
          products.get(other.productIds[0]);
        const list = links.get(cluster.id) ?? [];
        if (list.some((link) => link.clusterId === other.id)) {
          continue;
        }
        list.push({
          clusterId: other.id,
          number: other.number,
          kind,
          key: keyValue(key),
          title: other.title,
          categoryTitle: categoryLabel(other),
          productCount: other.productIds.length,
          productId: otherFirst?.id ?? null,
          productIds: other.productIds,
        });
        links.set(cluster.id, list);
      }
    }
  }

  for (const list of links.values()) {
    list.sort(
      (a, b) =>
        b.productCount - a.productCount ||
        compareUk(a.title, b.title),
    );
    if (list.length > 5) list.length = 5;
  }

  return links;
}
