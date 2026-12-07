import { normalizeTitle } from "@/lib/grouping/cluster";
import {
  normalizeTitleAfterLlm,
  normalizeTitleBeforeLlm,
  type CleanTitleResult,
} from "@/lib/llm/title-cleanup";
import { sortProductIds } from "@/lib/product";
import type { Group, Product } from "@/lib/types";

/**
 * Подставляет очищенные названия в группы-кандидаты. Группы без
 * результата или с тем же названием не меняются. `groups` изменяется.
 * Возвращает, сколько названий изменилось.
 */
export function applyCleanedTitles(
  groups: Map<number, Group>,
  candidates: Group[],
  results: Map<string, CleanTitleResult>,
): number {
  let cleaned = 0;
  for (const group of candidates) {
    const result = results.get(String(group.id));
    const title = result
      ? normalizeTitleAfterLlm(normalizeTitleBeforeLlm(result.title.trim()))
      : "";
    if (!title || title === group.title) continue;
    groups.set(group.id, {
      ...group,
      title,
      titleKey: normalizeTitle(title),
      titleSource: "llm",
    });
    cleaned++;
  }
  return cleaned;
}

/**
 * После очистки названия могут совпасть — сливает автоматические группы с
 * одинаковым названием внутри категории в группу с меньшим номером.
 * Ручные группы не трогает. `groups` изменяется. Возвращает, сколько групп
 * поглощено.
 */
export function mergeIdenticalTitles(
  groups: Map<number, Group>,
  products: Map<number, Product>,
): number {
  const buckets = new Map<string, Group[]>();
  for (const group of groups.values()) {
    if (group.titleSource === "manual" || group.manual) continue;
    const key = `${group.categoryId}\u0000${group.titleKey}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(group);
    else buckets.set(key, [group]);
  }

  let merged = 0;
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue;
    bucket.sort((a, b) => a.number - b.number);
    const target = bucket[0];
    groups.set(target.id, {
      ...target,
      productIds: sortProductIds(
        bucket.flatMap((group) => group.productIds),
        products,
      ),
    });
    for (const source of bucket.slice(1)) {
      groups.delete(source.id);
      merged++;
    }
  }
  return merged;
}
