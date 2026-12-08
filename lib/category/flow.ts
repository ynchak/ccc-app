import type { Dataset } from "@/lib/types";

/**
 * Группировка, собранная из файла категорий.
 *
 * Файл категорий и его группировка — два шага одной работы: пока группировка
 * существует, категории зафиксированы. Если из-за старых версий приложения
 * копий несколько, связанной считается самая свежая.
 */
export function findLinkedGrouping(
  datasets: readonly Dataset[],
  categoryDatasetId: number,
): Dataset | null {
  let linked: Dataset | null = null;
  for (const dataset of datasets) {
    if (dataset.stage === "categories") continue;
    if (dataset.sourceDatasetId !== categoryDatasetId) continue;
    if (!linked || dataset.importedAt > linked.importedAt) linked = dataset;
  }
  return linked;
}
