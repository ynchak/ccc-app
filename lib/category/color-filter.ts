import {
  MISSING_COLOR_LABEL,
  productColorKey,
} from "@/lib/category/color-blocks";
import { compareUk } from "@/lib/compare";
import { matchesGroupQuery, matchesProductQuery } from "@/lib/product";
import type { CategoryCluster, Product } from "@/lib/types";

/** Цвет в списке фильтра; пустой ключ — товары без цвета. */
export interface ColorOption {
  key: string;
  label: string;
  /** Сколько групп содержат подходящий товар этого цвета. */
  count: number;
}

/** Товары группы, подходящие под запрос: все, если совпал её номер. */
function matchedProducts(
  cluster: CategoryCluster,
  query: string,
  products: Map<number, Product>,
): Product[] {
  const members = cluster.productIds.flatMap((id) => products.get(id) ?? []);
  if (!query || String(cluster.number).includes(query)) return members;
  return members.filter((product) => matchesProductQuery(product, query));
}

/**
 * Подходит ли группа под поиск и цвет. С выбранным цветом оба условия
 * должны выполниться у одного товара: «джинси» + «чорний» не находит
 * группу, где джинсы синие, а чёрная только куртка.
 */
export function matchesClusterFilter(
  cluster: CategoryCluster,
  query: string,
  colors: ReadonlySet<string>,
  products: Map<number, Product>,
): boolean {
  if (colors.size === 0) {
    return !query || matchesGroupQuery(cluster, query, products);
  }
  return matchedProducts(cluster, query, products).some((product) =>
    colors.has(productColorKey(product)),
  );
}

/** Цвета найденных групп по алфавиту; «Без кольору» — в конце. */
export function colorOptions(
  found: Iterable<{ cluster: CategoryCluster; query: string }>,
  products: Map<number, Product>,
): ColorOption[] {
  const options = new Map<string, ColorOption>();
  for (const { cluster, query } of found) {
    const seen = new Set<string>();
    for (const product of matchedProducts(cluster, query, products)) {
      const key = productColorKey(product);
      if (seen.has(key)) continue;
      seen.add(key);
      const option = options.get(key);
      if (option) option.count++;
      else {
        options.set(key, {
          key,
          label: (product.color ?? "").trim() || MISSING_COLOR_LABEL,
          count: 1,
        });
      }
    }
  }
  return [...options.values()].sort(
    (a, b) =>
      Number(a.key === "") - Number(b.key === "") ||
      compareUk(a.label, b.label),
  );
}
