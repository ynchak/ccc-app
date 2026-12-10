"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  Cancel01Icon,
  CheckmarkCircleIcon,
  Download01Icon,
  FileImportIcon,
  FilterIcon,
  GroupLayersIcon,
  Loading03Icon,
  MoreHorizontalIcon,
  Refresh01Icon,
  SortingAZ01Icon,
  SentIcon,
  SparklesIcon,
  TagsIcon,
  Tick02Icon,
  Undo02Icon,
} from "@hugeicons/core-free-icons";

import { MetaDot } from "@/components/app-header";
import { CardSizeMenu } from "@/components/groups/card-size-menu";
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
import { formatUsd } from "@/lib/ai-cost";
import { groupsLabel, productsLabel, singlesLabel } from "@/lib/plural";
import {
  useAppStore,
  useCategories,
  useCounters,
  type QuickFilter,
  type SortBy,
} from "@/lib/store/app-store";
import { UNCATEGORIZED } from "@/lib/product";

/** Подписи вариантов сортировки. */
const SORT_LABELS: Record<SortBy, string> = {
  order: "За порядком",
  title: "За назвою",
  count: "За кількістю",
  category: "За категорією",
};

/** Быстрые фильтры. */
const QUICK_FILTERS: { value: QuickFilter; label: string }[] = [
  { value: "all", label: "Усі" },
  { value: "singles", label: "Одиночні" },
];

/** Галочка выбранного пункта меню. */
export function MenuCheck({ checked }: { checked: boolean }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center text-primary">
      {checked ? (
        <HugeiconsIcon icon={Tick02Icon} className="size-3.5" />
      ) : null}
    </span>
  );
}

/**
 * Кнопка-меню панели вида: иконка всегда, подпись — когда хватает места.
 */
