import {
  capitalizeTitle,
  unescapeTitle,
} from "@/lib/grouping/title-text";
import type { ParsedProduct } from "@/lib/types";

/**
 * Кластеризация товаров по фотографиям.
 *
 * Два товара относятся к одной группе, если у них достаточно большая доля
 * общих фото. Сравнение идёт внутри одной категории: товары из разных
 * категорий не объединяются никогда.
 *
 * Одного общего фото из большого набора недостаточно: это часто бывает у
 * похожих, но разных моделей. Считаем долю общих фото от меньшего набора.
 */

/** Минимальная доля общих фото для объединения. */
export const PHOTO_OVERLAP_THRESHOLD = 0.8;

/** Кластер товаров. */
export interface Cluster {
  /** Индексы товаров в переданном массиве. */
  memberIndexes: number[];
}

/**
 * Общее фото (баннер, размерная сетка, упаковка) не говорит о модели.
 * Фото считается общим, если оно есть хотя бы у GENERIC_PHOTO_MIN_PRODUCTS
 * товаров и встречается в GENERIC_PHOTO_RATIO раз чаще, чем обычно
 * встречаются остальные фото тех же товаров.
 */
export const GENERIC_PHOTO_MIN_PRODUCTS = 10;
export const GENERIC_PHOTO_RATIO = 3;

/** Структура union-find. */
class UnionFind {
  private parent: number[];

  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
  }

  find(x: number): number {
    let root = x;
    while (this.parent[root] !== root) root = this.parent[root];
    // Сжатие путей.
    while (this.parent[x] !== root) {
      const next = this.parent[x];
      this.parent[x] = root;
      x = next;
    }
    return root;
  }

  /** Возвращает true, если элементы уже в одной компоненте. */
  union(a: number, b: number): boolean {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA === rootB) return false;
    this.parent[rootB] = rootA;
    return true;
  }
}

/** Проверяет, достаточно ли общих фото для объединения. */
export function hasStrongPhotoOverlap(
  sharedCount: number,
  firstCount: number,
  secondCount: number,
): boolean {
  const minCount = Math.min(firstCount, secondCount);
  return minCount > 0 && sharedCount / minCount >= PHOTO_OVERLAP_THRESHOLD;
}

