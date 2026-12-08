/**
 * Черновик ручных правок товаров группы: что пользователь поменял в
 * таблице, но ещё не сохранил. Хранятся только товары, у которых
 * хотя бы одно поле отличается от сохранённого.
 */

import {
  applyReplaceRule,
  applyReplaceRules,
  editRules,
  type ReplaceRule,
} from "@/lib/category/text-replace";
import type { ProductEdit } from "@/lib/store/category-store";
import type { Product } from "@/lib/types";

/** Редактируемые поля товара — всегда строки, пустая строка = пусто. */
export interface ProductDraft {
  goodsTitle: string;
  goodsTitleUk: string;
  color: string;
}

export type DraftField = keyof ProductDraft;

/** Поля названий, к которым применяется «знайти → замінити». */
export type TitleField = Extract<DraftField, "goodsTitle" | "goodsTitleUk">;

export type ProductDrafts = ReadonlyMap<number, ProductDraft>;

/** Сохранённые значения товара в виде черновика. */
export function savedValues(product: Product): ProductDraft {
  return {
    goodsTitle: product.goodsTitle,
    goodsTitleUk: product.goodsTitleUk ?? "",
    color: product.color ?? "",
  };
}

/** Текущее значение товара: черновик, если он есть, иначе сохранённое. */
export function draftValues(
  product: Product,
  drafts: ProductDrafts,
): ProductDraft {
  return drafts.get(product.id) ?? savedValues(product);
}

/** Поле изменено относительно сохранённого (пробелы по краям не в счёт). */
export function isFieldChanged(
  product: Product,
  draft: ProductDraft,
  field: DraftField,
): boolean {
  return draft[field].trim() !== savedValues(product)[field].trim();
}

/** Есть ли в черновике изменения, которые попадут в сохранение. */
export function isDraftChanged(product: Product, draft: ProductDraft): boolean {
  return (
    isFieldChanged(product, draft, "goodsTitle") ||
    isFieldChanged(product, draft, "goodsTitleUk") ||
    isFieldChanged(product, draft, "color")
  );
}

/** Совпадает ли черновик с сохранёнными значениями символ в символ. */
function isSameAsSaved(product: Product, draft: ProductDraft): boolean {
  const saved = savedValues(product);
  return (
    draft.goodsTitle === saved.goodsTitle &&
    draft.goodsTitleUk === saved.goodsTitleUk &&
    draft.color === saved.color
  );
}

/**
 * Записывает новые значения товаров в черновик. Товар, который вернулся
 * к сохранённым значениям, из черновика удаляется.
 *
 * Сравнение точное, а не по trim: иначе пробел в конце («Білий ») сразу
 * откатывался бы к сохранённому и дописать слово было бы невозможно.
 * Пробелы по краям обрезаются при сохранении.
 */
export function withDraftValues(
  drafts: ProductDrafts,
  updates: { product: Product; values: Partial<ProductDraft> }[],
): Map<number, ProductDraft> {
  const next = new Map(drafts);
  for (const { product, values } of updates) {
    const draft = { ...draftValues(product, next), ...values };
    if (!isSameAsSaved(product, draft)) next.set(product.id, draft);
    else next.delete(product.id);
  }
  return next;
}

/** Применяет правило замены к выбранным полям товаров. */
export function withReplaceRule(
  drafts: ProductDrafts,
  products: Product[],
  rule: ReplaceRule,
  fields: TitleField[],
): Map<number, ProductDraft> {
  return withDraftValues(
    drafts,
    products.map((product) => {
      const current = draftValues(product, drafts);
      const values: Partial<ProductDraft> = {};
      for (const field of fields) {
        values[field] = applyReplaceRule(current[field], rule);
      }
      return { product, values };
    }),
  );
}

/** Сколько товаров изменит правило. */
export function countReplaceRule(
  drafts: ProductDrafts,
  products: Product[],
  rule: ReplaceRule,
  fields: TitleField[],
): number {
  let count = 0;
  for (const product of products) {
    const current = draftValues(product, drafts);
    if (
      fields.some(
        (field) => applyReplaceRule(current[field], rule) !== current[field],
      )
    ) {
      count++;
    }
  }
  return count;
}

/**
 * Ручная правка поля одного товара в виде правил, которые можно
 * повторить на других товарах. Пусто, если поле не менялось.
 */
export function repeatableRules(
  source: Product,
  drafts: ProductDrafts,
  field: TitleField,
): ReplaceRule[] {
  const draft = drafts.get(source.id);
  if (!draft || !isFieldChanged(source, draft, field)) return [];
  return editRules(savedValues(source)[field], draft[field]);
}

/** Товары, у которых правка `source` изменит поле, и их новые значения. */
function repeatedEditUpdates(
  source: Product,
  drafts: ProductDrafts,
  field: TitleField,
  others: Product[],
): { product: Product; values: Partial<ProductDraft> }[] {
  const rules = repeatableRules(source, drafts, field);
  if (rules.length === 0) return [];
  const updates: { product: Product; values: Partial<ProductDraft> }[] = [];
  for (const product of others) {
    if (product.id === source.id) continue;
    const current = draftValues(product, drafts)[field];
    const next = applyReplaceRules(current, rules);
    if (next !== current) updates.push({ product, values: { [field]: next } });
  }
  return updates;
}

/** Скольким другим товарам подходит ручная правка `source`. */
export function countRepeatedEdit(
  source: Product,
  drafts: ProductDrafts,
  field: TitleField,
  others: Product[],
): number {
  return repeatedEditUpdates(source, drafts, field, others).length;
}

/** Повторяет ручную правку поля `source` на других товарах. */
export function withRepeatedEdit(
  drafts: ProductDrafts,
  source: Product,
  field: TitleField,
  others: Product[],
): Map<number, ProductDraft> {
  return withDraftValues(
    drafts,
    repeatedEditUpdates(source, drafts, field, others),
  );
}

/**
 * Правки для сохранения: только изменённые поля изменённых товаров.
 * Пустое название RU не сохраняется — товар без названия не бывает.
 */
export function draftEdits(
  products: Product[],
  drafts: ProductDrafts,
): ProductEdit[] {
  const edits: ProductEdit[] = [];
  for (const product of products) {
    const draft = drafts.get(product.id);
    if (!draft) continue;
    const edit: ProductEdit = { productId: product.id };
    if (
      isFieldChanged(product, draft, "goodsTitle") &&
      draft.goodsTitle.trim()
    ) {
      edit.goodsTitle = draft.goodsTitle;
    }
    if (isFieldChanged(product, draft, "goodsTitleUk")) {
      edit.goodsTitleUk = draft.goodsTitleUk;
    }
    if (isFieldChanged(product, draft, "color")) {
      edit.color = draft.color;
    }
    if (Object.keys(edit).length > 1) edits.push(edit);
  }
  return edits;
}
