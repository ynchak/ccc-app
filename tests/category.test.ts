import assert from "node:assert/strict";
import { test } from "node:test";

import { buildModelLinks } from "@/lib/category/links";
import {
  ATTENTION_SECTION_ID,
  changedProductsCount,
  clusterCategories,
  effectiveCategoryId,
  isClusterChanged,
} from "@/lib/store/category-store";
import { buildChangeExportRows } from "@/lib/export/change-rows";
import { clusterByPhotos } from "@/lib/grouping/cluster";
import type {
  CategoryCluster,
  Group,
  ParsedProduct,
  Product,
} from "@/lib/types";

function parsed(
  overrides: Partial<ParsedProduct> & Pick<ParsedProduct, "goodsId" | "order">,
): ParsedProduct {
  return {
    goodsTitle: `Товар ${overrides.goodsId}`,
    goodsArticle: "",
    producersTitle: "",
    categoryId: "cat-a",
    categoryTitle: "Категория A",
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
  };
}

function product(
  overrides: Partial<Product> & Pick<Product, "id" | "order">,
): Product {
  const goodsTitle = overrides.goodsTitle ?? `Товар ${overrides.id}`;
  return {
    datasetId: 1,
    goodsId: String(overrides.id),
    goodsTitle,
    goodsTitleUk: goodsTitle,
    goodsArticle: "",
    producersTitle: "",
    categoryId: "cat-a",
    categoryTitle: "Категория A",
    originalCategoryId: "cat-a",
    originalCategoryTitle: "Категория A",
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
  };
}

function cluster(
  overrides: Partial<CategoryCluster> & Pick<CategoryCluster, "id">,
): CategoryCluster {
  return {
    datasetId: 1,
    number: overrides.id,
    title: `Кластер ${overrides.id}`,
    order: overrides.id,
    productIds: [],
    targetCategoryId: null,
    targetCategoryTitle: null,
    ...overrides,
  };
}

test("по умолчанию одинаковые фото не объединяют разные категории", () => {
  const products = [
    parsed({ goodsId: "1", order: 0, imageUrls: ["a"] }),
    parsed({
      goodsId: "2",
      order: 1,
      categoryId: "cat-b",
      categoryTitle: "Категория B",
      imageUrls: ["a"],
    }),
  ];
  assert.equal(clusterByPhotos(products).length, 2);
});

test("в потоке категорий одинаковые фото объединяются между категориями", () => {
  const products = [
    parsed({ goodsId: "1", order: 0, imageUrls: ["a"] }),
    parsed({
      goodsId: "2",
      order: 1,
      categoryId: "cat-b",
      categoryTitle: "Категория B",
      imageUrls: ["a"],
    }),
  ];
  const clusters = clusterByPhotos(products, { acrossCategories: true });
  assert.equal(clusters.length, 1);
  assert.deepEqual(clusters[0].memberIndexes, [0, 1]);
});

test("экспорт категорий: в файл категорий — только товары со сменой категории", () => {
  const products = [
    product({ id: 1, order: 0, goodsId: "10" }),
    product({
      id: 2,
      order: 1,
      goodsId: "20",
      categoryId: "cat-b",
      categoryTitle: "Категория B",
      originalCategoryId: "cat-b",
      originalCategoryTitle: "Категория B",
    }),
    product({ id: 3, order: 2, goodsId: "30" }),
  ];
  const clusters = [
    cluster({
      id: 1,
      productIds: [1, 2],
      targetCategoryId: "cat-b",
      targetCategoryTitle: "Категория B",
    }),
    cluster({ id: 2, productIds: [3] }),
  ];
  assert.deepEqual(buildChangeExportRows(products, { clusters }), {
    categoryRows: [
      { id: "10", categoryNew: "Категория B", categoryIdNew: "cat-b" },
    ],
    changeRows: [],
  });
});

test("экспорт категорий: если изменилось только название — только файл изменений", () => {
  const products = [
    product({
      id: 1,
      order: 0,
      goodsId: "10",
      goodsTitle: "Брюки синие",
      originalGoodsTitle: "Джинсы синие",
      goodsTitleUk: "Брючні сині",
      originalGoodsTitleUk: "Джинси сині",
    }),
  ];
  const clusters = [cluster({ id: 1, productIds: [1] })];
  assert.deepEqual(buildChangeExportRows(products, { clusters }), {
    categoryRows: [],
    changeRows: [
      {
        id: "10",
        titleWas: "Джинсы синие",
        titleNew: "Брюки синие",
        titleUkWas: "Джинси сині",
        titleUkNew: "Брючні сині",
        colorWas: null,
        colorNew: null,
        groupNew: "",
      },
    ],
  });
});

