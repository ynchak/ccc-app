import assert from "node:assert/strict";
import { test } from "node:test";

import { colorOptions, matchesClusterFilter } from "@/lib/category/color-filter";
import type { CategoryCluster, Product } from "@/lib/types";

const product = (id: number, goodsTitle: string, color: string | null) =>
  ({ id, goodsTitle, color, goodsArticle: "", goodsId: "" }) as Product;
const products = new Map(
  [
    product(1, "Джинси сині", "Синій"),
    product(2, "Куртка", " чорний"),
    product(3, "Джинси", "Чорний"),
    product(4, "Джинси базові", null),
  ].map((item) => [item.id, item]),
);
const cluster = (number: number, productIds: number[]) =>
  ({ id: number, number, title: products.get(productIds[0])!.goodsTitle, productIds }) as CategoryCluster;
const mixed = cluster(77, [1, 2]);
const black = cluster(88, [3]);
const none = cluster(99, [4]);

test("фильтр цвета: название и цвет должны совпасть у одного товара", () => {
  const match = (item: CategoryCluster, query: string, ...colors: string[]) =>
    matchesClusterFilter(item, query, new Set(colors), products);
  assert.equal(match(mixed, "джинси", "чорний"), false);
  assert.equal(match(mixed, "джинси", "синій"), true);
  assert.equal(match(black, "джинси", "чорний"), true);
  assert.equal(match(mixed, "", "чорний"), true);
  assert.equal(match(mixed, "77", "чорний"), true, "номер группы");
  assert.equal(match(black, "джинси", "синій", "чорний"), true, "несколько");
  assert.equal(match(none, "джинси", ""), true, "без цвета");
  assert.equal(match(mixed, "джинси"), true, "без фильтра — как раньше");
});

test("список цветов: только найденное, регистр не важен, «Без кольору» в конце", () => {
  const options = (query: string) =>
    colorOptions(
      [mixed, black, none].map((item) => ({ cluster: item, query })),
      products,
    ).map((option) => [option.key, option.count]);
  assert.deepEqual(options(""), [["синій", 1], ["чорний", 2], ["", 1]]);
  assert.deepEqual(options("джинси"), [["синій", 1], ["чорний", 1], ["", 1]]);
});
