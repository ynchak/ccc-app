"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { SquareLock02Icon } from "@hugeicons/core-free-icons";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/**
 * Плашка зафиксированных категорий: файл уже передан в группировку.
 * Разблокировка удаляет группировку — правки в ней будут потеряны.
 */
export function LockedBanner({
  onUnlock,
  isBusy,
}: {
  onUnlock: () => void;
  isBusy: boolean;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-card px-4 py-3 shadow-e2 ring-1 ring-hairline">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <HugeiconsIcon icon={SquareLock02Icon} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Категорії зафіксовано</p>
          <p className="text-xs text-muted-foreground">
            Файл уже передано в групування з цими категоріями, кольорами й
            назвами. Тут доступні перегляд і експорт змін.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => setConfirmOpen(true)}
          disabled={isBusy}
        >
          Розблокувати…
        </Button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="data-[size=default]:sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Розблокувати категорії?</AlertDialogTitle>
            <AlertDialogDescription>
              Групування цього файлу буде видалено разом з усіма змінами в
              ньому. Після правок категорій групування збереться заново.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Скасувати</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmOpen(false);
                onUnlock();
              }}
            >
              Видалити групування й розблокувати
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
