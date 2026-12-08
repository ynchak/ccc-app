"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Cancel01Icon,
  Delete02Icon,
  Download01Icon,
  FileImportIcon,
  FilterIcon,
  GroupLayersIcon,
  Search01Icon,
  Tick02Icon,
  Undo02Icon,
} from "@hugeicons/core-free-icons";

import { CardSizeMenu } from "@/components/groups/card-size-menu";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { CardWidth } from "@/lib/card-size";
import type { ChangeFilter } from "@/lib/store/category-view-store";
import type { CategoryRef } from "@/lib/types";

function MenuCheck({ checked }: { checked: boolean }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
      {checked ? (
        <HugeiconsIcon icon={Tick02Icon} className="size-3.5" />
      ) : null}
    </span>
  );
}

const CHANGE_FILTER_LABELS: Record<ChangeFilter, string> = {
  all: "Усі групи",
  changed: "Змінені",
  unchanged: "Не змінені",
};

/** Контролы хедера для потока категорий. */
export function CategoryHeaderControls({
  search,
  onSearchChange,
  cardSize,
  onCardSizeChange,
  onImport,
  onAddCategory,
  onExport,
  canExport,
  isExporting,
  onTransition,
  isTransitioning,
  onUndo,
  canUndo,
  isUndoing,
  onClearUserCategories,
  canClearUserCategories,
  categories,
  categoryFilter,
  onCategoryFilterChange,
  changeFilter,
  onChangeFilterChange,
  changedClusters,
  totalClusters,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  cardSize: CardWidth;
  onCardSizeChange: (value: CardWidth) => void;
  onImport: () => void;
  onAddCategory: () => void;
  onExport: () => void;
  canExport: boolean;
  isExporting: boolean;
  onTransition: () => void;
  isTransitioning: boolean;
  onUndo: () => void;
  canUndo: boolean;
  isUndoing: boolean;
  onClearUserCategories: () => void;
  canClearUserCategories: boolean;
  categories: (CategoryRef & { count?: number })[];
  categoryFilter: string | null;
  onCategoryFilterChange: (value: string | null) => void;
  changeFilter: ChangeFilter;
  onChangeFilterChange: (value: ChangeFilter) => void;
  changedClusters: number;
  totalClusters: number;
}) {
  const changeCounts: Record<ChangeFilter, number> = {
    all: totalClusters,
    changed: changedClusters,
    unchanged: totalClusters - changedClusters,
  };
  const filterActive = categoryFilter !== null || changeFilter !== "all";
  const categoryTitle =
    categoryFilter === null
      ? "Усі категорії"
      : (categories.find((category) => category.id === categoryFilter)
          ?.title ?? categoryFilter);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-40 flex-1">
        <HugeiconsIcon
          icon={Search01Icon}
          className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Пошук категорії, групи, ID, артикулу або кольору…"
          className={search ? "pr-8 pl-8" : "pl-8"}
        />
        {search ? (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            aria-label="Очистити пошук"
            title="Очистити пошук"
            className="absolute top-1/2 right-2 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
          </button>
        ) : null}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant={filterActive ? "secondary" : "outline"}
              size="icon"
              aria-label="Фільтр груп"
              title={`${categoryTitle} · ${CHANGE_FILTER_LABELS[changeFilter]}`}
            />
          }
        >
          <HugeiconsIcon icon={FilterIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56 max-w-80">
          <DropdownMenuGroup>
            {(Object.keys(CHANGE_FILTER_LABELS) as ChangeFilter[]).map(
              (value) => (
                <DropdownMenuItem
                  key={value}
                  onClick={() => onChangeFilterChange(value)}
                >
                  <MenuCheck checked={changeFilter === value} />
                  <span className="truncate">{CHANGE_FILTER_LABELS[value]}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {changeCounts[value]}
                  </span>
                </DropdownMenuItem>
              ),
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => onCategoryFilterChange(null)}>
              <MenuCheck checked={categoryFilter === null} />
              <span className="truncate">Усі категорії</span>
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {categories.map((category) => (
              <DropdownMenuItem
                key={category.id || "no-category"}
                onClick={() => onCategoryFilterChange(category.id)}
              >
                <MenuCheck checked={categoryFilter === category.id} />
                <span className="min-w-0 truncate" title={category.title}>
                  {category.title}
                </span>
                {category.count !== undefined ? (
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                    {category.count}
                  </span>
                ) : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <CardSizeMenu value={cardSize} onChange={onCardSizeChange} />

      <Button
        variant="outline"
        size="icon"
        onClick={onImport}
        aria-label="Завантажити CSV"
        title="Завантажити CSV"
      >
        <HugeiconsIcon icon={FileImportIcon} />
      </Button>

      <Button
        variant="outline"
        onClick={onAddCategory}
        title="Додати категорію в спільний довідник сервісу"
      >
        <HugeiconsIcon icon={Add01Icon} data-icon="inline-start" />
        Категорія
      </Button>

      {canClearUserCategories ? (
        <Button
          variant="outline"
          size="icon"
          onClick={onClearUserCategories}
          title="Очистити додані вами категорії"
          aria-label="Очистити додані вами категорії"
        >
          <HugeiconsIcon icon={Delete02Icon} className="size-4" />
        </Button>
      ) : null}

      <Button variant="outline" onClick={onUndo} disabled={!canUndo || isUndoing}>
        <HugeiconsIcon icon={Undo02Icon} data-icon="inline-start" />
        {isUndoing ? "Скасування…" : "Скасувати"}
      </Button>

      <Button variant="outline" onClick={onExport} disabled={!canExport || isExporting}>
        <HugeiconsIcon icon={Download01Icon} data-icon="inline-start" />
        {isExporting ? "Експорт…" : "Експорт змін"}
      </Button>

      <Button onClick={onTransition} disabled={isTransitioning}>
        <HugeiconsIcon icon={GroupLayersIcon} data-icon="inline-start" />
        {isTransitioning ? "Перехід…" : "До групування"}
      </Button>
    </div>
  );
}