/** Настройки фото-кластеризации. */
export interface ClusterOptions {
  /**
   * Не ограничивать сравнение категорией. Нужно для потока разнесения
   * по категориям: одна модель не должна лежать в разных категориях.
   */
  acrossCategories?: boolean;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Убирает из наборов общие фото. Без этого товар, у которого осталось
 * только общее фото, совпадает на 100% с каждым товаром категории и через
 * транзитивность склеивает разные модели в одну группу.
 *
 * Частота фото считается внутри области сравнения (категории или всего
 * файла). Если у товаров с общим фото нет других фото, сравнивать не с чем,
 * и фото остаётся.
 */
function dropGenericPhotos(
  photoSets: Set<string>[],
  scopes: string[],
): Set<string>[] {
  const key = (index: number, url: string) => `${scopes[index]}\u0000${url}`;
  const counts = new Map<string, number>();
  const holders = new Map<string, number[]>();
  photoSets.forEach((photos, index) => {
    for (const url of photos) {
      const k = key(index, url);
      counts.set(k, (counts.get(k) ?? 0) + 1);
      const list = holders.get(k);
      if (list) list.push(index);
      else holders.set(k, [index]);
    }
  });

  const generic = new Set<string>();
  for (const [k, count] of counts) {
    if (count < GENERIC_PHOTO_MIN_PRODUCTS) continue;
    const url = k.slice(k.indexOf("\u0000") + 1);
    // Насколько часто встречаются остальные фото тех же товаров.
    const otherCounts: number[] = [];
    for (const index of holders.get(k) ?? []) {
      let max = 0;
      for (const other of photoSets[index]) {
        if (other !== url) max = Math.max(max, counts.get(key(index, other)) ?? 0);
      }
      if (max > 0) otherCounts.push(max);
    }
    if (
      otherCounts.length > 0 &&
      count > GENERIC_PHOTO_RATIO * median(otherCounts)
    ) {
      generic.add(k);
    }
  }

  if (generic.size === 0) return photoSets;
  return photoSets.map(
    (photos, index) =>
      new Set([...photos].filter((url) => !generic.has(key(index, url)))),
  );
}

/**
 * Группирует товары по общим ссылкам на фото.
 *
 * Сначала считаем количество общих фото для каждой пары товаров внутри
 * категории. Затем объединяем только пары, у которых доля общих фото
 * достигает PHOTO_OVERLAP_THRESHOLD.
 */
export function clusterByPhotos(
  products: ParsedProduct[],
  options: ClusterOptions = {},
): Cluster[] {
  const uf = new UnionFind(products.length);
  const photoSets = dropGenericPhotos(
    products.map((product) => new Set(product.imageUrls.filter(Boolean))),
    products.map((product) =>
      options.acrossCategories ? "" : product.categoryId,
    ),
  );
  const urlIndex = new Map<string, number[]>();

  products.forEach((product, index) => {
    for (const url of photoSets[index]) {
      const list = urlIndex.get(url);
      if (list) list.push(index);
      else urlIndex.set(url, [index]);
    }
  });

  const sharedCounts = new Map<number, number>();
  const pairKey = (a: number, b: number) =>
    Math.min(a, b) * products.length + Math.max(a, b);

  for (const indexes of urlIndex.values()) {
    if (indexes.length < 2) continue;

    // Один URL может встречаться в разных категориях. В обычном потоке
    // категория — жёсткая граница, в потоке категорий сравниваем все пары.
    let groups: number[][];
    if (options.acrossCategories) {
      groups = [indexes];
    } else {
      const byCategory = new Map<string, number[]>();
      for (const index of indexes) {
        const categoryId = products[index].categoryId;
        const list = byCategory.get(categoryId);
        if (list) list.push(index);
        else byCategory.set(categoryId, [index]);
      }
      groups = [...byCategory.values()];
    }

    for (const categoryIndexes of groups) {
      for (let i = 0; i < categoryIndexes.length; i++) {
        for (let j = i + 1; j < categoryIndexes.length; j++) {
          const key = pairKey(categoryIndexes[i], categoryIndexes[j]);
          sharedCounts.set(key, (sharedCounts.get(key) ?? 0) + 1);
        }
      }
    }
  }

  for (const [key, sharedCount] of sharedCounts) {
    const first = Math.floor(key / products.length);
    const second = key % products.length;
    if (
      hasStrongPhotoOverlap(
        sharedCount,
        photoSets[first].size,
        photoSets[second].size,
      )
    ) {
      uf.union(first, second);
    }
  }

  const clusters = new Map<number, number[]>();
  products.forEach((_, index) => {
    const root = uf.find(index);
    const list = clusters.get(root);
    if (list) list.push(index);
    else clusters.set(root, [index]);
  });

  // Порядок внутри кластера — как в исходном файле.
  return [...clusters.values()].map((memberIndexes) => ({
    memberIndexes: memberIndexes.sort(
      (a, b) => products[a].order - products[b].order,
    ),
  }));
}

/** Собирает кластеры в готовые группы (без слияния по названию). */
export interface ClusteredGroup {
  memberIndexes: number[];
  title: string;
  titleRaw: string;
  titleUk?: string;
  titleKey: string;
  categoryId: string;
  categoryTitle: string;
}

/** Нормализует название для сравнения: пробелы и регистр не важны. */
export function normalizeTitle(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Название группы по умолчанию — исходный заголовок первого товара. */
export function defaultGroupTitle(product: ParsedProduct): string {
  return capitalizeTitle(
    unescapeTitle(
      product.goodsTitle || product.goodsArticle || product.goodsId,
    ),
  );
}

/**
 * Превращает кластеры в группы: название берётся из первого товара группы
 * без какой-либо очистки.
 */
export function toGroups(
  clusters: Cluster[],
  products: ParsedProduct[],
): ClusteredGroup[] {
  return clusters.map((cluster) => {
    const first = products[cluster.memberIndexes[0]];
    const title = defaultGroupTitle(first);
    return {
      memberIndexes: cluster.memberIndexes,
      title,
      titleRaw: unescapeTitle(first.goodsTitle),
      titleUk: first.goodsTitleUk || undefined,
      titleKey: normalizeTitle(title),
      categoryId: first.categoryId,
      categoryTitle: first.categoryTitle,
    };
  });
}
