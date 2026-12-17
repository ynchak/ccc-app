"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Delete02Icon,
  Download01Icon,
  FileImportIcon,
  FilterIcon,
  GroupLayersIcon,
  MoreHorizontalIcon,
  UnfoldLessIcon,
  UnfoldMoreIcon,
  Undo02Icon,
} from "@hugeicons/core-free-icons";

import { MetaDot } from "@/components/app-header";
import { ColorFilterMenu } from "@/components/categories/color-filter-menu";
import { CardSizeMenu } from "@/components/groups/card-size-menu";
import { MenuCheck, ToolbarMenuButton } from "@/components/groups/group-toolbar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SearchField } from "@/components/ui/search-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { CardWidth } from "@/lib/card-size";
import { categoriesLabel, groupsLabel, productsLabel } from "@/lib/plural";
import type { ColorOption } from "@/lib/category/color-filter";
import type { ChangeFilter } from "@/lib/store/category-view-store";
import type { CategoryRef } from "@/lib/types";

const CHANGE_FILTER_OPTIONS: { value: ChangeFilter; label: string }[] = [
  { value: "all", label: "Усі" },
  { value: "pending", label: "Не оброблені" },
  { value: "changed", label: "Змінені" },
  { value: "reviewed", label: "Перевірені" },
];

/** Сводка файла категорий под названием в хедере. */
export function CategoryHeaderMeta({
  categories,
  clusters,
  products,
  attention,
}: {
  categories: number;
  clusters: number;
  products: number;
  attention: number;
}) {
  return (
    <>
      <span className="truncate">
        {categoriesLabel(categories)} · {groupsLabel(clusters)} ·{" "}
        {productsLabel(products)}
      </span>
      {attention > 0 ? (
        <span className="inline-flex shrink-0 items-center gap-1.5">
          <MetaDot />
          <span className="font-medium text-destructive">
            {attention} потребують уваги
          </span>
        </span>
      ) : null}
    </>
  );
}

/**
 * Действия над файлом категорий (первая строка хедера). Главное действие —
 * переход к группировке; экспорт изменений — второстепенное.
 */
export function CategoryHeaderActions({
  hasDataset,
  onImport,
  onAddCategory,
  onExport,
  canExport,
  isExporting,
  onTransition,
  isTransitioning,
  locked,
  onUndo,
  canUndo,
  isUndoing,
  onClearUserCategories,
  canClearUserCategories,
}: {
  hasDataset: boolean;
  /** Файл уже передан в группировку — переход открывает её. */
  locked: boolean;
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
}) {
  return (
    <>
      {hasDataset && !locked ? (
        <Button
          variant="ghost"
          size="icon"
          onClick={onUndo}
          disabled={!canUndo || isUndoing}
          aria-label="Скасувати дію"
          title={isUndoing ? "Скасування…" : "Скасувати дію (Ctrl+Z)"}
        >
          <HugeiconsIcon icon={Undo02Icon} />
        </Button>
      ) : null}

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="icon" aria-label="Інші дії" />
          }
        >
          <HugeiconsIcon icon={MoreHorizontalIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-60">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={onImport}>
              <HugeiconsIcon icon={FileImportIcon} data-icon="inline-start" />
              Завантажити CSV
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Довідник категорій</DropdownMenuLabel>
            <DropdownMenuItem onClick={onAddCategory}>
              <HugeiconsIcon icon={Add01Icon} data-icon="inline-start" />
              Додати категорію
            </DropdownMenuItem>
            {canClearUserCategories ? (
              <DropdownMenuItem
                variant="destructive"
                onClick={onClearUserCategories}
              >
                <HugeiconsIcon icon={Delete02Icon} data-icon="inline-start" />
                Очистити додані мною
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      {hasDataset ? (
        <Button
          variant="secondary"
          onClick={onExport}
          disabled={!canExport || isExporting}
          className="ml-1"
          title="Вивантажити змінені товари у XLSX"
        >
          <HugeiconsIcon icon={Download01Icon} data-icon="inline-start" />
          <span className="hidden sm:inline">
            {isExporting ? "Експорт…" : "Експорт змін"}
          </span>
        </Button>
      ) : null}

      <Button onClick={onTransition} disabled={isTransitioning}>
        <HugeiconsIcon icon={GroupLayersIcon} data-icon="inline-start" />
        {isTransitioning
          ? "Перехід…"
          : locked
            ? "Відкрити групування"
            : "До групування"}
      </Button>
    </>
  );
}

/** Панель вида для потока категорий (вторая строка хедера). */
export function CategoryViewToolbar({
  search,
  onSearchChange,
  cardSize,
  onCardSizeChange,
  categories,
  categoryFilter,
  onCategoryFilterChange,
  colors,
  colorFilter,
  onColorFilterChange,
  changeFilter,
  onChangeFilterChange,
  changeCounts,
  onExpandAll,
  onCollapseAll,
  showSectionControls,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  cardSize: CardWidth;
  onCardSizeChange: (value: CardWidth) => void;
  categories: (CategoryRef & { count?: number })[];
  categoryFilter: string | null;
  onCategoryFilterChange: (value: string | null) => void;
  colors: ColorOption[];
  colorFilter: readonly string[];
  onColorFilterChange: (value: string[]) => void;
  changeFilter: ChangeFilter;
  onChangeFilterChange: (value: ChangeFilter) => void;
  changeCounts: Record<ChangeFilter, number>;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  /** Разворачивать/сворачивать имеет смысл только в списке категорий. */
  showSectionControls: boolean;
}) {
  const categoryTitle =
    categoryFilter === null
      ? "Усі категорії"
      : (categories.find((category) => category.id === categoryFilter)
          ?.title ?? categoryFilter);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <SegmentedControl
        size="sm"
        label="Фільтр груп за станом"
        value={changeFilter}
        onChange={onChangeFilterChange}
        options={CHANGE_FILTER_OPTIONS.map((option) => ({
          ...option,
          count: changeCounts[option.value],
        }))}
      />

      <SearchField
        className="max-w-md min-w-48 flex-1"
        value={search}
        hasValue={Boolean(search)}
        onClear={() => onSearchChange("")}
        onChange={(event) => onSearchChange(event.target.value)}
        placeholder="Пошук категорії, групи, ID, артикулу або кольору"
        aria-label="Пошук"
      />

      <div className="ml-auto flex items-center gap-1">
        <ColorFilterMenu
          options={colors}
          value={colorFilter}
          onChange={onColorFilterChange}
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <ToolbarMenuButton
                icon={FilterIcon}
                label={categoryTitle}
                active={categoryFilter !== null}
                aria-label={`Категорія: ${categoryTitle}`}
              />
            }
          />
          <DropdownMenuContent align="end" className="max-w-80 min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Категорія</DropdownMenuLabel>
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
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                      {category.count}
                    </span>
                  ) : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        {showSectionControls ? (
          <>
            <Button
              variant="ghost"
              size="icon"
              onClick={onExpandAll}
              aria-label="Розгорнути всі категорії"
              title="Розгорнути всі"
            >
              <HugeiconsIcon icon={UnfoldMoreIcon} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={onCollapseAll}
              aria-label="Згорнути всі категорії"
              title="Згорнути всі"
            >
              <HugeiconsIcon icon={UnfoldLessIcon} />
            </Button>
          </>
        ) : null}

        <CardSizeMenu value={cardSize} onChange={onCardSizeChange} />
      </div>
    </div>
  );
}
