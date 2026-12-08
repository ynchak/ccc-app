"use client";

import { useMemo, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible";
import { groupsLabel, productsLabel } from "@/lib/plural";
import {
  compileBatchRules,
  useCategoryStore,
  type BatchReplaceField,
  type BatchReplaceRule,
} from "@/lib/store/category-store";
import { notify } from "@/lib/store/toast-store";
import type { Product } from "@/lib/types";

interface BulkRenameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clusterIds: number[];
  products: Map<number, Product>;
}

const FIELDS: { field: BatchReplaceField; label: string; findHint: string; replaceHint: string }[] = [
  { field: "goodsTitle", label: "Назва RU", findHint: "Голубые", replaceHint: "Синие" },
  { field: "goodsTitleUk", label: "Назва UA", findHint: "Блакитні", replaceHint: "Сині" },
  { field: "color", label: "Колір", findHint: "Голубой", replaceHint: "Синий" },
];

type Pair = { find: string; replace: string };

const EMPTY_PAIRS: Record<BatchReplaceField, Pair> = {
  goodsTitle: { find: "", replace: "" },
  goodsTitleUk: { find: "", replace: "" },
  color: { find: "", replace: "" },
};

function fieldValue(product: Product, field: BatchReplaceField): string {
  if (field === "goodsTitle") return product.goodsTitle;
  if (field === "goodsTitleUk") return product.goodsTitleUk ?? "";
  return product.color ?? "";
}

/**
 * Массовая замена в выбранных группах: у названия RU, названия UA и цвета
 * своя пара «знайти → замінити», всё сохраняется одной дією. Каждое
 * правило меняет только товары, где нашёлся его текст.
 */
