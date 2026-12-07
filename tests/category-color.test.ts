import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { test } from "node:test";

import { splitProductsByColor } from "@/lib/category/color-blocks";
import type { Product } from "@/lib/types";
import { SYNTHETIC_CSV } from "./fixtures";

test("категории: цвет меняется по блокам, а не у всей группы", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const store = useCategoryStore.getState();
  await store.importFile("test-data.csv", SYNTHETIC_CSV);

  let state = useCategoryStore.getState();
  const [first, second] = [...state.clusters.values()];
  assert.ok(first && second);

  // Сливаем две группы с разными цветами, чтобы получить два блока.
  assert.ok(await state.mergeClusters(first.id, second.id));
  state = useCategoryStore.getState();
  const merged = state.clusters.get(Math.min(first.id, second.id))
    ?? [...state.clusters.values()].find((cluster) =>
      cluster.productIds.includes(first.productIds[0]),
    );
  assert.ok(merged);

  const members = merged.productIds
    .map((id) => state.products.get(id))
    .filter((product): product is Product => product !== undefined);
  const blocks = splitProductsByColor(members);
  assert.ok(blocks.length >= 2, "нужны минимум два цветовых блока");

  const ok = await state.updateClusterColors(merged.id, [
    { productIds: blocks[0].products.map((p) => p.id), color: "Червоний" },
    { productIds: blocks[1].products.map((p) => p.id), color: "Зелений" },
  ]);
  assert.ok(ok);

  state = useCategoryStore.getState();
  for (const product of blocks[0].products) {
    assert.equal(state.products.get(product.id)?.color, "Червоний");
  }
  for (const product of blocks[1].products) {
    assert.equal(state.products.get(product.id)?.color, "Зелений");
  }
  // Остальные блоки не затронуты.
  for (const block of blocks.slice(2)) {
    for (const product of block.products) {
      assert.equal(state.products.get(product.id)?.color, product.color);
    }
  }

  // Одна запись в истории: undo возвращает исходные цвета обоих блоков.
  assert.ok(await state.undo());
  state = useCategoryStore.getState();
  for (const block of blocks) {
    for (const product of block.products) {
      assert.equal(state.products.get(product.id)?.color, product.color);
    }
  }
});

test("категории: товары не из группы не перекрашиваются", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const state = useCategoryStore.getState();
  const [a, b] = [...state.clusters.values()];
  assert.ok(a && b);
  const outsider = b.productIds[0];
  const before = state.products.get(outsider)?.color;

  const ok = await state.updateClusterColors(a.id, [
    { productIds: [outsider], color: "Фіолетовий" },
  ]);
  assert.equal(ok, false);
  assert.equal(useCategoryStore.getState().products.get(outsider)?.color, before);
});
