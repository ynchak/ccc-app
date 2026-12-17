import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { test } from "node:test";

import { buildMergeSets, buildModelLinks } from "@/lib/category/links";
import type { CategoryCluster, Product } from "@/lib/types";
import { SYNTHETIC_CSV } from "./fixtures";

const product = (id: number, goodsArticle: string, goodsTitle: string) =>
  ({ id, order: id, goodsArticle, goodsTitle, mdg: "", imageUrls: [], categoryId: "1", categoryTitle: "К" }) as unknown as Product;
const cluster = (id: number, notSameAs?: number[]) =>
  ({ id, number: id, title: "", productIds: [id], targetCategoryId: null, notSameAs }) as unknown as CategoryCluster;

const products = new Map(
  [
    product(1, "70055_1", "Куртка HDSYR_12"),
    product(2, "70055_2", "Куртка HDSYR_12"),
    product(3, "", "Піжама HDSYR_99"),
    product(4, "", "Сорочка HDSYR_99"),
    product(5, "", "Без коду"),
  ].map((item) => [item.id, item]),
);

test("наборы: артикул отдельно от кода в названии, без повторов", () => {
  const sets = buildMergeSets([1, 2, 3, 4, 5].map((id) => cluster(id)), products);
  assert.deepEqual(
    sets.map((set) => [set.kind, set.clusterIds]),
    [["article", [1, 2]], ["title", [3, 4]]],
  );
});

test("наборы: «різні товари» больше не предлагаются", () => {
  const list = [cluster(1), cluster(2), cluster(3, [4]), cluster(4)];
  assert.deepEqual(
    buildMergeSets(list, products).map((set) => set.clusterIds),
    [[1, 2]],
  );
  assert.equal(buildModelLinks(list, products).get(4), undefined);
});

test("массовое объединение: одна отмена, не считается изменением, категория сохраняется", async () => {
  const { useCategoryStore, isClusterPending } = await import(
    "@/lib/store/category-store"
  );
  const store = () => useCategoryStore.getState();
  await store().importFile("sets.csv", SYNTHETIC_CSV);
  // Группы 2 и 3 — категория 100, группы 5 и 6 — 300, первая — смешанная.
  const [mixed, a, b, , c, d] = [...store().clusters.keys()];
  const total = store().clusters.size;

  assert.equal(await store().mergeClusters(a, c), false, "разные категории");
  assert.equal(await store().mergeClusters(mixed, a), false, "смешанная");
  assert.equal(store().undoStack.length, 0);

  assert.ok(await store().markNotSame([a, c]));
  assert.equal(await store().mergeClusterSets([[a, b], [c, d], [mixed, a]]), 2);
  assert.equal(store().clusters.size, total - 2);
  for (const id of [a, c]) {
    assert.ok(isClusterPending(store().clusters.get(id)!, store().products));
  }
  assert.ok(store().clusters.get(c)?.notSameAs?.includes(a));

  assert.ok(await store().undo());
  assert.equal(store().clusters.size, total);
  await store().switchDataset(store().activeDatasetId!);
  assert.equal(store().clusters.size, total);

  // После переноса в одну категорию объединить можно, и она сохраняется.
  await store().moveClustersToCategory([a, c], "777", "Інша");
  assert.ok(await store().mergeClusters(a, c));
  assert.equal(store().clusters.get(a)?.targetCategoryId, "777");
});
