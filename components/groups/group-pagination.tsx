"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowLeftDoubleIcon,
  ArrowRight01Icon,
  ArrowRightDoubleIcon,
} from "@hugeicons/core-free-icons";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PAGE_SIZE_OPTIONS, type PageSize } from "@/lib/pagination";

/**
 * До стольких страниц список в меню удобен (он прокручивается); дальше
 * остаются стрелки и «в начало / в конец».
 */
const MAX_LISTED_PAGES = 200;

const STEP_BUTTON =
  "flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-35";

function StepButton({
  icon,
  label,
  disabled,
  onClick,
}: {
  icon: typeof ArrowLeft01Icon;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={STEP_BUTTON}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
    >
      <HugeiconsIcon icon={icon} className="size-4" />
    </button>
  );
}

/**
 * Страницы списка: счётчик слева, справа компактный блок «‹ 1 з 2 ›».
 * Клик по номеру открывает меню с переходом на страницу и размером страницы.
 */
export function GroupPagination({
  page,
  totalPages,
  start,
  end,
  totalItems,
  pageSize,
  showPageSize = true,
  itemsLabel = "Групи",
  hideWhenSinglePage = false,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  start: number;
  end: number;
  totalItems: number;
  pageSize: PageSize;
  showPageSize?: boolean;
  itemsLabel?: string;
  /** Для нижней полосы: при одной странице она ничего не даёт. */
  hideWhenSinglePage?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: PageSize) => void;
}) {
  if (totalItems === 0) return null;
  if (hideWhenSinglePage && totalPages <= 1) return null;

  // «В начало» и «в конец» нужны, только когда стрелками долго листать.
  const showEdges = totalPages > 3;
  const listPages = totalPages > 1 && totalPages <= MAX_LISTED_PAGES;
  const hasMenu = listPages || showPageSize;

  const pageLabel = (
    <>
      <span className="font-medium text-foreground tabular-nums">{page}</span>
      <span className="text-muted-foreground"> з {totalPages}</span>
    </>
  );

  return (
    <div className="flex items-center gap-4 py-2 text-sm">
      <span className="text-muted-foreground tabular-nums">
        {itemsLabel} {start}–{end} з {totalItems}
      </span>

      <div className="ml-auto inline-flex items-center gap-0.5 rounded-[10px] bg-foreground/[0.05] p-0.5">
        {showEdges ? (
          <StepButton
            icon={ArrowLeftDoubleIcon}
            label="Перша сторінка"
            disabled={page <= 1}
            onClick={() => onPageChange(1)}
          />
        ) : null}
        <StepButton
          icon={ArrowLeft01Icon}
          label="Попередня сторінка"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        />

        {hasMenu ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex h-7 items-center gap-1 rounded-lg px-2 transition-colors outline-none hover:bg-foreground/[0.06] focus-visible:ring-3 focus-visible:ring-ring/40 data-popup-open:bg-foreground/[0.06]"
              aria-label={`Сторінка ${page} з ${totalPages}`}
              title="Сторінки"
            >
              {pageLabel}
              <HugeiconsIcon
                icon={ArrowDown01Icon}
                className="size-3.5 text-muted-foreground"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="min-w-44"
            >
              {showPageSize ? (
                <DropdownMenuGroup>
                  <DropdownMenuLabel>На сторінці</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={String(pageSize)}
                    onValueChange={(value) =>
                      onPageSizeChange(Number(value) as PageSize)
                    }
                  >
                    {PAGE_SIZE_OPTIONS.map((option) => (
                      <DropdownMenuRadioItem
                        key={option}
                        value={String(option)}
                        closeOnClick
                      >
                        <span className="tabular-nums">{option}</span>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              ) : null}
              {listPages && showPageSize ? <DropdownMenuSeparator /> : null}

              {listPages ? (
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Сторінка</DropdownMenuLabel>
                  {/* Прокручивается только список страниц. */}
                  <DropdownMenuRadioGroup
                    className="max-h-64 overflow-y-auto"
                    value={String(page)}
                    onValueChange={(value) => onPageChange(Number(value))}
                  >
                    {Array.from({ length: totalPages }, (_, index) => {
                      const number = index + 1;
                      const from = index * pageSize + 1;
                      const to = Math.min(totalItems, number * pageSize);
                      return (
                        <DropdownMenuRadioItem
                          key={number}
                          value={String(number)}
                          closeOnClick
                          // Текущая страница сразу видна в длинном списке.
                          ref={
                            number === page
                              ? (element: HTMLElement | null) =>
                                  element?.scrollIntoView({ block: "nearest" })
                              : undefined
                          }
                        >
                          <span className="tabular-nums">{number}</span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {from}–{to}
                          </span>
                        </DropdownMenuRadioItem>
                      );
                    })}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              ) : null}

            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="flex h-7 items-center px-2">{pageLabel}</span>
        )}

        <StepButton
          icon={ArrowRight01Icon}
          label="Наступна сторінка"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        />
        {showEdges ? (
          <StepButton
            icon={ArrowRightDoubleIcon}
            label="Остання сторінка"
            disabled={page >= totalPages}
            onClick={() => onPageChange(totalPages)}
          />
        ) : null}
      </div>
    </div>
  );
}