export function ToolbarMenuButton({
  icon,
  label,
  active = false,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "children"> & {
  icon: typeof FilterIcon;
  label: string;
  active?: boolean;
}) {
  return (
    <Button
      variant={active ? "secondary" : "ghost"}
      size="sm"
      title={label}
      className={active ? "text-foreground" : "text-muted-foreground"}
      {...props}
    >
      <HugeiconsIcon icon={icon} data-icon="inline-start" />
      <span className="hidden max-w-44 truncate xl:inline">{label}</span>
      <HugeiconsIcon
        icon={ArrowDown01Icon}
        className="hidden size-3.5 opacity-60 xl:block"
      />
    </Button>
  );
}

/** Сводка файла под названием в хедере. */
export function GroupHeaderMeta({ saved }: { saved: boolean }) {
  const counters = useCounters();
  return (
    <>
      <span className="truncate">
        {productsLabel(counters.products)} · {groupsLabel(counters.groups)}
        {counters.singles > 0 ? ` · ${singlesLabel(counters.singles)}` : ""}
        {counters.productsWithoutPhotos > 0
          ? ` · без фото: ${counters.productsWithoutPhotos}`
          : ""}
      </span>
      {saved ? (
        <span className="hidden shrink-0 items-center gap-1 sm:inline-flex">
          <MetaDot />
          <HugeiconsIcon icon={CheckmarkCircleIcon} className="size-3.5" />
          Збережено
        </span>
      ) : null}
    </>
  );
}

/**
 * Действия над файлом целиком (первая строка хедера): пропозиции, ШІ,
 * отмена, прочее и главное действие — экспорт.
 */
export function GroupHeaderActions({
  onExport,
  isExporting,
  onSendToKrusty,
  isSendingToKrusty,
  onUndo,
  canUndo,
  onCleanTitles,
  isCleaning,
  cleanupRunsLeft,
  cleanupLimitReached,
  aiCostUsd,
  suggestionCount,
  onOpenSuggestions,
  onImport,
  onOpenCategories,
}: {
  onExport: () => void;
  isExporting: boolean;
  /** Передать файл в форму Krusty через расширение; нет — кнопки нет. */
  onSendToKrusty?: () => void;
  isSendingToKrusty: boolean;
  onUndo: () => void;
  canUndo: boolean;
  onCleanTitles: () => void;
  isCleaning: boolean;
  cleanupRunsLeft: number;
  cleanupLimitReached: boolean;
  aiCostUsd: number;
  suggestionCount: number;
  onOpenSuggestions: () => void;
  onImport: () => void;
  /** Возврат к своему файлу категорий, если группировка собрана из него. */
  onOpenCategories?: () => void;
}) {
  return (
    <>
      {suggestionCount > 0 ? (
        <Button
          variant="secondary"
          size="sm"
          onClick={onOpenSuggestions}
          aria-label={`Пропозиції: ${suggestionCount}`}
          title={`Пропозиції: ${suggestionCount}. Перевірити можливі об’єднання за моделлю`}
          className="bg-primary/10 text-primary hover:bg-primary/15"
        >
          <HugeiconsIcon icon={GroupLayersIcon} data-icon="inline-start" />
          <span className="hidden md:inline">Пропозиції</span>
          <span className="tabular-nums">{suggestionCount}</span>
        </Button>
      ) : null}

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Інструменти ШІ"
              title={isCleaning ? "Очищення назв…" : "Інструменти ШІ"}
            />
          }
        >
          <HugeiconsIcon
            icon={isCleaning ? Loading03Icon : SparklesIcon}
            className={isCleaning ? "animate-spin" : ""}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-72">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Штучний інтелект</DropdownMenuLabel>
            <DropdownMenuItem
              onClick={onCleanTitles}
              disabled={isCleaning || cleanupLimitReached}
              className="items-start"
            >
              <HugeiconsIcon
                icon={SparklesIcon}
                data-icon="inline-start"
                className="mt-0.5"
              />
              <span className="flex flex-col">
                <span>Очистити назви й перевірити моделі</span>
                <span className="text-xs text-muted-foreground">
                  {cleanupLimitReached
                    ? "Ліміт запусків для цього файлу вичерпано"
                    : `Залишилось запусків: ${cleanupRunsLeft}`}
                </span>
              </span>
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {aiCostUsd > 0 ? (
            <>
              <DropdownMenuSeparator />
              <div className="flex items-center justify-between px-2 py-1.5 text-xs text-muted-foreground">
                <span>Витрати на ШІ для файлу</span>
                <span className="tabular-nums">{formatUsd(aiCostUsd)}</span>
              </div>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        variant="ghost"
        size="icon"
        onClick={onUndo}
        disabled={!canUndo}
        aria-label="Скасувати дію"
        title="Скасувати дію (Ctrl+Z)"
      >
        <HugeiconsIcon icon={Undo02Icon} />
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="icon" aria-label="Інші дії" />
          }
        >
          <HugeiconsIcon icon={MoreHorizontalIcon} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={onImport}>
              <HugeiconsIcon icon={FileImportIcon} data-icon="inline-start" />
              Завантажити CSV
            </DropdownMenuItem>
            {onOpenCategories ? (
              <DropdownMenuItem onClick={onOpenCategories}>
                <HugeiconsIcon icon={TagsIcon} data-icon="inline-start" />
                Повернутися до категорій
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      {onSendToKrusty ? (
        <Button
          variant="tonal"
          onClick={onSendToKrusty}
          disabled={isSendingToKrusty}
          title="Відкрити Krusty і заповнити форму: флоу, номер заявки, файл"
          className="ml-1"
        >
          <HugeiconsIcon
            icon={isSendingToKrusty ? Loading03Icon : SentIcon}
            data-icon="inline-start"
            className={isSendingToKrusty ? "animate-spin" : undefined}
          />
          {isSendingToKrusty ? "Передаємо…" : "У Krusty"}
        </Button>
      ) : null}

      <Button onClick={onExport} disabled={isExporting} className="ml-1">
        <HugeiconsIcon icon={Download01Icon} data-icon="inline-start" />
        {isExporting ? (
          "Експорт…"
        ) : (
          <span>
            Експорт<span className="hidden sm:inline"> XLSX</span>
          </span>
        )}
      </Button>
    </>
  );
}

/**
 * Панель вида (вторая строка хедера): что показывать и как.
 */
export function GroupViewToolbar({
  onSearchChange,
}: {
  onSearchChange: (value: string) => void;
}) {
  const search = useAppStore((s) => s.search);
  const quickFilter = useAppStore((s) => s.quickFilter);
  const setQuickFilter = useAppStore((s) => s.setQuickFilter);
  const categoryFilter = useAppStore((s) => s.categoryFilter);
  const setCategoryFilter = useAppStore((s) => s.setCategoryFilter);
  const sortBy = useAppStore((s) => s.sortBy);
  const setSortBy = useAppStore((s) => s.setSortBy);
  const resort = useAppStore((s) => s.resort);
  const cardSize = useAppStore((s) => s.cardSize);
  const setCardSize = useAppStore((s) => s.setCardSize);
  const counters = useCounters();
  const categories = useCategories();

  // Текст поля живёт здесь и меняется сразу; в стор он уходит с задержкой.
  // Если бы поле брало значение из стора, React до конца задержки
  // возвращал бы старый текст: буквы появлялись с опозданием и терялись.
  const [searchText, setSearchText] = useState(search);
  // Поиск сменили снаружи (очистка, другой файл, возврат к месту) —
  // показываем новое значение. Своё отложенное значение совпадает с полем.
  const [syncedSearch, setSyncedSearch] = useState(search);
  if (search !== syncedSearch) {
    setSyncedSearch(search);
    setSearchText(search);
  }

  // Debounce поиска, чтобы не перерендеривать весь список при каждом нажатии клавиши.
  const searchDebounceRef = useRef<number | null>(null);
  const cancelDebounce = () => {
    if (searchDebounceRef.current) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
  };
  const handleSearchDebounced = useCallback(
    (value: string) => {
      if (searchDebounceRef.current) {
        window.clearTimeout(searchDebounceRef.current);
      }
      searchDebounceRef.current = window.setTimeout(() => {
        searchDebounceRef.current = null;
        onSearchChange(value);
      }, 300);
    },
    [onSearchChange],
  );

  // Сбрасываем таймер debounce при размонтировании.
  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) {
        window.clearTimeout(searchDebounceRef.current);
      }
    };
  }, []);

  const categoryLabel =
    categoryFilter === null
      ? "Усі категорії"
      : (categories.find((category) => category.id === categoryFilter)
          ?.title ?? (categoryFilter === "" ? UNCATEGORIZED : categoryFilter));

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <SegmentedControl
        size="sm"
        label="Швидкі фільтри"
        value={quickFilter}
        onChange={setQuickFilter}
        options={QUICK_FILTERS.map((filter) => ({
          value: filter.value,
          label: filter.label,
          count: filter.value === "singles" ? counters.singles : counters.groups,
        }))}
      />

      <SearchField
        className="max-w-md min-w-48 flex-1"
        value={searchText}
        hasValue={Boolean(searchText)}
        onClear={() => {
          cancelDebounce();
          setSearchText("");
          onSearchChange("");
        }}
        onChange={(event) => {
          const value = (event.target as HTMLInputElement).value;
          setSearchText(value);
          handleSearchDebounced(value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            // Сразу применяем поиск при нажатии Enter, не дожидаясь debounce.
            cancelDebounce();
            onSearchChange((event.target as HTMLInputElement).value);
          }
          if (event.key === "Escape" && searchText) {
            event.preventDefault();
            cancelDebounce();
            setSearchText("");
            onSearchChange("");
          }
        }}
        placeholder="Пошук за назвою, артикулом, id або кольором"
        aria-label="Пошук груп"
      />

      <div className="ml-auto flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <ToolbarMenuButton
                icon={FilterIcon}
                label={categoryLabel}
                active={categoryFilter !== null}
                aria-label={`Категорія: ${categoryLabel}`}
              />
            }
          />
          <DropdownMenuContent align="end" className="max-w-80 min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Категорія</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setCategoryFilter(null)}>
                <MenuCheck checked={categoryFilter === null} />
                <span className="truncate">Усі категорії</span>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {categories.map((category) => (
                <DropdownMenuItem
                  key={category.id || "no-category"}
                  onClick={() => setCategoryFilter(category.id)}
                >
                  <MenuCheck checked={categoryFilter === category.id} />
                  <span className="min-w-0 truncate" title={category.title}>
                    {category.title}
                  </span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                    {category.count}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <ToolbarMenuButton
                icon={SortingAZ01Icon}
                label={SORT_LABELS[sortBy]}
                aria-label={`Сортування: ${SORT_LABELS[sortBy]}`}
              />
            }
          />
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Сортування</DropdownMenuLabel>
              {(Object.keys(SORT_LABELS) as SortBy[]).map((value) => (
                <DropdownMenuItem key={value} onClick={() => setSortBy(value)}>
                  <MenuCheck checked={sortBy === value} />
                  {SORT_LABELS[value]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={resort}>
                <HugeiconsIcon icon={Refresh01Icon} data-icon="inline-start" />
                Пересортувати зараз
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <CardSizeMenu value={cardSize} onChange={setCardSize} />
      </div>
    </div>
  );
}

/**
 * Контекстная панель выбранных групп (третий уровень хедера).
 */
export function GroupSelectionRow({
  onMergeSelected,
}: {
  onMergeSelected: () => void;
}) {
  const selectedGroupIds = useAppStore((s) => s.selectedGroupIds);
  const clearGroupSelection = useAppStore((s) => s.clearGroupSelection);

  if (selectedGroupIds.size === 0) return null;

  return (
    <div className="flex animate-in flex-wrap items-center gap-2 rounded-xl bg-primary/[0.07] px-3 py-1.5 text-sm ring-1 ring-primary/15 duration-200 fade-in-0 slide-in-from-top-1">
      <span className="font-medium">
        Вибрано: {groupsLabel(selectedGroupIds.size)}
      </span>
      {selectedGroupIds.size >= 2 ? (
        <Button size="sm" onClick={onMergeSelected}>
          <HugeiconsIcon icon={GroupLayersIcon} data-icon="inline-start" />
          Об’єднати
        </Button>
      ) : (
        <span className="text-xs text-muted-foreground">
          Виберіть ще одну групу для об’єднання
        </span>
      )}
      <Button
        size="sm"
        variant="ghost"
        onClick={clearGroupSelection}
        className="ml-auto"
      >
        <HugeiconsIcon icon={Cancel01Icon} data-icon="inline-start" />
        Зняти вибір
      </Button>
    </div>
  );
}
