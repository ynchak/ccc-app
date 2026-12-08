import assert from "node:assert/strict";
import { test } from "node:test";

import { compareByCategoryAndTitle, compareUk } from "@/lib/compare";
import {
  matchesGroupQuery,
  productCategoryId,
  productCategoryTitle,
  sortProductIds,
} from "@/lib/product";
import { toggleInSet } from "@/lib/set";
import type { Product } from "@/lib/types";

const product = (overrides: Partial<Product>): Product => ({
  id: 1,
  datasetId: 1,
  order: 0,
  goodsId: "100",
  goodsTitle: "Сукня",
  goodsArticle: "ART-1",
  producersTitle: "",
  categoryId: "cat",
  categoryTitle: "Одяг",
  sellerTitle: "",
  gomerSyncSourceId: "",
  mdg: null,
  description: null,
  size: null,
  color: null,
  height: null,
  ean: null,
  imageUrls: [],
  ...overrides,
});

test("compareUk: українська абетка (і, ї, є між своїми літерами)", () => {
  assert.deepEqual(
    ["ї", "і", "є", "е", "и"].sort(compareUk),
    ["е", "є", "и", "і", "ї"],
  );
});

test("compareByCategoryAndTitle: спершу категорія, потім назва, порожні значення", () => {
  const items = [
    { categoryTitle: "Б", title: "а" },
    { categoryTitle: "А", title: "в" },
    { categoryTitle: "А", title: "б" },
    { title: "я" },
  ];
  assert.deepEqual(items.sort(compareByCategoryAndTitle), [
    { title: "я" },
    { categoryTitle: "А", title: "б" },
    { categoryTitle: "А", title: "в" },
    { categoryTitle: "Б", title: "а" },
  ]);
});

test("productCategory*: вихідна категорія має пріоритет над поточною", () => {
  const moved = product({
    categoryId: "new",
    categoryTitle: "Нова",
    originalCategoryId: "old",
    originalCategoryTitle: "Стара",
  });
  assert.equal(productCategoryId(moved), "old");
  assert.equal(productCategoryTitle(moved), "Стара");
  assert.equal(productCategoryId(product({})), "cat");
  assert.equal(productCategoryTitle(product({})), "Одяг");
});

test("sortProductIds: порядок файлу і без дублікатів", () => {
  const products = new Map([
    [1, product({ id: 1, order: 2 })],
    [2, product({ id: 2, order: 0 })],
    [3, product({ id: 3, order: 1 })],
  ]);
  assert.deepEqual(sortProductIds([1, 2, 3, 2], products), [2, 3, 1]);
});

test("matchesGroupQuery: назва, номер, товар (назва/артикул/id)", () => {
  const products = new Map([
    [1, product({ id: 1, goodsTitle: "Сукня літня", goodsArticle: "XZ-77", goodsId: "555" })],
  ]);
  const group = { title: "Літні сукні", number: 42, productIds: [1] };
  assert.ok(matchesGroupQuery(group, "літні", products));
  assert.ok(matchesGroupQuery(group, "42", products));
  assert.ok(matchesGroupQuery(group, "xz-77", products));
  assert.ok(matchesGroupQuery(group, "555", products));
  assert.ok(!matchesGroupQuery(group, "штани", products));
});

test("matchesGroupQuery: колір і назва UA товару", () => {
  const products = new Map([
    [1, product({ id: 1, goodsTitleUk: "Сукня літня", color: "Білий з синім" })],
  ]);
  const group = { title: "Сукні", number: 7, productIds: [1] };
  assert.ok(matchesGroupQuery(group, "з синім", products));
  assert.ok(matchesGroupQuery(group, "літня", products));
  assert.ok(!matchesGroupQuery(group, "червоний", products));
});

test("toggleInSet: додає й прибирає, не змінюючи вихідний Set", () => {
  const original = new Set([1, 2]);
  const added = toggleInSet(original, 3);
  const removed = toggleInSet(original, 1);
  assert.deepEqual([...added], [1, 2, 3]);
  assert.deepEqual([...removed], [2]);
  assert.deepEqual([...original], [1, 2]);
});
