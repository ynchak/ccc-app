"use client";

import type { ReactNode } from "react";

import type { ProductsEditor } from "@/components/categories/use-products-editor";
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
import { productsLabel } from "@/lib/plural";

/** Нижняя строка редактора товаров: состояние черновика и сохранение. */
export function ProductsEditorFooter({
  editor,
  children,
}: {
  editor: ProductsEditor;
  /** Дополнительные действия перед кнопками сохранения. */
  children?: ReactNode;
}) {
  const { isDirty, isSaving, dirtyCount } = editor;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
      <span className="text-sm text-muted-foreground">
        {isDirty ? `Не збережено: ${productsLabel(dirtyCount)}` : "Змін немає"}
      </span>
      <span className="hidden text-xs text-muted-foreground sm:inline">
        · Ctrl+Enter — зберегти
      </span>
      <div className="ml-auto flex gap-2">
        {children}
        <Button
          variant="outline"
          onClick={editor.discard}
          disabled={!isDirty || isSaving}
        >
          Скасувати зміни
        </Button>
        <Button
          onClick={() => void editor.save()}
          disabled={!isDirty || isSaving}
        >
          {isSaving ? "Зберігаю…" : "Зберегти"}
        </Button>
      </div>
    </div>
  );
}

/** Вопрос при закрытии окна с несохранёнными правками. */
export function DiscardChangesDialog({
  open,
  onOpenChange,
  dirtyCount,
  onDiscard,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dirtyCount: number;
  onDiscard: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Є незбережені зміни</AlertDialogTitle>
          <AlertDialogDescription>
            Змінено {productsLabel(dirtyCount)}. Якщо закрити вікно, зміни
            буде втрачено.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Повернутися</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onDiscard}>
            Закрити без збереження
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
