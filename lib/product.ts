import type { Product } from "@/lib/types";

/** Подпись для товаров и групп без категории. */
export const UNCATEGORIZED = "Без категорії";

/** Исходная категория товара из CSV (до переноса в потоке Категорий). */
export function productCategoryId(product: Product): string {
  return product.originalCategoryId ?? product.categoryId;
}

/** Название исходной категории товара из CSV. */
export function productCategoryTitle(product: Product): string {
  return product.originalCategoryTitle ?? product.categoryTitle;
}

/** Уникальные id товаров в порядке исходного файла. */
export function sortProductIds(
  ids: Iterable<number>,
  products: Map<number, Product>,
): number[] {
  return [...new Set(ids)].sort(
    (a, b) => (products.get(a)?.order ?? 0) - (products.get(b)?.order ?? 0),
  );
}

/**
 * Совпадает ли товар с поисковым запросом: название RU/UA, артикул, ID
 * или цвет. `query` уже приведён к нижнему регистру и обрезан.
 */
export function matchesProductQuery(product: Product, query: string): boolean {
  return (
    product.goodsTitle.toLowerCase().includes(query) ||
    (product.goodsTitleUk ?? "").toLowerCase().includes(query) ||
    product.goodsArticle.toLowerCase().includes(query) ||
    product.goodsId.toLowerCase().includes(query) ||
    (product.color ?? "").toLowerCase().includes(query)
  );
}

/**
 * Совпадает ли группа (или кластер) с запросом: по названию, номеру или
 * любому из товаров. `query` уже приведён к нижнему регистру и обрезан.
 */
export function matchesGroupQuery(
  group: { title: string; number: number; productIds: number[] },
  query: string,
  products: Map<number, Product>,
): boolean {
  if (group.title.toLowerCase().includes(query)) return true;
  if (String(group.number).includes(query)) return true;
  return group.productIds.some((id) => {
    const product = products.get(id);
    return product !== undefined && matchesProductQuery(product, query);
  });
}
