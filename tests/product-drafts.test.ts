import assert from "node:assert/strict";
import { test } from "node:test";

import {
  countRepeatedEdit,
  countReplaceRule,
  draftEdits,
  isDraftChanged,
  withDraftValues,
  withRepeatedEdit,
  withReplaceRule,
} from "@/lib/category/product-drafts";
import type { Product } from "@/lib/types";

function product(id: number, title: string, titleUk: string, color: string | null): Product {
  return {
    id,
    datasetId: 1,
    order: id,
    goodsId: String(id),
    goodsTitle: title,
    goodsTitleUk: titleUk,
    goodsArticle: "",
    producersTitle: "",
    categoryId: "c",
    categoryTitle: "C",
    sellerTitle: "",
    gomerSyncSourceId: "",
    mdg: null,
    description: null,
    size: null,
    color,
    height: null,
    ean: null,
    imageUrls: [],
  } as Product;
}

const a = product(1, "Джинсы женские", "Джинси жіночі", "Синий");
const b = product(2, "Джинсы мужские", "Джинси чоловічі", null);
const rule = { find: "джинсы", replace: "брюки", wholeWord: true };

test("черновик хранит только изменённые товары", () => {
  let drafts = withDraftValues(new Map(), [{ product: a, values: { color: "Чорний" } }]);
  assert.equal(drafts.size, 1);
  drafts = withDraftValues(drafts, [{ product: a, values: { color: "Синий" } }]);
  assert.equal(drafts.size, 0, "вернули как было — черновик пуст");
});

test("правило замены считается и применяется только к выбранным полям", () => {
  assert.equal(countReplaceRule(new Map(), [a, b], rule, ["goodsTitle"]), 2);
  assert.equal(countReplaceRule(new Map(), [a, b], rule, ["goodsTitleUk"]), 0);

  const drafts = withReplaceRule(new Map(), [a], rule, ["goodsTitle", "goodsTitleUk"]);
  assert.deepEqual(draftEdits([a, b], drafts), [
    { productId: 1, goodsTitle: "Брюки женские" },
  ]);
});

test("правки: пустой RU не сохраняется, пустой цвет очищает", () => {
  const drafts = withDraftValues(new Map(), [
    { product: a, values: { goodsTitle: " ", color: "" } },
  ]);
  assert.deepEqual(draftEdits([a], drafts), [{ productId: 1, color: "" }]);
});

test("правку одного товару можна повторити на інших", () => {
  const m = product(3, "Куртка Бордова - CL1 - M", "Куртка Бордова - CL1 - M", null);
  const l = product(4, "Куртка Бордова - CL1 - L", "Куртка Бордова - CL1 - L", null);
  const other = product(5, "Сумка", "Сумка", null);
  const drafts = withDraftValues(new Map(), [
    { product: m, values: { goodsTitle: "Куртка Коричнева - CL1 - M" } },
  ]);
  const all = [m, l, other];
  assert.equal(countRepeatedEdit(m, drafts, "goodsTitle", all), 1);
  assert.equal(countRepeatedEdit(m, drafts, "goodsTitleUk", all), 0);

  const next = withRepeatedEdit(drafts, m, "goodsTitle", all);
  assert.equal(next.get(4)?.goodsTitle, "Куртка Коричнева - CL1 - L");
  assert.equal(next.get(4)?.goodsTitleUk, "Куртка Бордова - CL1 - L", "UA не зачеплено");
  assert.equal(next.has(5), false);
  assert.equal(countRepeatedEdit(m, next, "goodsTitle", all), 0, "уже повторено");
});

test("черновик: пробел в конце не откатывается — цвет можно дописать", () => {
  const white = product(3, "Футболка", "Футболка", "Белый");
  let drafts = withDraftValues(new Map(), [
    { product: white, values: { color: "Белый " } },
  ]);
  // Набранный пробел остаётся в поле, но изменением ещё не считается.
  assert.equal(drafts.get(white.id)?.color, "Белый ");
  assert.equal(isDraftChanged(white, drafts.get(white.id)!), false);
  assert.deepEqual(draftEdits([white], drafts), []);

  drafts = withDraftValues(drafts, [
    { product: white, values: { color: "Белый с синим" } },
  ]);
  assert.deepEqual(draftEdits([white], drafts), [
    { productId: white.id, color: "Белый с синим" },
  ]);

  // Точный возврат к сохранённому убирает черновик.
  drafts = withDraftValues(drafts, [
    { product: white, values: { color: "Белый" } },
  ]);
  assert.equal(drafts.has(white.id), false);
});
