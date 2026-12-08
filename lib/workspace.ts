import { findLinkedGrouping } from "@/lib/category/flow";
import type { Dataset } from "@/lib/types";

/**
 * Работа в общем списке файлов.
 *
 * Обычный файл — только группировка. Файл, начатый с категорий, — один
 * пункт на оба шага: группировка, собранная из него, отдельно не
 * показывается.
 */
export interface WorkspaceEntry {
  /** Основной файл: файл категорий или обычная группировка. */
  dataset: Dataset;
  kind: "grouping" | "categories";
  /** Файл группировки этой работы (для обычной — он же). */
  groupingId: number | null;
  /** Категории зафиксированы: группировка уже собрана. */
  locked: boolean;
}

export function buildWorkspaceEntries(
  datasets: readonly Dataset[],
): WorkspaceEntry[] {
  const entries: WorkspaceEntry[] = [];
  const linkedIds = new Set<number>();

  for (const dataset of datasets) {
    if (dataset.stage !== "categories") continue;
    const linked = findLinkedGrouping(datasets, dataset.id);
    if (linked) linkedIds.add(linked.id);
    entries.push({
      dataset,
      kind: "categories",
      groupingId: linked?.id ?? null,
      locked: linked !== null,
    });
  }

  for (const dataset of datasets) {
    if (dataset.stage === "categories" || linkedIds.has(dataset.id)) continue;
    entries.push({
      dataset,
      kind: "grouping",
      groupingId: dataset.id,
      locked: false,
    });
  }

  // Свежие сверху; у работы из категорий — по времени исходного файла.
  return entries.sort((a, b) => b.dataset.importedAt - a.dataset.importedAt);
}

/** Пункт списка, к которому относится открытый файл группировки. */
export function entryForGrouping(
  entries: readonly WorkspaceEntry[],
  groupingId: number | null,
): WorkspaceEntry | null {
  if (groupingId === null) return null;
  return entries.find((entry) => entry.groupingId === groupingId) ?? null;
}

/** Пункт списка для открытого файла категорий. */
export function entryForCategories(
  entries: readonly WorkspaceEntry[],
  categoryId: number | null,
): WorkspaceEntry | null {
  if (categoryId === null) return null;
  return (
    entries.find(
      (entry) => entry.kind === "categories" && entry.dataset.id === categoryId,
    ) ?? null
  );
}
