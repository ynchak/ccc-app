"use client";

import { Folder01Icon, TagsIcon } from "@hugeicons/core-free-icons";

import { DatasetSidebar } from "@/components/dataset-sidebar";
import { formatUsd } from "@/lib/ai-cost";
import { groupsLabel, productsLabel } from "@/lib/plural";
import { useAppStore } from "@/lib/store/app-store";

/** Дата импорта в коротком виде. */
function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat("uk-UA", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

/** Левая панель режима Группировка. */
export function AppSidebar({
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
  const datasets = useAppStore((s) => s.datasets);
  const activeDatasetId = useAppStore((s) => s.activeDatasetId);
  const switchDataset = useAppStore((s) => s.switchDataset);
  const removeDataset = useAppStore((s) => s.removeDataset);
  const renameDataset = useAppStore((s) => s.renameDataset);

  return (
    <DatasetSidebar
      open={open}
      collapsed={collapsed}
      onClose={onClose}
      onImport={onImport}
      subtitle="групування товарів"
      listTitle="Файли"
      datasets={datasets}
      activeDatasetId={activeDatasetId}
      onSelect={(id) => void switchDataset(id)}
      onRename={renameDataset}
      onRemove={(id) => void removeDataset(id)}
      itemIcon={Folder01Icon}
      renderDetails={(dataset) => (
        <>
          <span className="text-xs text-muted-foreground">
            {productsLabel(dataset.rowCount)} · {groupsLabel(dataset.groupCount)}
            {dataset.aiCostUsd && dataset.aiCostUsd > 0
              ? ` · AI ${formatUsd(dataset.aiCostUsd)}`
              : ""}
          </span>
          <span className="text-[11px] text-muted-foreground/70">
            {formatDate(dataset.importedAt)}
          </span>
        </>
      )}
      deleteDescription="разом із товарами та групами"
      switchLink={{
        href: "/categories",
        label: "Спочатку категорії",
        icon: TagsIcon,
      }}
    />
  );
}
