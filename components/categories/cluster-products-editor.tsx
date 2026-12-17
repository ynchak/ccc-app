"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ImageNotFound01Icon,
  Undo02Icon,
} from "@hugeicons/core-free-icons";

import { ProductImageLightbox } from "@/components/groups/product-image-lightbox";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { ColorBlock } from "@/lib/category/color-blocks";
import {
  countRepeatedEdit,
  draftValues,
  isDraftChanged,
  isFieldChanged,
  savedValues,
  type DraftField,
  type ProductDraft,
  type ProductDrafts,
  type TitleField,
} from "@/lib/category/product-drafts";
import {
  applyReplaceRule,
  type ReplaceRule,
} from "@/lib/category/text-replace";
import { productsLabel } from "@/lib/plural";
import { cardImageUrl } from "@/lib/product-images";
import type { Product } from "@/lib/types";

/** Состояние панели «знайти → замінити». */
export interface ReplaceState {
  find: string;
  replace: string;
  titleRu: boolean;
  titleUk: boolean;
  wholeWord: boolean;
}

export const EMPTY_REPLACE: ReplaceState = {
  find: "",
  replace: "",
  titleRu: true,
  titleUk: true,
  wholeWord: true,
};

export function replaceRule(state: ReplaceState): ReplaceRule {
  return {
    find: state.find,
    replace: state.replace,
    wholeWord: state.wholeWord,
  };
}

export function replaceFields(state: ReplaceState): TitleField[] {
  const fields: TitleField[] = [];
  if (state.titleRu) fields.push("goodsTitle");
  if (state.titleUk) fields.push("goodsTitleUk");
  return fields;
}

/** Предпросмотр правила в таблице до того, как его применили. */
export interface ReplacePreview {
  rule: ReplaceRule;
  fields: TitleField[];
  /** Товары, к которым применится правило. */
  productIds: Set<number>;
}

/** Панель «знайти → замінити» с подсчётом затронутых товаров. */
export function ReplaceBar({
  value,
  onChange,
  affectedCount,
  scopeLabel,
  onApply,
  onFill,
}: {
  value: ReplaceState;
  onChange: (value: ReplaceState) => void;
  affectedCount: number;
  scopeLabel: string;
  onApply: () => void;
  /** Заполняет оба поля названием первого товара. */
  onFill: (field: TitleField) => void;
}) {
  const replaceRef = useRef<HTMLInputElement>(null);
  const fill = (field: TitleField) => {
    onFill(field);
    // Дальше обычно правят именно замену — сразу ставим туда курсор.
    requestAnimationFrame(() => replaceRef.current?.focus());
  };
  const update = (partial: Partial<ReplaceState>) =>
    onChange({ ...value, ...partial });
  const canApply =
    affectedCount > 0 && (value.titleRu || value.titleUk);
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "Enter" || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (canApply) onApply();
  };

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-well p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={value.find}
          onChange={(event) => update({ find: event.target.value })}
          onKeyDown={onKeyDown}
          placeholder="Знайти, напр. джинси"
          aria-label="Знайти"
          className="h-8 min-w-40 flex-1 text-sm"
        />
        <span className="text-muted-foreground">→</span>
        <Input
          ref={replaceRef}
          value={value.replace}
          onChange={(event) => update({ replace: event.target.value })}
          onKeyDown={onKeyDown}
          placeholder="Замінити на, напр. штани"
          aria-label="Замінити на"
          className="h-8 min-w-40 flex-1 text-sm"
        />
        <Button size="sm" onClick={onApply} disabled={!canApply}>
          Замінити {scopeLabel}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          Підставити назву:
          {(
            [
              ["goodsTitle", "RU"],
              ["goodsTitleUk", "UA"],
            ] as const
          ).map(([field, label]) => (
            <Button
              key={field}
              variant="outline"
              size="xs"
              onClick={() => fill(field)}
              title="Назва першого товару (з вибраних, якщо є) в обидва поля"
            >
              {label}
            </Button>
          ))}
        </span>
        <label className="flex items-center gap-1.5">
          <Checkbox
            checked={value.titleRu}
            onCheckedChange={(checked) => update({ titleRu: checked })}
          />
          Назва RU
        </label>
        <label className="flex items-center gap-1.5">
          <Checkbox
            checked={value.titleUk}
            onCheckedChange={(checked) => update({ titleUk: checked })}
          />
          Назва UA
        </label>
        <label
          className="flex items-center gap-1.5"
          title="«джинси» не зачепить «джинсовий»"
        >
          <Checkbox
            checked={value.wholeWord}
            onCheckedChange={(checked) => update({ wholeWord: checked })}
          />
          Ціле слово
        </label>
        <span className="ml-auto">
          {value.find.trim()
            ? affectedCount > 0
              ? `Зміниться: ${productsLabel(affectedCount)} — підсвічено в таблиці`
              : "Збігів немає"
            : "* — будь-який текст: «Бордова - * - Бордовий → - * - Коричнева». Регістр підлаштовується: «джинси → штани» змінить і «Джинси»"}
        </span>
      </div>
    </div>
  );
}

