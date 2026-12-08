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

test("после перехода категории зафиксированы, повторный переход не создаёт копию", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const { loadDatasets } = await import("@/lib/db/idb");

  await useCategoryStore.getState().importFile("lock.csv", SYNTHETIC_CSV);
  const categoryId = useCategoryStore.getState().activeDatasetId;
  assert.ok(categoryId !== null);

  // Цвет, поправленный в категориях, должен попасть в группировку.
  const cluster = [...useCategoryStore.getState().clusters.values()][0];
  const productId = cluster.productIds[0];
  assert.equal(
    await useCategoryStore
      .getState()
      .editClusterProducts(cluster.id, [{ productId, color: "Лавандовий" }]),
    1,
  );
  const goodsId = useCategoryStore.getState().products.get(productId)?.goodsId;

  const first = await useCategoryStore.getState().transitionToGrouping();
  assert.ok(first !== null);
  assert.equal(useCategoryStore.getState().linkedGroupingId, first);

  const { loadProducts } = await import("@/lib/db/idb");
  const copied = (await loadProducts(first)).find(
    (product) => product.goodsId === goodsId,
  );
  assert.equal(copied?.color, "Лавандовий");

  // Правки запрещены.
  const other = [...useCategoryStore.getState().clusters.values()][1];
  assert.equal(
    await useCategoryStore.getState().setClusterTarget(other.id, "1", "X"),
    false,
  );

  // Повторный переход открывает ту же группировку.
  const second = await useCategoryStore.getState().transitionToGrouping();
  assert.equal(second, first);
  const linked = (await loadDatasets()).filter(
    (dataset) => dataset.sourceDatasetId === categoryId,
  );
  assert.equal(linked.length, 1);

  // После повторного открытия файла фиксация сохраняется.
  await useCategoryStore.getState().switchDataset(categoryId);
  assert.equal(useCategoryStore.getState().linkedGroupingId, first);

  // Разблокировка удаляет группировку и снова разрешает правки.
  assert.ok(await useCategoryStore.getState().unlockCategories());
  assert.equal(useCategoryStore.getState().linkedGroupingId, null);
  assert.ok(!(await loadDatasets()).some((dataset) => dataset.id === first));
  assert.ok(
    await useCategoryStore.getState().setClusterTarget(other.id, "1", "X"),
  );
});

test("удаление файла категорий удаляет и его группировку", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const { loadDatasets } = await import("@/lib/db/idb");

  await useCategoryStore.getState().importFile("remove.csv", SYNTHETIC_CSV);
  const categoryId = useCategoryStore.getState().activeDatasetId;
  assert.ok(categoryId !== null);
  const groupingId = await useCategoryStore.getState().transitionToGrouping();
  assert.ok(groupingId !== null);

  await useCategoryStore.getState().removeDataset(categoryId);
  const ids = new Set((await loadDatasets()).map((dataset) => dataset.id));
  assert.ok(!ids.has(categoryId));
  assert.ok(!ids.has(groupingId));
});