export function BulkRenameDialog({
  open,
  onOpenChange,
  clusterIds,
  products,
}: BulkRenameDialogProps) {
  const replaceInClustersBatch = useCategoryStore(
    (state) => state.replaceInClustersBatch,
  );
  const clusters = useCategoryStore((state) => state.clusters);

  const [pairs, setPairs] = useState(EMPTY_PAIRS);
  const [useRegex, setUseRegex] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const rules = useMemo<BatchReplaceRule[]>(
    () =>
      FIELDS.map(({ field }) => ({ field, ...pairs[field] })).filter(
        (rule) => rule.find,
      ),
    [pairs],
  );

  const members = useMemo(() => {
    const list: Product[] = [];
    for (const clusterId of clusterIds) {
      const cluster = clusters.get(clusterId);
      if (!cluster) continue;
      for (const productId of cluster.productIds) {
        const product = products.get(productId);
        if (product) list.push(product);
      }
    }
    return list;
  }, [clusterIds, clusters, products]);

  /** По каждому полю: сколько товаров изменится и ошибка regex. */
  const stats = useMemo(() => {
    const result = {} as Record<
      BatchReplaceField,
      { count: number; error: string | null }
    >;
    for (const { field } of FIELDS) {
      const pair = pairs[field];
      if (!pair.find) {
        result[field] = { count: 0, error: null };
        continue;
      }
      const compiled = compileBatchRules([{ field, ...pair }], useRegex);
      if (!compiled) {
        result[field] = { count: 0, error: "Некоректний регулярний вираз" };
        continue;
      }
      const apply = compiled[0].apply;
      const count = members.filter((product) => {
        const value = fieldValue(product, field);
        return apply(value).trim() !== value.trim();
      }).length;
      result[field] = { count, error: null };
    }
    return result;
  }, [pairs, useRegex, members]);

  const hasError = FIELDS.some(({ field }) => stats[field].error);
  const affected = useMemo(() => {
    const compiled = compileBatchRules(rules, useRegex);
    if (!compiled) return 0;
    return members.filter((product) =>
      compiled.some((rule) => {
        const value = fieldValue(product, rule.field);
        return rule.apply(value).trim() !== value.trim();
      }),
    ).length;
  }, [rules, useRegex, members]);

  const reset = () => {
    setPairs(EMPTY_PAIRS);
    setUseRegex(false);
  };

  const close = () => {
    reset();
    onOpenChange(false);
  };

  const setPair = (field: BatchReplaceField, patch: Partial<Pair>) =>
    setPairs((current) => ({
      ...current,
      [field]: { ...current[field], ...patch },
    }));

  const canSave = !isSaving && !hasError && affected > 0;

  const handleSave = async () => {
    if (!canSave) return;
    setIsSaving(true);
    try {
      const count = await replaceInClustersBatch(clusterIds, rules, {
        useRegex,
      });
      close();
      if (count > 0) notify(`Оновлено: ${productsLabel(count)}`, "success");
      else notify("Не знайдено жодного товару для змін", "error");
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Помилка під час заміни",
        "error",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(next) : close())}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Назви й колір</DialogTitle>
          <DialogDescription>
            Заміна у вибраних групах ({groupsLabel(clusterIds.length)}).
            Заповніть лише потрібні рядки — усе збережеться однією дією.
            Кожен рядок змінює тільки товари, де знайдено його текст.
          </DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave();
          }}
        >
          <div className="grid grid-cols-[5.5rem_1fr_auto_1fr] items-center gap-x-2 gap-y-1">
            <span />
            <Label className="text-xs text-muted-foreground">Знайти</Label>
            <span />
            <Label className="text-xs text-muted-foreground">Замінити на</Label>
            {FIELDS.map(({ field, label, findHint, replaceHint }) => {
              const pair = pairs[field];
              const { count, error } = stats[field];
              return (
                <div key={field} className="contents">
                  <span className="text-sm font-medium">{label}</span>
                  <Input
                    value={pair.find}
                    onChange={(event) =>
                      setPair(field, { find: event.target.value })
                    }
                    placeholder={findHint}
                    aria-label={`${label}: знайти`}
                    aria-invalid={Boolean(error)}
                    className="h-8"
                  />
                  <HugeiconsIcon
                    icon={ArrowRight01Icon}
                    className="size-4 text-muted-foreground"
                  />
                  <Input
                    value={pair.replace}
                    onChange={(event) =>
                      setPair(field, { replace: event.target.value })
                    }
                    placeholder={replaceHint}
                    aria-label={`${label}: замінити на`}
                    className="h-8"
                  />
                  <span />
                  <span
                    className={`col-span-3 -mt-0.5 mb-1 min-h-4 text-xs ${
                      error ? "text-destructive" : "text-muted-foreground"
                    }`}
                  >
                    {error
                      ? error
                      : pair.find
                        ? count > 0
                          ? `Зміниться: ${productsLabel(count)}`
                          : "Не знайдено у вибраних групах"
                        : ""}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <input
              id="bulk-use-regex"
              type="checkbox"
              checked={useRegex}
              onChange={(event) => setUseRegex(event.target.checked)}
              disabled={isSaving}
            />
            <Label htmlFor="bulk-use-regex" className="cursor-pointer text-sm">
              Регулярний вираз
            </Label>
          </div>

          <Collapsible>
            <CollapsibleTrigger className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <HugeiconsIcon icon={ArrowDown01Icon} className="size-3.5" />
              Як це працює
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-2 rounded-xl bg-well p-3 text-xs">
              <p>
                Наприклад, у «Жіночих джинсах» знайдіть пошуком «голуб»,
                виберіть групи й заповніть: Назва RU «Голубые» → «Синие»,
                Назва UA «Блакитні» → «Сині», Колір «Голубой» → «Синий».
                Чорні джинси в тих самих групах не зміняться — у них цих слів
                немає.
              </p>
              <p>
                Пошук враховує регістр. Порожнє «Замінити на» видаляє
                знайдений текст. З регулярним виразом, наприклад,{" "}
                <span className="font-mono">^Нижня Білизна Жіноча \S+</span>{" "}
                замінює фразу разом із наступним словом.
              </p>
            </CollapsibleContent>
          </Collapsible>

          <div className="flex items-center gap-2 border-t border-hairline pt-3">
            <span className="text-sm text-muted-foreground">
              {affected > 0
                ? `Разом зміниться: ${productsLabel(affected)}`
                : "Змін немає"}
            </span>
            <div className="ml-auto flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={close}
                disabled={isSaving}
              >
                Скасувати
              </Button>
              <Button type="submit" disabled={!canSave}>
                {isSaving ? "Зберігаю…" : "Замінити"}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
