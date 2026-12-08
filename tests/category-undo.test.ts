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

test("категории: массовая замена меняет название группы той же заменой", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const store = () => useCategoryStore.getState();

  await store().importFile("batch.csv", SYNTHETIC_CSV);
  const target = [...store().clusters.values()].find((cluster) =>
    cluster.title.includes("тестов"),
  );
  assert.ok(target);
  const before = target.title;

  const count = await store().renameClustersBatch([target.id], "тестов", "ТЕСТ");
  assert.ok(count > 0);
  assert.equal(
    store().clusters.get(target.id)!.title,
    before.split("тестов").join("ТЕСТ"),
  );
});

test("категории: правки таблицы — одна запись отмены, название группы за первым товаром", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const store = () => useCategoryStore.getState();

  await store().importFile("edit.csv", SYNTHETIC_CSV);
  const target = [...store().clusters.values()].find(
    (cluster) => cluster.productIds.length >= 2,
  );
  assert.ok(target);
  const initial = snapshot(store().clusters, store().products);
  const [firstId, secondId] = [...target.productIds].sort(
    (a, b) => store().products.get(a)!.order - store().products.get(b)!.order,
  );

  const count = await store().editClusterProducts(target.id, [
    { productId: firstId, goodsTitle: "Штани нові", goodsTitleUk: "Штани нові UA" },
    { productId: secondId, color: "Чорний" },
    // Пустое название RU не сохраняется.
    { productId: secondId, goodsTitle: "  " },
  ]);
  assert.equal(count, 2);
  assert.equal(store().products.get(firstId)?.goodsTitle, "Штани нові");
  assert.equal(store().products.get(secondId)?.color, "Чорний");
  assert.notEqual(store().products.get(secondId)?.goodsTitle, "");
  assert.equal(store().clusters.get(target.id)?.title, "Штани нові");
  assert.equal(store().clusters.get(target.id)?.titleUk, "Штани нові UA");

  assert.ok(await store().undo());
  assert.deepEqual(snapshot(store().clusters, store().products), initial);
});

test("категории: заміна в назвах RU/UA і кольорі однією дією, одна відміна", async () => {
  const { useCategoryStore } = await import("@/lib/store/category-store");
  const store = () => useCategoryStore.getState();

  await store().importFile("batch-color.csv", SYNTHETIC_CSV);
  const cluster = [...store().clusters.values()].find(
    (item) => item.productIds.length >= 2,
  )!;
  const [blueId, otherId] = cluster.productIds;
  const otherBefore = store().products.get(otherId)!;

  // Готовим «голубой» товар рядом с другим, у которого этих слов нет.
  await store().editClusterProducts(cluster.id, [
    {
      productId: blueId,
      goodsTitle: "Джинсы голубые",
      goodsTitleUk: "Джинси блакитні",
      color: "Голубой",
    },
  ]);

  const count = await store().replaceInClustersBatch([cluster.id], [
    { field: "goodsTitle", find: "голубые", replace: "синие" },
    { field: "goodsTitleUk", find: "блакитні", replace: "сині" },
    { field: "color", find: "Голубой", replace: "Синий" },
  ]);
  assert.equal(count, 1);
  const blue = store().products.get(blueId)!;
  assert.equal(blue.goodsTitle, "Джинсы синие");
  assert.equal(blue.goodsTitleUk, "Джинси сині");
  assert.equal(blue.color, "Синий");
  assert.equal(store().products.get(otherId), otherBefore);

  assert.ok(await store().undo());
  const reverted = store().products.get(blueId)!;
  assert.equal(reverted.goodsTitle, "Джинсы голубые");
  assert.equal(reverted.color, "Голубой");
});