/** Мини-фото товара; клик открывает полноэкранный просмотр. */
function Thumbnail({ product }: { product: Product }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const url = product.imageUrls[0];

  return (
    <>
      <button
        type="button"
        className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white ring-1 ring-hairline disabled:cursor-default dark:bg-muted"
        onClick={() => setOpen(true)}
        disabled={!url || failed}
        aria-label="Збільшити фото"
        title="Натисніть, щоб збільшити"
      >
        {url && !failed ? (
          <Image
            src={cardImageUrl(url)}
            alt={product.goodsTitle}
            fill
            sizes="56px"
            className="object-contain"
            unoptimized
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : (
          <HugeiconsIcon
            icon={ImageNotFound01Icon}
            className="size-4 text-muted-foreground"
          />
        )}
      </button>
      {open ? (
        <ProductImageLightbox
          images={product.imageUrls}
          title={product.goodsTitle}
          initialIndex={0}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** Редактируемая ячейка: текущее значение и, если изменено, прежнее. */
function EditableCell({
  product,
  draft,
  field,
  previewValue,
  label,
  repeatCount = 0,
  onChange,
  onRepeat,
}: {
  product: Product;
  draft: ProductDraft;
  field: DraftField;
  /** Значение после правила из предпросмотра, если оно что-то меняет. */
  previewValue: string | null;
  label: string;
  /** Скольким другим товарам подходит эта ручная правка. */
  repeatCount?: number;
  onChange: (value: string) => void;
  onRepeat?: () => void;
}) {
  const saved = savedValues(product)[field];
  const changed = isFieldChanged(product, draft, field);
  const inPreview = previewValue !== null;
  const tone = inPreview
    ? "border-warning/60 bg-warning/10"
    : changed
      ? "border-primary/50 bg-primary/5"
      : "border-transparent hover:border-field-edge";

  return (
    <div className="flex flex-col gap-0.5">
      <textarea
        value={inPreview ? previewValue : draft[field]}
        readOnly={inPreview}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          // Названия однострочные: Enter не добавляет перенос строки.
          if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
          }
        }}
        rows={1}
        aria-label={label}
        className={`field-sizing-content min-h-8 w-full resize-none rounded-lg border px-2 py-1 text-sm leading-snug transition-[border-color,background-color,box-shadow] outline-none focus:border-primary focus:bg-card focus:inset-shadow-field focus:ring-3 focus:ring-ring/30 ${tone}`}
      />
      {(changed || inPreview) && saved ? (
        <span
          className="px-2 text-xs leading-tight text-muted-foreground line-through"
          title="Збережене значення"
        >
          {saved}
        </span>
      ) : null}
      {changed && !inPreview && repeatCount > 0 && onRepeat ? (
        <button
          type="button"
          onClick={onRepeat}
          className="self-start rounded px-2 text-xs font-medium text-primary hover:underline"
          title="Повторити цю правку в інших товарах: відмінні частини (розмір тощо) не зачіпаються"
        >
          Так само ще в {productsLabel(repeatCount)}
        </button>
      ) : null}
    </div>
  );
}

/** Таблица товаров группы, разбитая на цветовые блоки. */
export function ProductsTable({
  blocks,
  drafts,
  preview,
  selectedIds,
  onToggle,
  onToggleMany,
  onChange,
  onRevert,
  onRepeat,
  visibleIds,
  repeatSourceId,
}: {
  blocks: ColorBlock[];
  drafts: ProductDrafts;
  preview: ReplacePreview | null;
  selectedIds: Set<number>;
  onToggle: (productId: number) => void;
  onToggleMany: (productIds: number[]) => void;
  onChange: (
    updates: { product: Product; values: Partial<ProductDraft> }[],
  ) => void;
  onRevert: (product: Product) => void;
  onRepeat: (product: Product, field: TitleField) => void;
  /** Строки текущей страницы; без него показываются все товары. */
  visibleIds?: ReadonlySet<number>;
  /**
   * Предлагать «Так само ще в…» только у этого товара. Без него — у всех
   * изменённых: на сотнях товаров такой подсчёт слишком дорогой.
   */
  repeatSourceId?: number | null;
}) {
  const allProducts = blocks.flatMap((block) => block.products);
  const allIds = allProducts.map((product) => product.id);
  const allSelected =
    allIds.length > 0 && allIds.every((id) => selectedIds.has(id));
  const someSelected = allIds.some((id) => selectedIds.has(id));

  const previewFor = (product: Product, draft: ProductDraft, field: DraftField) => {
    if (!preview || !preview.productIds.has(product.id)) return null;
    if (!(preview.fields as DraftField[]).includes(field)) return null;
    const next = applyReplaceRule(draft[field], preview.rule);
    return next === draft[field] ? null : next;
  };

  return (
    <div className="overflow-x-auto rounded-xl bg-card shadow-e1 ring-1 ring-hairline">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-well text-left text-xs text-muted-foreground">
          <tr>
            <th className="w-8 px-2 py-2">
              <Checkbox
                checked={allSelected}
                indeterminate={someSelected && !allSelected}
                onCheckedChange={() => onToggleMany(allIds)}
                aria-label="Вибрати всі товари"
              />
            </th>
            <th className="w-16 px-1 py-2">Фото</th>
            <th className="min-w-56 px-1 py-2 font-medium">Назва RU</th>
            <th className="min-w-56 px-1 py-2 font-medium">Назва UA</th>
            <th className="w-36 px-1 py-2 font-medium">Колір</th>
            <th className="w-20 px-1 py-2 font-medium">Розмір</th>
            <th className="w-8 px-1 py-2" />
          </tr>
        </thead>
        {blocks.map((block) => {
          const rows = visibleIds
            ? block.products.filter((product) => visibleIds.has(product.id))
            : block.products;
          if (rows.length === 0) return null;
          const blockIds = block.products.map((product) => product.id);
          const blockSelected = blockIds.every((id) => selectedIds.has(id));
          const blockColors = new Set(
            block.products.map((product) =>
              draftValues(product, drafts).color,
            ),
          );
          const blockColor =
            blockColors.size === 1 ? [...blockColors][0] : "";

          return (
            <tbody key={block.key || "no-color"} className="border-t border-hairline">
              <tr className="bg-muted/50">
                <td className="px-2 py-1.5">
                  <Checkbox
                    checked={blockSelected}
                    indeterminate={
                      !blockSelected &&
                      blockIds.some((id) => selectedIds.has(id))
                    }
                    onCheckedChange={() => onToggleMany(blockIds)}
                    aria-label={`Вибрати блок ${block.label}`}
                  />
                </td>
                <td colSpan={3} className="px-1 py-1.5">
                  <span className="text-sm font-semibold">{block.label}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {productsLabel(block.products.length)}
                  </span>
                </td>
                <td colSpan={3} className="px-1 py-1.5">
                  <Input
                    value={blockColor}
                    onChange={(event) =>
                      onChange(
                        block.products.map((product) => ({
                          product,
                          values: { color: event.target.value },
                        })),
                      )
                    }
                    placeholder={
                      blockColors.size > 1 ? "різні кольори" : "колір блоку"
                    }
                    aria-label={`Колір усього блоку ${block.label}`}
                    title="Колір для всіх товарів блоку"
                    className="h-7 max-w-44 text-xs"
                  />
                </td>
              </tr>
              {rows.map((product) => {
                const draft = draftValues(product, drafts);
                const changed = isDraftChanged(product, draft);
                const cell = (field: DraftField, label: string) => {
                  const titleField =
                    field === "color" ? null : (field as TitleField);
                  return (
                    <EditableCell
                      product={product}
                      draft={draft}
                      field={field}
                      previewValue={previewFor(product, draft, field)}
                      label={label}
                      repeatCount={
                        titleField &&
                        changed &&
                        (repeatSourceId === undefined ||
                          repeatSourceId === product.id)
                          ? countRepeatedEdit(
                              product,
                              drafts,
                              titleField,
                              allProducts,
                            )
                          : 0
                      }
                      onChange={(value) =>
                        onChange([{ product, values: { [field]: value } }])
                      }
                      onRepeat={
                        titleField
                          ? () => onRepeat(product, titleField)
                          : undefined
                      }
                    />
                  );
                };
                return (
                  <tr
                    key={product.id}
                    className={`border-t border-hairline align-top ${
                      selectedIds.has(product.id) ? "bg-primary/5" : ""
                    }`}
                  >
                    <td className="px-2 py-2">
                      <Checkbox
                        checked={selectedIds.has(product.id)}
                        onCheckedChange={() => onToggle(product.id)}
                        aria-label={`Вибрати ${product.goodsTitle}`}
                      />
                    </td>
                    <td className="px-1 py-1">
                      <Thumbnail product={product} />
                    </td>
                    <td className="px-1 py-1">{cell("goodsTitle", "Назва RU")}</td>
                    <td className="px-1 py-1">{cell("goodsTitleUk", "Назва UA")}</td>
                    <td className="px-1 py-1">{cell("color", "Колір")}</td>
                    <td className="px-1 py-2 text-xs text-muted-foreground">
                      {product.size || "—"}
                    </td>
                    <td className="px-1 py-1.5">
                      {changed ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => onRevert(product)}
                          aria-label="Повернути збережене"
                          title="Повернути збережене"
                        >
                          <HugeiconsIcon icon={Undo02Icon} />
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