test("экспорт группировки после категорий: категория и группа товара", () => {
  // После перехода категория товара уже целевая, исходная сохранена.
  const products = [
    product({
      id: 1,
      order: 0,
      goodsId: "10",
      categoryId: "cat-b",
      categoryTitle: "Категория B",
    }),
    product({ id: 2, order: 1, goodsId: "20" }),
  ];
  const groups: Group[] = [
    {
      id: 10,
      datasetId: 1,
      number: 1,
      title: "Группа A",
      titleRaw: "Группа A",
      titleKey: "группа a",
      titleSource: "derived",
      categoryId: "cat-b",
      categoryTitle: "Категория B",
      productIds: [1],
      order: 0,
    },
  ];
  assert.deepEqual(
    buildChangeExportRows(products, {
      groups,
      productToGroup: new Map([[1, 10]]),
    }),
    {
      categoryRows: [
        { id: "10", categoryNew: "Категория B", categoryIdNew: "cat-b" },
      ],
      changeRows: [
        {
          id: "10",
          titleWas: "Товар 1",
          titleNew: "",
          titleUkWas: "Товар 1",
          titleUkNew: "",
          colorWas: null,
          colorNew: null,
          groupNew: "Группа A",
        },
      ],
    },
  );
});

test("группа попадает в категорию, а смешанная — в секцию внимания", () => {
  const products = new Map<number, Product>([
    [1, product({ id: 1, order: 0, categoryId: "cat-a" })],
    [
      2,
      product({
        id: 2,
        order: 1,
        categoryId: "cat-b",
        originalCategoryId: "cat-b",
        originalCategoryTitle: "Категория B",
      }),
    ],
  ]);
  const mixed = cluster({ id: 1, productIds: [1, 2] });
  assert.equal(
    effectiveCategoryId(mixed, products),
    ATTENTION_SECTION_ID,
  );

  const moved = {
    ...mixed,
    targetCategoryId: "cat-b",
    targetCategoryTitle: "Категория B",
  };
  assert.equal(effectiveCategoryId(moved, products), "cat-b");
});

test("общий артикул показывает кластеры как возможную одну модель", () => {
  const products = new Map<number, Product>([
    [
      1,
      product({ id: 1, order: 0, goodsArticle: "ABC-123", goodsTitle: "Модель" }),
    ],
    [
      2,
      product({
        id: 2,
        order: 1,
        goodsArticle: "ABC-123",
        goodsTitle: "Модель",
        categoryId: "cat-b",
        categoryTitle: "Категория B",
        originalCategoryId: "cat-b",
        originalCategoryTitle: "Категория B",
      }),
    ],
  ]);
  const clusters = [
    cluster({ id: 1, productIds: [1] }),
    cluster({ id: 2, productIds: [2] }),
  ];
  const links = buildModelLinks(clusters, products);
  assert.equal(links.get(1)?.[0]?.clusterId, 2);
  assert.equal(links.get(1)?.[0]?.kind, "article");
  assert.equal(links.get(2)?.[0]?.clusterId, 1);
});

test("связи моделей: подпись категории — целевая категория группы", () => {
  const products = new Map<number, Product>([
    [1, product({ id: 1, order: 0, goodsArticle: "ABC-123", goodsTitle: "Модель" })],
    [2, product({ id: 2, order: 1, goodsArticle: "ABC-123", goodsTitle: "Модель" })],
    [
      3,
      product({
        id: 3,
        order: 2,
        goodsArticle: "ABC-123",
        categoryId: "cat-b",
        categoryTitle: "Категория B",
        originalCategoryId: "cat-b",
        originalCategoryTitle: "Категория B",
      }),
    ],
  ]);
  const base = [
    cluster({ id: 1, productIds: [1] }),
    cluster({
      id: 2,
      productIds: [2],
      targetCategoryId: "cat-c",
      targetCategoryTitle: "Категория C",
    }),
    cluster({ id: 3, productIds: [3] }),
  ];
  const byId = (clusterId: number) =>
    buildModelLinks(base, products)
      .get(1)
      ?.find((link) => link.clusterId === clusterId)?.categoryTitle;
  assert.equal(byId(2), "Категория C");
  assert.equal(byId(3), "Категория B");

  const mixed = [base[0], cluster({ id: 4, productIds: [2, 3] })];
  assert.equal(
    buildModelLinks(mixed, products).get(1)?.[0]?.categoryTitle,
    "Різні категорії",
  );
});

test("статистика кластера кэшируется и пересчитывается при замене данных", () => {
  const products = new Map([
    [1, product({ id: 1, order: 0 })],
    [2, product({ id: 2, order: 1, categoryId: "cat-b", originalCategoryId: "cat-b", originalCategoryTitle: "Категория B" })],
  ]);
  const base = cluster({ id: 1, productIds: [1, 2] });

  const categories = clusterCategories(base, products);
  assert.equal(categories.length, 2);
  assert.equal(clusterCategories(base, products), categories, "тот же объект из кэша");
  assert.equal(isClusterChanged(base, products), false);

  // Новый объект кластера с целевой категорией — пересчёт.
  const targeted = { ...base, targetCategoryId: "cat-b", targetCategoryTitle: "Категория B" };
  assert.equal(isClusterChanged(targeted, products), true);
  assert.equal(changedProductsCount([targeted], products), 1);

  // Новая Map товаров с изменённым названием — пересчёт для старого кластера.
  const renamed = new Map(products);
  renamed.set(1, { ...products.get(1)!, goodsTitle: "Нова назва", originalGoodsTitle: "Товар 1" });
  assert.equal(isClusterChanged(base, renamed), true);
  assert.equal(isClusterChanged(base, products), false, "старые данные не затронуты");
});
