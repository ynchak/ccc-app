"use client";

import { useCallback } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlertCircleIcon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
} from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { useToastStore } from "@/lib/store/toast-store";

/** Всплывающие уведомления. */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    // Над нижней панелью, если она есть: её высоту задаёт useBottomBarOffset.
    <div className="fixed right-4 bottom-[calc(var(--bottom-bar-height,0px)+1rem)] z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="flex animate-in items-start gap-2.5 rounded-2xl bg-popover/85 py-3 pr-2 pl-3.5 text-sm shadow-e4 ring-1 ring-hairline backdrop-blur-xl backdrop-saturate-150 duration-300 ease-spring fade-in-0 slide-in-from-bottom-3"
        >
          <HugeiconsIcon
            icon={
              toast.tone === "error"
                ? AlertCircleIcon
                : toast.tone === "success"
                  ? CheckmarkCircle02Icon
                  : InformationCircleIcon
            }
            className={`mt-0.5 size-4 shrink-0 ${
              toast.tone === "error"
                ? "text-destructive"
                : toast.tone === "success"
                  ? "text-success"
                  : "text-muted-foreground"
            }`}
          />
          <p className="min-w-0 flex-1">{toast.message}</p>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => dismiss(toast.id)}
            aria-label="Закрити сповіщення"
          >
            <HugeiconsIcon icon={Cancel01Icon} />
          </Button>
        </div>
      ))}
    </div>
  );
}

/**
 * Сообщает уведомлениям высоту закреплённой снизу панели, чтобы они
 * поднимались над ней и не закрывали её кнопки. Возвращает ref-колбэк
 * панели: пока она на экране, высота отслеживается, после — сбрасывается.
 */
export function useBottomBarOffset() {
  return useCallback((element: HTMLElement | null) => {
    if (!element) return;
    const root = document.documentElement;
    const update = () =>
      root.style.setProperty(
        "--bottom-bar-height",
        // Вместе с отступом снизу: панель может «парить» над краем окна.
        `${Math.max(0, window.innerHeight - element.getBoundingClientRect().top)}px`,
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--bottom-bar-height");
    };
  }, []);
}
