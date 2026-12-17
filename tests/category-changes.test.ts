import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { test } from "node:test";

import { SYNTHETIC_CSV } from "./fixtures";

test("категории: метка изменений группы — что изменилось и снятие после отмены", async () => {
  const { useCategoryStore, clusterChanges, isClusterChanged } = await import(
    "@/lib/store/category-store"
  );
  const store = () => useCategoryStore.getState();

  await store().importFile("changes.csv", SYNTHETIC_CSV);
  const all = () => [...store().clusters.values()];
  for (const cluster of all()) {
    assert.deepEqual(clusterChanges(cluster, store().products), []);
  }

  // Вторая и третья группы — одной категории: иначе их не объединить.
  const [, first, second] = all();

  // Цвет: раньше не считался изменением, хотя попадает в экспорт.
  const updated = await store().recolorProducts([
    { productIds: [first.productIds[0]], color: "Тестовий" },
  ]);
  assert.equal(updated, 1);
  const recolored = store().clusters.get(first.id)!;
  assert.deepEqual(clusterChanges(recolored, store().products), ["color"]);

  // Объединение меняет только состав: изменением не считается.
  assert.ok(await store().mergeClusters(first.id, second.id));
  const merged = all().find((cluster) =>
    cluster.productIds.includes(first.productIds[0]),
  )!;
  assert.deepEqual(clusterChanges(merged, store().products), ["color"]);

  // Отмена возвращает исходное состояние — метки исчезают.
  assert.ok(await store().undo());
  assert.ok(await store().undo());
  for (const cluster of all()) {
    assert.equal(isClusterChanged(cluster, store().products), false);
  }
});
