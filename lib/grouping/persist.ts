import { compareByCategoryAndTitle } from "@/lib/compare";
import { saveDataset, type SavedDataset } from "@/lib/db/idb";
import type { ClusteredGroup } from "@/lib/grouping/cluster";
import type { Dataset, NewProduct } from "@/lib/types";

/**
 * Сохраняет сгруппированный файл: датасет, товары и группы одной
 * транзакцией. Используется при импорте в Группировку и при переходе из
 * Категорий.
 *
 * Номера групп задаются один раз — в порядке «категория, затем название»
 * — и дальше не меняются. `order` — порядок групп после группировки.
 * `memberIndexes` групп указывают на позиции в `products`.
 */
export async function saveGroupedDataset(
  draft: Omit<Dataset, "id">,
  products: NewProduct[],
  groups: ClusteredGroup[],
): Promise<SavedDataset> {
  const numberByGroup = new Map(
    [...groups]
      .sort(compareByCategoryAndTitle)
      .map((group, index) => [group, index + 1]),
  );

  return saveDataset(
    draft,
    products,
    groups.map((group, index) => ({
      number: numberByGroup.get(group) ?? index + 1,
      title: group.title,
      titleRaw: group.titleRaw,
      titleKey: group.titleKey,
      titleSource: "derived" as const,
      categoryId: group.categoryId,
      categoryTitle: group.categoryTitle,
      // memberIndexes уже отсортированы в порядке исходного файла.
      memberIndexes: group.memberIndexes,
      order: index,
    })),
  );
}
