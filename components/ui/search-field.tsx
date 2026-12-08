"use client"

import type { ComponentProps } from "react"
import { HugeiconsIcon } from "@hugeicons/react"
import { Cancel01Icon, Search01Icon } from "@hugeicons/core-free-icons"
import { cn } from "cn"

import { Input } from "@/components/ui/input"

/** Поле поиска с иконкой и кнопкой очистки. */
export function SearchField({
  hasValue,
  onClear,
  className,
  ...props
}: ComponentProps<typeof Input> & {
  /** Показывать ли кнопку очистки (для неконтролируемого поля). */
  hasValue: boolean
  onClear: () => void
}) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <HugeiconsIcon
        icon={Search01Icon}
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        className={cn(
          "rounded-full pl-9 [&::-webkit-search-cancel-button]:hidden",
          hasValue && "pr-9"
        )}
        {...props}
      />
      {hasValue ? (
        <button
          type="button"
          onClick={onClear}
          aria-label="Очистити пошук"
          title="Очистити пошук"
          className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
        </button>
      ) : null}
    </div>
  )
}
