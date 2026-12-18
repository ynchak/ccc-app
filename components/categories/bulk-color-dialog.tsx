"use client";

import { useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { splitProductsByColor } from "@/lib/category/color-blocks";
import { groupsLabel, productsLabel } from "@/lib/plural";
import { useCategoryStore } from "@/lib/store/category-store";
import { notify } from "@/lib/store/toast-store";
import type { Product } from "@/lib/types";

/** Цвет среди выбранных групп: товары и сколько групп их содержат. */
interface ColorRow {
  key: string;
  label: string;
  isMissing: boolean;
  products: Product[];
  groupCount: number;
}

/**
 * Массовая смена цвета в нескольких группах: список всех цветов выбранных
 * групп, каждому можно вписать новый. Названия товаров не меняются.
 */
export function BulkColorDialog({
  open,
  onOpenChange,
  clusterIds,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clusterIds: number[];
  /** После закрытия окна, если правки сохранили. */
  onSaved?: () => void;
}) {
  const clusters = useCategoryStore((state) => state.clusters);
  const products = useCategoryStore((state) => state.products);
  const recolorProducts = useCategoryStore((state) => state.recolorProducts);
  const clearClusterSelection = useCategoryStore(
    (state) => state.clearClusterSelection,
  );
  const savedRef = useRef(false);
  const [drafts, setDrafts] = useState<Map<string, string>>(new Map());
  const [isSaving, setIsSaving] = useState(false);

  const rows = useMemo<ColorRow[]>(() => {
    const clusterOf = new Map<number, number>();
    const members: Product[] = [];
    for (const clusterId of clusterIds) {
      const cluster = clusters.get(clusterId);
      if (!cluster) continue;
      for (const productId of cluster.productIds) {
        const product = products.get(productId);
        if (!product) continue;
        members.push(product);
        clusterOf.set(product.id, clusterId);
      }
    }
    members.sort((a, b) => a.order - b.order);
    return splitProductsByColor(members)
      .map((block) => ({
        key: block.key,
        label: block.label,
        isMissing: block.isMissing,
        products: block.products,
        groupCount: new Set(
          block.products.map((product) => clusterOf.get(product.id)),
        ).size,
      }))
      .sort((a, b) => b.products.length - a.products.length);
  }, [clusterIds, clusters, products]);

  /** Изменённые строки: новый цвет отличается от текущего. */
  const changes = rows.flatMap((row) => {
    const draft = drafts.get(row.key);
    if (draft === undefined) return [];
    const color = draft.trim();
    if (color === (row.isMissing ? "" : row.label)) return [];
    return [{ row, color }];
  });
  const changedProducts = changes.reduce(
    (sum, change) => sum + change.row.products.length,
    0,
  );

  const close = () => {
    setDrafts(new Map());
    onOpenChange(false);
  };

  const handleSave = async () => {
    if (changes.length === 0) return;
    setIsSaving(true);
    try {
      const count = await recolorProducts(
        changes.map(({ row, color }) => ({
          productIds: row.products.map((product) => product.id),
          color: color || null,
        })),
      );
      notify(`Колір змінено: ${productsLabel(count)}`, "success");
      savedRef.current = true;
      close();
    } catch {
      notify("Не вдалося змінити кольори", "error");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(next) : close())}
      onOpenChangeComplete={(next) => {
        // Выбор снимаем после анимации, иначе список опустеет на глазах.
        if (next || !savedRef.current) return;
        savedRef.current = false;
        clearClusterSelection();
        onSaved?.();
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Змінити кольори</DialogTitle>
          <DialogDescription>
            Усі кольори у вибраних групах ({groupsLabel(clusterIds.length)}).
            Впишіть новий колір там, де треба змінити; порожнє поле — прибрати
            колір. Назви товарів не змінюються.
          </DialogDescription>
        </DialogHeader>

        <div
          className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto"
          onKeyDown={(event) => {
            if (event.key === "Enter" && changes.length > 0 && !isSaving) {
              event.preventDefault();
              void handleSave();
            }
          }}
        >
          {rows.map((row) => {
            const draft = drafts.get(row.key);
            const current = row.isMissing ? "" : row.label;
            const changed = draft !== undefined && draft.trim() !== current;
            return (
              <div
                key={row.key || "no-color"}
                className="grid grid-cols-[1fr_auto_12rem] items-center gap-3 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-foreground/[0.04]"
              >
                <span
                  className={`truncate text-sm ${
                    row.isMissing ? "text-muted-foreground italic" : "font-medium"
                  }`}
                >
                  {row.label}
                </span>
                <span className="text-xs text-muted-foreground">
                  {productsLabel(row.products.length)} ·{" "}
                  {groupsLabel(row.groupCount)}
                </span>
                <Input
                  value={draft ?? current}
                  onChange={(event) =>
                    setDrafts((map) =>
                      new Map(map).set(row.key, event.target.value),
                    )
                  }
                  aria-label={`Новий колір для ${row.label}`}
                  placeholder="без кольору"
                  className={`h-8 text-sm ${
                    changed ? "border-primary/50 bg-primary/5" : ""
                  }`}
                />
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-2 border-t border-hairline pt-3">
          <span className="text-sm text-muted-foreground">
            {changes.length > 0
              ? `Зміниться: ${productsLabel(changedProducts)}`
              : "Змін немає"}
          </span>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={close} disabled={isSaving}>
              Скасувати
            </Button>
            <Button
              onClick={() => void handleSave()}
              disabled={changes.length === 0 || isSaving}
            >
              {isSaving ? "Зберігаю…" : "Зберегти"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
