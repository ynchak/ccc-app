"use client";

import { useEffect, useMemo } from "react";
import { Folder01Icon, TagsIcon } from "@hugeicons/core-free-icons";

import { DatasetSidebar } from "@/components/dataset-sidebar";
import { formatUsd } from "@/lib/ai-cost";
import {
  deleteDataset as dbDeleteDataset,
  renameDataset as dbRenameDataset,
  setSetting,
} from "@/lib/db/idb";
import { clustersLabel, groupsLabel, productsLabel } from "@/lib/plural";
import {
  CATEGORY_ACTIVE_DATASET_KEY,
  GROUPING_ACTIVE_DATASET_KEY,
} from "@/lib/settings-keys";
import { useAppStore } from "@/lib/store/app-store";
import { useCategoryStore } from "@/lib/store/category-store";
import { useFilesStore } from "@/lib/store/files-store";
import { notify } from "@/lib/store/toast-store";
import {
  buildWorkspaceEntries,
  entryForCategories,
  entryForGrouping,
} from "@/lib/workspace";
import { openWorkspaceMode } from "@/lib/workspace-mode";

/** Дата импорта в коротком виде. */
function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat("uk-UA", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

/**
 * Общий список файлов для обоих режимов. Файл, начатый с категорий, — один
 * пункт на оба шага: клик открывает шаг, на котором идёт работа.
 */
export function WorkspaceSidebar({
  mode,
  open,
  collapsed,
  onClose,
  onImport,
}: {
  /** Какой режим открыт на текущей странице. */
  mode: "grouping" | "categories";
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
  onImport: () => void;
}) {
  const files = useFilesStore((s) => s.datasets);
  const refresh = useFilesStore((s) => s.refresh);
  const removingIds = useFilesStore((s) => s.removingIds);

  // Сторы режимов меняют свои списки при импорте, удалении и переходе —
  // тогда перечитываем общий список.
  const groupingDatasets = useAppStore((s) => s.datasets);
  const categoryDatasets = useCategoryStore((s) => s.datasets);
  const linkedGroupingId = useCategoryStore((s) => s.linkedGroupingId);
  useEffect(() => {
    void refresh();
  }, [groupingDatasets, categoryDatasets, linkedGroupingId, refresh]);

  const groupingActiveId = useAppStore((s) => s.activeDatasetId);
  const categoryActiveId = useCategoryStore((s) => s.activeDatasetId);

  const entries = useMemo(() => buildWorkspaceEntries(files), [files]);
  const entryById = useMemo(
    () => new Map(entries.map((entry) => [entry.dataset.id, entry])),
    [entries],
  );
  const activeEntry =
    mode === "grouping"
      ? entryForGrouping(entries, groupingActiveId)
      : entryForCategories(entries, categoryActiveId);

  const handleSelect = async (datasetId: number) => {
    const entry = entryById.get(datasetId);
    if (!entry) return;

    // Обычный файл и зафиксированные категории открываются в группировке.
    if (entry.kind === "grouping" || entry.locked) {
      const groupingId = entry.groupingId;
      if (groupingId === null) return;
      if (mode === "grouping") {
        await useAppStore.getState().switchDataset(groupingId);
      } else {
        await setSetting(GROUPING_ACTIVE_DATASET_KEY, groupingId);
        openWorkspaceMode("grouping");
      }
      return;
    }

    if (mode === "categories") {
      await useCategoryStore.getState().switchDataset(datasetId);
    } else {
      await setSetting(CATEGORY_ACTIVE_DATASET_KEY, datasetId);
      openWorkspaceMode("categories");
    }
  };

  const handleRename = async (datasetId: number, name: string) => {
    const entry = entryById.get(datasetId);
    if (!entry) return false;
    let ok = true;
    if (entry.kind === "categories" && mode === "categories") {
      ok = await useCategoryStore.getState().renameDataset(datasetId, name);
    } else if (entry.kind === "grouping" && mode === "grouping") {
      ok = await useAppStore.getState().renameDataset(datasetId, name);
    } else {
      const value = name.trim();
      if (!value) return false;
      await dbRenameDataset(datasetId, value);
    }
    await refresh();
    return ok;
  };

  const handleRemove = async (datasetId: number) => {
    const entry = entryById.get(datasetId);
    if (!entry) return;

    // Пункт уходит из списка сразу, а IndexedDB очищается фоном.
    const { setRemoving } = useFilesStore.getState();
    setRemoving([datasetId], true);
    try {
      if (entry.kind === "categories") {
        if (mode === "categories") {
          // Стор категорий сам удалит и связанную группировку.
          await useCategoryStore.getState().removeDataset(datasetId);
        } else {
          if (entry.groupingId !== null) {
            await useAppStore.getState().removeDataset(entry.groupingId);
          }
          await dbDeleteDataset(datasetId);
        }
      } else if (mode === "grouping") {
        await useAppStore.getState().removeDataset(datasetId);
      } else {
        await dbDeleteDataset(datasetId);
      }
    } catch {
      notify("Не вдалося видалити файл", "error");
    } finally {
      // Сначала перечитываем список, чтобы пункт не мелькнул снова.
      await refresh();
      setRemoving([datasetId], false);
    }
  };

  return (
    <DatasetSidebar
      open={open}
      collapsed={collapsed}
      onClose={onClose}
      onImport={onImport}
      onHome={() => openWorkspaceMode("grouping")}
      subtitle="підготовка товарів"
      listTitle="Файли"
      datasets={entries.map((entry) => entry.dataset)}
      activeDatasetId={activeEntry?.dataset.id ?? null}
      removingIds={removingIds}
      onSelect={(id) => void handleSelect(id)}
      onRename={handleRename}
      onRemove={(id) => void handleRemove(id)}
      itemIcon={(dataset) =>
        entryById.get(dataset.id)?.kind === "categories"
          ? TagsIcon
          : Folder01Icon
      }
      renderDetails={(dataset) => {
        const entry = entryById.get(dataset.id);
        const isCategories = entry?.kind === "categories";
        return (
          <>
            <span className="text-xs text-muted-foreground">
              {productsLabel(dataset.rowCount)} ·{" "}
              {isCategories
                ? clustersLabel(dataset.clusterCount ?? dataset.groupCount)
                : groupsLabel(dataset.groupCount)}
              {dataset.aiCostUsd && dataset.aiCostUsd > 0
                ? ` · AI ${formatUsd(dataset.aiCostUsd)}`
                : ""}
            </span>
            {isCategories ? (
              <span className="text-xs font-medium text-primary">
                {entry?.locked
                  ? "Крок 2 з 2 · групування"
                  : "Крок 1 з 2 · категорії"}
              </span>
            ) : null}
            <span className="text-xs text-muted-foreground/80">
              {formatDate(dataset.importedAt)}
            </span>
          </>
        );
      }}
      deleteDescription={(dataset) => {
        const entry = entryById.get(dataset.id);
        if (entry?.kind !== "categories") return "разом із товарами та групами";
        return entry.locked
          ? "разом із категоріями та групуванням"
          : "разом із товарами та кластерами";
      }}
    />
  );
}
