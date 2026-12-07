import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { test } from "node:test";

import type { CategoryCluster, Product } from "@/lib/types";
import { SYNTHETIC_CSV } from "./fixtures";

function snapshot(
  clusters: Map<number, CategoryCluster>,
  products: Map<number, Product>,
) {
  return {
    clusters: [...clusters.values()]
      .map((cluster) => ({ ...cluster }))
      .sort((a, b) => a.id - b.id),
    products: [...products.values()]
      .map((product) => ({
        id: product.id,
        goodsTitle: product.goodsTitle,
        goodsTitleUk: product.goodsTitleUk,
        color: product.color,
      }))
      .sort((a, b) => a.id - b.id),
  };
}

test("категории: цепочка операций полностью отменяется, в памяти и в базе", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const store = () => useCategoryStore.getState();

  await store().importFile("undo.csv", SYNTHETIC_CSV);
  const datasetId = store().activeDatasetId;
  assert.ok(datasetId !== null);
  const initial = snapshot(store().clusters, store().products);

  const [a, b] = [...store().clusters.values()];
  const big = [...store().clusters.values()].find(
    (cluster) => cluster.productIds.length >= 2 && cluster.id !== a.id && cluster.id !== b.id,
  );
  assert.ok(a && b && big);

  // 1. Целевая категория.
  assert.ok(await store().setClusterTarget(a.id, "777", "Інша"));
  // 2. Объединение — один кластер удаляется.
  assert.ok(await store().mergeClusters(a.id, b.id));
  // 3. Отделение товара — создаётся новый кластер.
  assert.ok(await store().detachProducts(big.id, [big.productIds[0]]));
  // 4. Массовое переименование товаров.
  const renamed = await store().renameClustersBatch(
    [...store().clusters.keys()],
    "тестов",
    "ТЕСТ",
  );
  assert.ok(renamed > 0);

  assert.notDeepEqual(snapshot(store().clusters, store().products), initial);
  assert.equal(store().undoStack.length, 4);

  for (let step = 0; step < 4; step++) {
    assert.ok(await store().undo(), `отмена шага ${step + 1}`);
  }
  assert.equal(await store().undo(), false, "история пуста");

  assert.deepEqual(snapshot(store().clusters, store().products), initial);
  assert.equal(
    store().datasets.find((dataset) => dataset.id === datasetId)?.clusterCount,
    initial.clusters.length,
  );

  // То же состояние лежит в IndexedDB.
  await store().switchDataset(datasetId);
  assert.deepEqual(snapshot(store().clusters, store().products), initial);
});

test("категории: запись отмены хранит только затронутые записи", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const store = () => useCategoryStore.getState();
  await store().importFile("undo-size.csv", SYNTHETIC_CSV);

  const cluster = [...store().clusters.values()][0];
  assert.ok(await store().setClusterTarget(cluster.id, "777", "Інша"));
  const entry = store().undoStack.at(-1) as unknown as {
    previousClusters: Map<number, CategoryCluster>;
    addedClusterIds: number[];
    previousProducts: Map<number, Product>;
  };
  assert.equal(entry.previousClusters.size, 1);
  assert.equal(entry.addedClusterIds.length, 0);
  assert.equal(entry.previousProducts.size, 0);
});

test("категории: массовая замена меняет название группы, а не пересчитывает его", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const store = () => useCategoryStore.getState();

  await store().importFile("batch.csv", SYNTHETIC_CSV);
  const target = [...store().clusters.values()].find((cluster) =>
    cluster.productIds.some((id) =>
      store().products.get(id)?.goodsTitle.includes("тестов"),
    ),
  );
  assert.ok(target);

  // Ручное название группы, отличное от названия первого товара; названия
  // товаров при этом не меняются.
  const unchanged = new Map(
    target.productIds.map((id) => {
      const product = store().products.get(id)!;
      return [
        id,
        { goodsTitle: product.goodsTitle, goodsTitleUk: product.goodsTitleUk },
      ];
    }),
  );
  assert.ok(
    await store().renameClusterProducts(
      target.id,
      "Моя тестова група",
      "Моя тестова група UA",
      unchanged,
    ),
  );

  const count = await store().renameClustersBatch([target.id], "тестов", "ТЕСТ");
  assert.ok(count > 0);
  const updated = store().clusters.get(target.id)!;
  assert.equal(updated.title, "Моя ТЕСТа група");
  assert.equal(updated.titleUk, "Моя ТЕСТа група UA");
});
