import assert from "node:assert/strict";
import { test } from "node:test";

import { parseCsv } from "@/lib/csv/parse";
import {
  RozetkaFormatError,
  buildGoods,
  goodsToCsv,
  parseGoodsIds,
  readAttributes,
} from "@/lib/rozetka/goods";

test("parseGoodsIds: список через кому з розширення", () => {
  assert.deepEqual(parseGoodsIds("610947845,610947809, 610947794"), {
    ids: ["610947845", "610947809", "610947794"],
    invalid: [],
    duplicates: 0,
  });
});

test("parseGoodsIds: переноси рядків, крапка з комою, повтори й сміття", () => {
  const result = parseGoodsIds("1\n2;3 , 2,,abc, 4x\r\n1\t5 ");
  assert.deepEqual(result.ids, ["1", "2", "3", "5"]);
  assert.deepEqual(result.invalid, ["abc", "4x"]);
  assert.equal(result.duplicates, 2);
});

test("parseGoodsIds: порожній текст", () => {
  assert.deepEqual(parseGoodsIds("  ,\n "), { ids: [], invalid: [], duplicates: 0 });
});

// Скорочені справжні відповіді API сайту (товар 610947494).
const mainRu = {
  data: {
    id: 610947494,
    title: "Лонгслив женский синий L,XL HDSYR_1049",
    price: 459,
    category_id: 4637671,
    brand: "Metryvia",
    article: "",
    last_category: { id: 4637671, title: "Женские лонгсливы" },
    images: [
      { original: { url: "https://content2.rozetka.com.ua/goods/images/original/1.jpg" } },
      { original: { url: "https://content.rozetka.com.ua/goods/images/original/2.jpg" } },
    ],
  },
  success: true,
};
const mainUa = {
  data: { ...mainRu.data, title: "Лонгслів жіночий синій L,XL HDSYR_1049" },
  success: true,
};
const characteristics = {
  data: [
    {
      options: [
        { id: 131496, title: "Размер", values: [{ title: "L" }, { title: "XL" }] },
        { id: 131559, title: "Цвет", values: [{ title: "Синий" }] },
        { id: 20769, title: "Гарантия", values: [] },
      ],
    },
  ],
  success: true,
};

test("buildGoods: поля з відповідей сайту", () => {
  const goods = buildGoods("610947494", mainRu, mainUa, characteristics);
  assert.equal(goods.title, "Лонгслив женский синий L,XL HDSYR_1049");
  assert.equal(goods.titleUk, "Лонгслів жіночий синій L,XL HDSYR_1049");
  assert.equal(goods.categoryId, "4637671");
  assert.equal(goods.categoryTitle, "Женские лонгсливы");
  assert.equal(goods.brand, "Metryvia");
  assert.equal(goods.price, "459");
  assert.equal(goods.imageUrls.length, 2);
  // Характеристика без значень відкидається.
  assert.deepEqual(
    goods.attributes.map((attribute) => attribute.title),
    ["Размер", "Цвет"],
  );
});

test("buildGoods: інший формат відповіді — помилка формату", () => {
  assert.throws(
    () => buildGoods("1", { success: false }, mainUa, characteristics),
    RozetkaFormatError,
  );
  assert.throws(() => readAttributes({ data: {} }), RozetkaFormatError);
});

test("goodsToCsv: звичайний імпорт читає товар як із вивантаження", () => {
  const first = buildGoods("610947494", mainRu, mainUa, characteristics);
  const second = buildGoods(
    "610947495",
    {
      data: {
        ...mainRu.data,
        title: "Костюм 'Hugo' 48",
        images: [],
      },
    },
    mainUa,
    {
      data: [
        { options: [{ id: 131497, title: "Рост", values: [{ title: "110-116" }] }] },
      ],
    },
  );

  const { products, skippedRows } = parseCsv(goodsToCsv([first, second]));
  assert.equal(skippedRows, 0);
  assert.equal(products.length, 2);

  const [a, b] = products;
  assert.equal(a.goodsId, "610947494");
  assert.equal(a.goodsTitle, "Лонгслив женский синий L,XL HDSYR_1049");
  assert.equal(a.goodsTitleUk, "Лонгслів жіночий синій L,XL HDSYR_1049");
  assert.equal(a.categoryId, "4637671");
  assert.equal(a.categoryTitle, "Женские лонгсливы");
  assert.equal(a.producersTitle, "Metryvia");
  assert.equal(a.goodsPrice, "459");
  assert.equal(a.size, "L,XL");
  assert.equal(a.color, "Синий");
  assert.equal(a.height, null);
  assert.deepEqual(a.imageUrls, [
    "https://content2.rozetka.com.ua/goods/images/original/1.jpg",
    "https://content.rozetka.com.ua/goods/images/original/2.jpg",
  ]);
  assert.equal(a.gomerSyncSourceId, "");

  assert.equal(b.goodsTitle, "Костюм 'Hugo' 48");
  assert.equal(b.gomerSyncSourceId, "");
  assert.equal(b.height, "110-116");
  assert.equal(b.size, null);
  assert.deepEqual(b.imageUrls, []);
});

test("goodsToCsv: джерело Gomer з розширення потрапляє в усі товари", () => {
  const goods = buildGoods("610947494", mainRu, mainUa, characteristics);
  const { products } = parseCsv(goodsToCsv([goods], { sourceId: "6457" }));
  assert.equal(products[0].gomerSyncSourceId, "6457");
  assert.equal(products[0].size, "L,XL");
  assert.equal(products[0].color, "Синий");
});
