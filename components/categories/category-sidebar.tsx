"use client";

import { GroupLayersIcon } from "@hugeicons/core-free-icons";

import { DatasetSidebar } from "@/components/dataset-sidebar";
import { clustersLabel, productsLabel } from "@/lib/plural";
import { useCategoryStore } from "@/lib/store/category-store";

/** Левая панель режима Категории. */
export function CategorySidebar({
  open,
  collapsed,
  onClose,
  onImport,
}: {
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
  onImport: () => void;
}) {
  const datasets = useCategoryStore((state) => state.datasets);
  const activeDatasetId = useCategoryStore((state) => state.activeDatasetId);
  const switchDataset = useCategoryStore((state) => state.switchDataset);
  const removeDataset = useCategoryStore((state) => state.removeDataset);
  const renameDataset = useCategoryStore((state) => state.renameDataset);

  return (
    <DatasetSidebar
      open={open}
      collapsed={collapsed}
      onClose={onClose}
      onImport={onImport}
      subtitle="крок 1 · категорії"
      listTitle="Файли категорій"
      datasets={datasets}
      activeDatasetId={activeDatasetId}
      onSelect={(id) => void switchDataset(id)}
      onRename={renameDataset}
      onRemove={(id) => void removeDataset(id)}
      renderDetails={(dataset) => (
        <span className="text-xs text-muted-foreground">
          {productsLabel(dataset.rowCount)} ·{" "}
          {clustersLabel(dataset.clusterCount ?? dataset.groupCount)}
        </span>
      )}
      deleteDescription="разом із товарами та кластерами"
      switchLink={{
        href: "/",
        label: "До групування",
        icon: GroupLayersIcon,
      }}
    />
  );
}
