import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { test } from "node:test";

import { SYNTHETIC_CSV, SYNTHETIC_PRODUCT_COUNT } from "./fixtures";

test("переход из Категорий в Группировку: товары, группы и категории сохраняются", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const { useAppStore } = await import("@/lib/store/app-store");

  await useCategoryStore.getState().importFile("cats.csv", SYNTHETIC_CSV);
  let categoryState = useCategoryStore.getState();
  const categoryDatasetId = categoryState.activeDatasetId;
  assert.ok(categoryDatasetId !== null);

  // Переносим один кластер в новую категорию.
  const moved = [...categoryState.clusters.values()][0];
  assert.ok(
    await categoryState.setClusterTarget(moved.id, "999", "Нова категорія"),
  );
  categoryState = useCategoryStore.getState();

  const groupingId = await categoryState.transitionToGrouping();
  assert.ok(groupingId !== null);

  // Группировка открывает новый файл и не видит файлы Категорий.
  await useAppStore.getState().init();
  const app = useAppStore.getState();
  assert.equal(app.activeDatasetId, groupingId);
  assert.ok(app.datasets.every((dataset) => dataset.stage !== "categories"));

  const dataset = app.datasets.find((item) => item.id === groupingId);
  assert.equal(dataset?.flow, "categories");
  assert.equal(dataset?.sourceDatasetId, categoryDatasetId);

  // Все товары попали ровно в одну группу.
  assert.equal(app.products.size, SYNTHETIC_PRODUCT_COUNT);
  const linked = [...app.groups.values()].flatMap((group) => group.productIds);
  assert.equal(linked.length, SYNTHETIC_PRODUCT_COUNT);
  assert.equal(new Set(linked).size, SYNTHETIC_PRODUCT_COUNT);
  for (const id of linked) assert.ok(app.products.has(id));

  // Номера групп — 1..n без пропусков.
  const numbers = [...app.groups.values()]
    .map((group) => group.number)
    .sort((a, b) => a - b);
  assert.deepEqual(
    numbers,
    numbers.map((_, index) => index + 1),
  );

  // Товары перенесённого кластера получили новую категорию, исходная сохранена.
  const movedGoodsIds = new Set(
    moved.productIds.map(
      (id) => categoryState.products.get(id)?.goodsId,
    ),
  );
  const movedProducts = [...app.products.values()].filter((product) =>
    movedGoodsIds.has(product.goodsId),
  );
  assert.equal(movedProducts.length, moved.productIds.length);
  for (const product of movedProducts) {
    assert.equal(product.categoryId, "999");
    assert.equal(product.categoryTitle, "Нова категорія");
    assert.notEqual(product.originalCategoryId, "999");
  }

  // Группы не смешивают категории.
  for (const group of app.groups.values()) {
    for (const id of group.productIds) {
      assert.equal(app.products.get(id)?.categoryId, group.categoryId);
    }
  }
});

test("импорт в Группировку не показывает файлы Категорий в списке", async () => {
  const { useAppStore } = await import("@/lib/store/app-store");
  await useAppStore.getState().importFile("plain.csv", SYNTHETIC_CSV);
  const { datasets } = useAppStore.getState();
  assert.ok(datasets.length >= 2);
  assert.ok(datasets.every((dataset) => dataset.stage !== "categories"));
});
