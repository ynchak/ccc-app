import type { Product } from "@/lib/types";

/** Ссылка на товар в Gomer. */
export function gomerProductUrl(
  product: Pick<Product, "goodsId" | "gomerSyncSourceId">,
): string | null {
  const sourceId = product.gomerSyncSourceId.trim();
  const goodsId = product.goodsId.trim();
  if (!sourceId || !goodsId) return null;
  return `https://gomer.rozetka.company/gomer/items/source/${encodeURIComponent(
    sourceId,
  )}?ItemSearch%5Bid%5D=${encodeURIComponent(goodsId)}`;
}

/** Ссылка Gomer на товары одного источника. */
export interface GomerSourceLink {
  sourceId: string;
  url: string;
  /** Сколько товаров в ссылке. */
  count: number;
}

/**
 * Ссылки Gomer на все товары группы: по одной на источник
 * (gomer_sync_source_id), ID товаров через запятую. Источники — в порядке
 * первого появления, товары без источника или ID пропускаются.
 */
export function gomerGroupLinks(
  products: readonly Pick<Product, "goodsId" | "gomerSyncSourceId">[],
): GomerSourceLink[] {
  const bySource = new Map<string, Set<string>>();
  for (const product of products) {
    const sourceId = product.gomerSyncSourceId.trim();
    const goodsId = product.goodsId.trim();
    if (!sourceId || !goodsId) continue;
    const ids = bySource.get(sourceId);
    if (ids) ids.add(goodsId);
    else bySource.set(sourceId, new Set([goodsId]));
  }
  return [...bySource].map(([sourceId, ids]) => ({
    sourceId,
    url: `https://gomer.rozetka.company/gomer/items/source/${encodeURIComponent(
      sourceId,
    )}?ItemSearch%5Bid%5D=${[...ids].map(encodeURIComponent).join(",")}`,
    count: ids.size,
  }));
}

/** Ссылка на товар на Rozetka. */
export function rozetkaProductUrl(goodsId: string): string | null {
  const id = goodsId.trim();
  if (!id) return null;
  return `https://rozetka.com.ua/ua/${encodeURIComponent(id)}/p${encodeURIComponent(id)}/`;
}
