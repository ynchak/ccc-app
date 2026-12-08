"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  Cancel01Icon,
  MoveHorizontalIcon,
  UnfoldMoreIcon,
} from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { productsLabel } from "@/lib/plural";
import {
  useAppStore,
  useSelectedProducts,
} from "@/lib/store/app-store";

/**
 * Плавающая панель действий с выбранными товарами.
 *
 * Находится вне основного потока, чтобы появление панели не перестраивало
 * список карточек и не вызывало скачок layout.
 */
export function ProductSelectionBar({
  onMoveSelected,
  onCreateGroup,
  onDetach,
}: {
  onMoveSelected: () => void;
  onCreateGroup: () => void;
  onDetach: () => void;
}) {
  const selectedCount = useAppStore((s) => s.selectedProductIds.size);
  const clearProductSelection = useAppStore((s) => s.clearProductSelection);
  const selectedProducts = useSelectedProducts();

  if (selectedCount === 0) return null;

  const mixedCategories =
    new Set(selectedProducts.map((product) => product.categoryId)).size > 1;

  return (
    <div className="fixed bottom-4 left-1/2 z-40 flex w-[min(56rem,calc(100vw-2rem))] -translate-x-1/2 animate-in flex-wrap items-center gap-2 rounded-2xl bg-popover/85 py-2 pr-2 pl-4 text-sm shadow-e4 ring-1 ring-hairline backdrop-blur-xl backdrop-saturate-150 duration-300 ease-spring fade-in-0 slide-in-from-bottom-4">
      <span className="font-medium">Вибрано: {productsLabel(selectedCount)}</span>

      <Button
        size="sm"
        onClick={onMoveSelected}
        disabled={mixedCategories}
        title={
          mixedCategories
            ? "Вибрано товари з різних категорій — переміщення в одну групу неможливе"
            : undefined
        }
      >
        <HugeiconsIcon icon={MoveHorizontalIcon} data-icon="inline-start" />
        Перемістити до групи…
      </Button>

      <Button size="sm" variant="secondary" onClick={onCreateGroup}>
        <HugeiconsIcon icon={Add01Icon} data-icon="inline-start" />
        Нова група з вибраних
      </Button>

      <Button size="sm" variant="ghost" onClick={onDetach}>
        <HugeiconsIcon icon={UnfoldMoreIcon} data-icon="inline-start" />
        Окремі групи
      </Button>

      <Button
        size="sm"
        variant="ghost"
        onClick={clearProductSelection}
        className="ml-auto"
      >
        <HugeiconsIcon icon={Cancel01Icon} data-icon="inline-start" />
        Зняти вибір
      </Button>
    </div>
  );
}
