"use client";

import { create } from "zustand";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  ArrowRight01Icon,
  GroupLayersIcon,
  TagsIcon,
} from "@hugeicons/core-free-icons";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type ImportMode = "grouping" | "categories";

/**
 * Первый шаг загрузки: что делаем с файлом. Режим выбирается явно —
 * категории нужны только тем файлам, где они точно требуют правок.
 */
export function ImportChooser({
  open,
  onOpenChange,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose: (mode: ImportMode) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Завантажити CSV</DialogTitle>
          <DialogDescription>Що потрібно зробити з товарами?</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          <Choice
            icon={GroupLayersIcon}
            title="Групування"
            description="Категорії вже правильні. Товари одразу згрупуються за фото."
            onClick={() => onChoose("grouping")}
          />
          <Choice
            icon={TagsIcon}
            title="Спочатку категорії"
            description="Виправити категорії, назви й кольори, а потім перейти до групування."
            onClick={() => onChoose("categories")}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Choice({
  icon,
  title,
  description,
  onClick,
}: {
  icon: IconSvgElement;
  title: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group/choice flex items-center gap-3 rounded-xl bg-card p-3.5 text-left shadow-e1 ring-1 ring-hairline transition-[box-shadow,background-color] outline-none hover:bg-muted/60 hover:shadow-e2 focus-visible:ring-3 focus-visible:ring-ring/40"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <HugeiconsIcon icon={icon} className="size-5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold">{title}</span>
        <span className="text-xs text-muted-foreground">{description}</span>
      </span>
      <HugeiconsIcon
        icon={ArrowRight01Icon}
        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover/choice:translate-x-0.5"
      />
    </button>
  );
}

/**
 * Загрузка, выбранная на странице другого режима: страница назначения
 * показывает окно импорта сразу после перехода. Next сохраняет состояние
 * уже открытых страниц, поэтому флаг реактивный, а не начальное значение.
 */
export const usePendingImport = create<{
  mode: ImportMode | null;
  request: (mode: ImportMode) => void;
  clear: () => void;
}>((set) => ({
  mode: null,
  request: (mode) => set({ mode }),
  clear: () => set({ mode: null }),
}));
