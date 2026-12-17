"use client";

import { useMemo, useState } from "react";

import {
  EMPTY_REPLACE,
  replaceFields,
  replaceRule,
  type ReplacePreview,
  type ReplaceState,
} from "@/components/categories/cluster-products-editor";
import { splitProductsByColor } from "@/lib/category/color-blocks";
import {
  countReplaceRule,
  draftEdits,
  draftValues,
  isDraftChanged,
  withDraftValues,
  withRepeatedEdit,
  withReplaceRule,
  type ProductDraft,
  type TitleField,
} from "@/lib/category/product-drafts";
import { productsLabel } from "@/lib/plural";
import { toggleInSet } from "@/lib/set";
import type { ProductEdit } from "@/lib/store/category-store";
import { notify } from "@/lib/store/toast-store";
import type { Product } from "@/lib/types";

/**
 * Черновик правок таблицы товаров: общий для окна одной группы и окна
 * нескольких выбранных групп, чтобы правка в них работала одинаково.
 */
export function useProductsEditor(
  members: Product[],
  save: (edits: ProductEdit[]) => Promise<number>,
) {
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [drafts, setDrafts] = useState<Map<number, ProductDraft>>(new Map());
  const [replace, setReplace] = useState<ReplaceState>(EMPTY_REPLACE);
  const [isSaving, setIsSaving] = useState(false);
  /** Товар, который последним правили руками. */
  const [lastEditedId, setLastEditedId] = useState<number | null>(null);

  // Блоки — по сохранённым цветам, чтобы строки не прыгали во время ввода.
  const blocks = useMemo(() => splitProductsByColor(members), [members]);

  // Черновик с одними пробелами по краям — не изменение: они обрежутся.
  const dirtyCount = useMemo(
    () =>
      members.filter((product) => {
        const draft = drafts.get(product.id);
        return draft !== undefined && isDraftChanged(product, draft);
      }).length,
    [members, drafts],
  );

  // Замена — к выбранным товарам, если они есть, иначе ко всем.
  const scope = useMemo(
    () =>
      selectedIds.size > 0
        ? members.filter((product) => selectedIds.has(product.id))
        : members,
    [members, selectedIds],
  );
  const affectedCount = useMemo(
    () =>
      replace.find.trim()
        ? countReplaceRule(
            drafts,
            scope,
            replaceRule(replace),
            replaceFields(replace),
          )
        : 0,
    [drafts, scope, replace],
  );
  const preview = useMemo<ReplacePreview | null>(
    () =>
      affectedCount > 0
        ? {
            rule: replaceRule(replace),
            fields: replaceFields(replace),
            productIds: new Set(scope.map((product) => product.id)),
          }
        : null,
    [affectedCount, replace, scope],
  );

  const discard = () => setDrafts(new Map());

  const reset = () => {
    discard();
    setSelectedIds(new Set());
    setReplace(EMPTY_REPLACE);
    setLastEditedId(null);
  };

  const handleSave = async () => {
    if (isSaving) return;
    const edits = draftEdits(members, drafts);
    if (edits.length === 0) {
      discard();
      return;
    }
    setIsSaving(true);
    try {
      const count = await save(edits);
      discard();
      notify(`Збережено: ${productsLabel(count)}`, "success");
    } catch {
      notify("Не вдалося зберегти зміни", "error");
    } finally {
      setIsSaving(false);
    }
  };

  return {
    blocks,
    selectedIds,
    dirtyCount,
    isDirty: dirtyCount > 0,
    isSaving,
    lastEditedId,
    discard,
    reset,
    save: handleSave,
    replaceBarProps: {
      value: replace,
      onChange: setReplace,
      affectedCount,
      scopeLabel:
        selectedIds.size > 0 ? `у вибраних (${selectedIds.size})` : "в усіх",
      onApply: () => {
        setDrafts((current) =>
          withReplaceRule(
            current,
            scope,
            replaceRule(replace),
            replaceFields(replace),
          ),
        );
        setReplace((current) => ({ ...current, find: "", replace: "" }));
      },
      // Название первого товара (из выбранных, если они есть) как есть:
      // шаблон со `*` пользователь правит сам.
      onFill: (field: TitleField) => {
        const first = scope[0];
        if (!first) return;
        const template = draftValues(first, drafts)[field];
        setReplace((current) => ({
          ...current,
          find: template,
          replace: template,
          titleRu: field === "goodsTitle",
          titleUk: field === "goodsTitleUk",
        }));
      },
    },
    tableProps: {
      blocks,
      drafts,
      preview,
      selectedIds,
      onToggle: (id: number) =>
        setSelectedIds((current) => toggleInSet(current, id)),
      onToggleMany: (productIds: number[]) =>
        setSelectedIds((current) => {
          const allSelected = productIds.every((id) => current.has(id));
          const next = new Set(current);
          for (const id of productIds) {
            if (allSelected) next.delete(id);
            else next.add(id);
          }
          return next;
        }),
      onChange: (
        updates: { product: Product; values: Partial<ProductDraft> }[],
      ) => {
        if (updates.length === 1) setLastEditedId(updates[0].product.id);
        setDrafts((current) => withDraftValues(current, updates));
      },
      onRepeat: (product: Product, field: TitleField) =>
        setDrafts((current) =>
          withRepeatedEdit(current, product, field, members),
        ),
      onRevert: (product: Product) =>
        setDrafts((current) => {
          const next = new Map(current);
          next.delete(product.id);
          return next;
        }),
    },
  };
}

export type ProductsEditor = ReturnType<typeof useProductsEditor>;
