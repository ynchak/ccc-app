"use client";

import { useState } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { PaintBoardIcon } from "@hugeicons/core-free-icons";

import { MenuCheck, ToolbarMenuButton } from "@/components/groups/group-toolbar";
import { SearchField } from "@/components/ui/search-field";
import { MISSING_COLOR_LABEL } from "@/lib/category/color-blocks";
import type { ColorOption } from "@/lib/category/color-filter";
import { cn } from "@/lib/utils";

/**
 * Фильтр по цвету: выбирается один цвет, как в обычном селекте. Поиск —
 * потому что цветов в файле бывают сотни.
 */
export function ColorFilterMenu({
  options,
  value,
  onChange,
}: {
  options: ColorOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  // Выбранный цвет виден, даже если под текущий фильтр его нет.
  const known = new Set(options.map((option) => option.key));
  const all = [
    ...value
      .filter((key) => !known.has(key))
      .map((key) => ({ key, label: key || MISSING_COLOR_LABEL, count: 0 })),
    ...options,
  ];
  const needle = query.trim().toLocaleLowerCase("uk");
  const filtered = needle
    ? all.filter((option) =>
        option.label.toLocaleLowerCase("uk").includes(needle),
      )
    : all;

  const pick = (next: string[]) => {
    onChange(next);
    setOpen(false);
    setQuery("");
  };

  const label =
    value.length === 0
      ? "Усі кольори"
      : value.length === 1
        ? (all.find((option) => option.key === value[0])?.label ?? value[0])
        : `Кольори: ${value.length}`;

  const itemClass =
    "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent";

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverPrimitive.Trigger
        render={
          <ToolbarMenuButton
            icon={PaintBoardIcon}
            label={label}
            active={value.length > 0}
            aria-label={`Колір: ${label}`}
          />
        }
      />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner
          align="end"
          sideOffset={4}
          className="isolate z-50 outline-none"
        >
          <PopoverPrimitive.Popup className="flex w-72 flex-col gap-2 rounded-xl bg-popover p-2 text-popover-foreground shadow-e4 ring-1 ring-hairline outline-none">
            <SearchField
              value={query}
              hasValue={Boolean(query)}
              onClear={() => setQuery("")}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Знайти колір"
              aria-label="Знайти колір"
            />
            <div className="flex max-h-72 flex-col overflow-y-auto">
              {needle ? null : (
                <button
                  type="button"
                  className={itemClass}
                  onClick={() => pick([])}
                >
                  <MenuCheck checked={value.length === 0} />
                  <span className="min-w-0 flex-1 truncate">Усі кольори</span>
                </button>
              )}
              {filtered.length === 0 ? (
                <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                  Кольорів не знайдено
                </p>
              ) : (
                filtered.map((option) => (
                  <button
                    type="button"
                    key={option.key || "no-color"}
                    className={itemClass}
                    onClick={() => pick([option.key])}
                  >
                    <MenuCheck
                      checked={value.length === 1 && value[0] === option.key}
                    />
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        !option.key && "text-muted-foreground italic",
                      )}
                      title={option.label}
                    >
                      {option.label}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {option.count}
                    </span>
                  </button>
                ))
              )}
            </div>
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
