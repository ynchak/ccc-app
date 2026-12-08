"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { cn } from "cn";

/**
 * Шаги работы с файлом, начатым с категорий: «Категорії › Групування».
 * Показывается только у таких файлов; обычная группировка шагов не имеет.
 */
export function FlowSteps({
  current,
  groupingReady,
  onOpenCategories,
  onOpenGrouping,
}: {
  current: "categories" | "grouping";
  /** Группировка уже собрана — на второй шаг можно перейти. */
  groupingReady: boolean;
  onOpenCategories?: () => void;
  onOpenGrouping?: () => void;
}) {
  return (
    <nav
      aria-label="Кроки роботи з файлом"
      className="flex shrink-0 items-center gap-0.5 rounded-[10px] bg-foreground/[0.06] p-0.5"
    >
      <Step
        index={1}
        label="Категорії"
        active={current === "categories"}
        done={groupingReady}
        onClick={current === "categories" ? undefined : onOpenCategories}
      />
      <HugeiconsIcon
        icon={ArrowRight01Icon}
        className="size-3.5 text-muted-foreground/60"
        aria-hidden
      />
      <Step
        index={2}
        label="Групування"
        active={current === "grouping"}
        disabled={!groupingReady}
        title={
          groupingReady
            ? undefined
            : "Стане доступним після «До групування»"
        }
        onClick={current === "grouping" ? undefined : onOpenGrouping}
      />
    </nav>
  );
}

function Step({
  index,
  label,
  active,
  done = false,
  disabled = false,
  title,
  onClick,
}: {
  index: number;
  label: string;
  active: boolean;
  done?: boolean;
  disabled?: boolean;
  title?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={active ? "step" : undefined}
      title={title}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium whitespace-nowrap transition-[color,background-color,box-shadow] outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50",
        active
          ? "cursor-default bg-card text-foreground shadow-e2 dark:bg-accent"
          : "text-muted-foreground enabled:hover:text-foreground"
      )}
    >
      <span
        className={cn(
          "flex size-4 items-center justify-center rounded-full text-[11px] leading-none tabular-nums",
          active
            ? "bg-primary text-primary-foreground"
            : done
              ? "bg-primary/15 text-primary"
              : "bg-foreground/10"
        )}
      >
        {done && !active ? (
          <HugeiconsIcon icon={Tick02Icon} className="size-3" />
        ) : (
          index
        )}
      </span>
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
