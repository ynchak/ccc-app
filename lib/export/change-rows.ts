import type { CategoryCluster, Group, Product } from "@/lib/types";
import { productCategoryId } from "@/lib/product";

/** Строка файла изменений названия/цвета/группы. */
export interface ChangeRow {
  id: string;
  titleWas: string;
  titleNew: string;
  titleUkWas: string;
  titleUkNew: string;
  colorWas: string | null;
  colorNew: string | null;
  groupNew: string;
}

/** Строка файла категорий. */
export interface CategoryRow {
  id: string;
  categoryNew: string;
  categoryIdNew: string;
}

/** Откуда брать целевую категорию и группу товара. */
export interface ChangeRowsSource {
  /** Кластеры режима Категории: целевая категория. */
  clusters?: Iterable<CategoryCluster>;
  /** Группы режима Группировка (после Категорий). */
  groups?: Iterable<Group>;
  productToGroup?: Map<number, number>;
}

/**
 * Строки экспорта потока Категорий — для режима Категории и для
 * Группировки, собранной из файла категорий.
 *
 * - `categoryRows` — только товары с изменённой категорией.
 * - `changeRows` — товары с изменённым названием, цветом или с группой.
 *   Столбцы без `(was)` заполняются, только если значение реально
 *   изменилось относительно исходного из CSV.
 *
 * Порядок — как в исходном файле.
 */
export function buildChangeExportRows(
  products: Iterable<Product>,
  source: ChangeRowsSource = {},
): { categoryRows: CategoryRow[]; changeRows: ChangeRow[] } {
  const clusterByProduct = new Map<number, CategoryCluster>();
  for (const cluster of source.clusters ?? []) {
    for (const productId of cluster.productIds) {
      clusterByProduct.set(productId, cluster);
    }
  }
  const groupById = new Map<number, Group>();
  for (const group of source.groups ?? []) groupById.set(group.id, group);

  const changeRows: ChangeRow[] = [];
  const categoryRows: CategoryRow[] = [];

  for (const product of [...products].sort((a, b) => a.order - b.order)) {
    const cluster = clusterByProduct.get(product.id);
    const groupId = source.productToGroup?.get(product.id);
    const group = groupId !== undefined ? groupById.get(groupId) : undefined;

    const originalId = productCategoryId(product);
    const currentId = cluster?.targetCategoryId ?? product.categoryId;

    const titleWas = product.originalGoodsTitle ?? product.goodsTitle;
    const titleUkWas =
      product.originalGoodsTitleUk ?? product.goodsTitleUk ?? "";
    const colorWas = product.originalColor ?? null;

    const categoryChanged = originalId !== currentId;
    const titleChanged = product.goodsTitle !== titleWas;
    const titleUkChanged = product.goodsTitleUk !== titleUkWas;
    const colorChanged = product.color !== colorWas;
    const hasGroup = Boolean(group?.title);

    if (categoryChanged) {
      categoryRows.push({
        id: product.goodsId,
        categoryNew:
          cluster?.targetCategoryTitle ?? product.categoryTitle ?? "",
        categoryIdNew: currentId,
      });
    }

    if (titleChanged || titleUkChanged || colorChanged || hasGroup) {
      changeRows.push({
        id: product.goodsId,
        titleWas,
        titleNew: titleChanged ? product.goodsTitle : "",
        titleUkWas,
        titleUkNew: titleUkChanged ? (product.goodsTitleUk ?? "") : "",
        colorWas,
        colorNew: colorChanged ? product.color : null,
        groupNew: group?.title ?? "",
      });
    }
  }

  return { categoryRows, changeRows };
}
