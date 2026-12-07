import type { Group, Product } from "@/lib/types";
import { compareUk } from "@/lib/compare";

/**
 * Строки экспорта режима Группировка (файл не из потока Категорий):
 * `id`, `Название`, `Категория`, `Группа`.
 */
export interface ExportRow {
  id: string;
  goodsTitle: string;
  categoryTitle: string;
  groupTitle: string;
}

/**
 * Формирует строки экспорта, сортируя их по названию группы.
 *
 * Внутри группы товары идут в исходном порядке файла. Товары без группы
 * оказываются в конце. Категория используется как вторичный ключ, чтобы
 * одинаковые названия групп из разных категорий не перемешивались.
 */
export function buildExportRows(
  products: Iterable<Product>,
  groups: Iterable<Group>,
  productToGroup: Map<number, number>,
): ExportRow[] {
  const groupById = new Map([...groups].map((g) => [g.id, g]));

  return [...products]
    .map((product) => {
      const groupId = productToGroup.get(product.id);
      const group = groupId !== undefined ? groupById.get(groupId) : undefined;
      return {
        row: {
          id: product.goodsId,
          goodsTitle: product.goodsTitle,
          categoryTitle: product.categoryTitle,
          groupTitle: group?.title ?? "",
        },
        order: product.order,
      };
    })
    .sort((a, b) => {
      if (a.row.groupTitle !== b.row.groupTitle) {
        if (!a.row.groupTitle) return 1;
        if (!b.row.groupTitle) return -1;
        return compareUk(a.row.groupTitle, b.row.groupTitle);
      }
      if (a.row.categoryTitle !== b.row.categoryTitle) {
        return compareUk(a.row.categoryTitle, b.row.categoryTitle);
      }
      return a.order - b.order;
    })
    .map(({ row }) => row);
}
