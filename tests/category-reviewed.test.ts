import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { test } from "node:test";

import { migrateCategoryViews } from "@/lib/store/category-view-store";
import { SYNTHETIC_CSV } from "./fixtures";

async function setup(name: string) {
  const { useCategoryStore, isClusterPending, isClusterChanged } = await import(
    "@/lib/store/category-store"
  );
  const store = () => useCategoryStore.getState();
  await store().importFile(name, SYNTHETIC_CSV);
  return { store, isClusterPending, isClusterChanged };
}

test("перевірено: отметка сохраняется, не считается изменением и отменяется", async () => {
  const { store, isClusterPending, isClusterChanged } = await setup("r1.csv");
  const [a, b] = [...store().clusters.keys()];
  const pending = (id: number) =>
    isClusterPending(store().clusters.get(id)!, store().products);
  assert.ok(pending(a) && pending(b));

  store().addClusterSelection([a, b]);
  assert.equal(await store().setClustersReviewed([a], true), 1);
  assert.equal(await store().setClustersReviewed([a], true), 0, "повтор");
  assert.equal(pending(a), false);
  assert.equal(pending(b), true);
  assert.equal(isClusterChanged(store().clusters.get(a)!, store().products), false);
  assert.deepEqual([...store().selectedClusterIds], [b]);

  await store().switchDataset(store().activeDatasetId!);
  assert.equal(store().clusters.get(a)?.reviewed, true, "из IndexedDB");

  assert.equal(await store().setClustersReviewed([a, b], false), 1);
  assert.equal(pending(a), true);
  assert.ok(await store().undo());
  assert.equal(pending(a), false);
});

test("перевірено: быстрые отметки подряд не теряют друг друга", async () => {
  const { store } = await setup("r2.csv");
  const ids = [...store().clusters.keys()];
  await Promise.all(ids.map((id) => store().setClustersReviewed([id], true)));
  assert.ok([...store().clusters.values()].every((item) => item.reviewed));
  assert.equal(store().undoStack.length, ids.length);
});

test("перевірено: изменение состава снимает отметку, отмена возвращает", async () => {
  const { store } = await setup("r3.csv");
  const [, a, b] = [...store().clusters.keys()];
  await store().setClustersReviewed([a, b], true);
  assert.ok(await store().mergeClusters(a, b));
  const merged = store().clusters.get(a) ?? store().clusters.get(b);
  assert.ok(!merged?.reviewed);
  assert.ok(await store().undo());
  assert.ok(store().clusters.get(a)?.reviewed);

  const big = [...store().clusters.values()].find(
    (item) => item.productIds.length >= 2,
  )!;
  await store().setClustersReviewed([big.id], true);
  assert.ok(await store().detachProducts(big.id, [big.productIds[0]]));
  assert.ok(!store().clusters.get(big.id)?.reviewed);
});

test("перевірено: после перехода к группировке отметки зафиксированы", async () => {
  const { store } = await setup("r4.csv");
  const [a] = [...store().clusters.keys()];
  assert.ok(await store().transitionToGrouping());
  assert.equal(await store().setClustersReviewed([a], true), 0);
});

test("сохранённый фильтр «Не змінені» становится «Не оброблені»", () => {
  const old = { views: { "1": { changeFilter: "unchanged", search: "x" } } };
  const { views } = migrateCategoryViews(old, 1);
  assert.equal(views["1"].changeFilter, "pending");
  assert.equal(views["1"].search, "x");
});
