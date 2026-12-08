"use client";

import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Menu01Icon, SidebarLeft01Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";

/**
 * Общий хедер приложения из двух уровней:
 * 1. Файл — название, сводка и действия над файлом целиком (экспорт и т.п.).
 *    Название сжимается, поэтому действия справа всегда помещаются.
 * 2. Вид — поиск, фильтры и отображение списка.
 * Третий уровень (`below`) — контекстная панель, например выбранные группы.
 */
export function AppHeader({
  title,
  meta,
  onOpenSidebar,
  onToggleSidebar,
  sidebarCollapsed,
  steps,
  actions,
  toolbar,
  below,
}: {
  title: string;
  meta?: ReactNode;
  onOpenSidebar?: () => void;
  onToggleSidebar?: () => void;
  sidebarCollapsed?: boolean;
  /** Шаги работы с файлом (только у файлов, начатых с категорий). */
  steps?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  below?: ReactNode;
}) {
  const toggleLabel = sidebarCollapsed
    ? "Показати список файлів"
    : "Приховати список файлів";

  return (
    <header className="relative z-20 border-b border-hairline bg-background/80 backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-2.5 px-4 pt-3 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {onOpenSidebar ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              onClick={onOpenSidebar}
              aria-label="Відкрити список файлів"
            >
              <HugeiconsIcon icon={Menu01Icon} />
            </Button>
          ) : null}

          {onToggleSidebar ? (
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden lg:inline-flex"
              onClick={onToggleSidebar}
              aria-label={toggleLabel}
              title={toggleLabel}
            >
              <HugeiconsIcon icon={SidebarLeft01Icon} />
            </Button>
          ) : null}

          <div className="flex min-w-0 flex-1 flex-col">
            <h1
              className="truncate text-[0.9375rem] leading-tight font-semibold tracking-tight"
              title={title}
            >
              {title}
            </h1>
            {meta ? (
              <div className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
                {meta}
              </div>
            ) : null}
          </div>

          {steps}

          {actions ? (
            <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
          ) : null}
        </div>

        {toolbar ? <div className="min-w-0 empty:hidden">{toolbar}</div> : null}
        {below ? <div className="min-w-0 empty:hidden">{below}</div> : null}
      </div>
    </header>
  );
}

/** Разделитель «·» для строки сводки в хедере. */
export function MetaDot() {
  return <span className="text-muted-foreground/50">·</span>;
}
