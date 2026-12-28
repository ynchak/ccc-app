import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyCommonCodes,
  keepCommonCodes,
  stripCodeSizes,
} from "@/lib/cleanup/common-code";
import type { Group, Product } from "@/lib/types";

const SUIT =
  "Жіночий теплий домашній костюм із махри з капюшоном (кофта + штани) Uaclothes";
const JACKET = "Жіночий подовжений жакет на запах з камінцями Nenka";

const suitTitles = ["L", "M", "XL"].flatMap((size, s) =>
  ["Бежевий", "Коричневий", "Чорний", "Графітовий"].map(
    (color, c) =>
      `${SUIT} ${size} ${color} like20672 (like4022${c}-2067${c + 1}135${s + 2})`,
  ),
);
const jacketTitles = ["Чорний", "Серый"].flatMap((color, c) =>
  ["S", "M", "L", "XL"].map(
    (size, s) =>
      `${JACKET} ${42 + s * 2} ${color} nenka3903-c0${c + 1} (nenka3797-${size})`,
  ),
);

test("код варианта в скобках без общей части удаляется", () => {
  assert.equal(
    keepCommonCodes(`${SUIT} like20672 (like40223-206741352)`, suitTitles),
    `${SUIT} like20672`,
  );
});

test("от кода остаётся общая часть, скобки сохраняются", () => {
  const expected = `${JACKET} nenka3903 (nenka3797)`;
  for (const title of [
    `${JACKET} nenka3903-c01 (nenka3797-S)`,
    `${JACKET} nenka3903-c01 (nenka3797)`,
    expected,
  ]) {
    assert.equal(keepCommonCodes(title, jacketTitles), expected);
  }
});

test("общий код и группа из одного товара не меняются", () => {
  const title = "Костюм abc-12-S";
  assert.equal(keepCommonCodes(title, ["Костюм abc-12-S"]), title);
  assert.equal(
    keepCommonCodes("Костюм abc-12", ["Костюм S abc-12", "Костюм M abc-12"]),
    "Костюм abc-12",
  );
});

test("код остаётся, если у какого-то товара сравнивать не с чем", () => {
  const title = "Костюм Nike (abc123-1)";
  assert.equal(
    keepCommonCodes(title, [title, "Костюм Nike 42", "Костюм Nike (abc123-2)"]),
    title,
  );
  // Размер в скобках — не артикул.
  assert.equal(keepCommonCodes(title, [title, "Костюм Nike 50 (XL)"]), title);
});

test("размер, приклеенный к коду, отрезается; подпись без кода удаляется", () => {
  assert.equal(
    keepCommonCodes("Сукня HDSYR839S", ["Сукня HDSYR839S", "Сукня HDSYR839M"]),
    "Сукня HDSYR839",
  );
  assert.equal(
    keepCommonCodes("Сукня Issa is555 (арт. 1234567)", [
      "Сукня Issa is555 (арт. 1234567)",
      "Сукня Issa is555 (арт. 7654321)",
    ]),
    "Сукня Issa is555",
  );
});

test("единственный номер, растущий от товара к товару, остаётся от первого", () => {
  for (const code of [
    (n: number) => `like${20671 + n}`,
    (n: number) => `(like${20671 + n * 5})`,
    (n: number) => `${1234566 + n}`,
    (n: number) => `(${1000 + n})`,
    (n: number) => `(арт. ${1234566 + n})`,
    // «2в1» общий, но модель по нему не узнать.
    (n: number) => `2в1 ${1234566 + n}`,
  ]) {
    const titles = [1, 2, 3].map((n) => `Сукня Issa ${code(n)}`);
    assert.equal(keepCommonCodes(titles[0], titles), titles[0]);
  }
  // Порядковый номер отделён от общего артикула — удаляется.
  const titles = [1, 2, 3].map((n) => `Сукня nenka3903-${n} (${1000 + n})`);
  assert.equal(keepCommonCodes(titles[0], titles), "Сукня nenka3903");
});

test("короткие числа и размеры в названии не трогаем", () => {
  for (const [title, other] of [
    ["Костюм 497", "Костюм 498"],
    ["Костюм 4XL/5XL", "Костюм 2XL/3XL"],
    ["Костюм 110-116", "Костюм 122-128"],
  ]) {
    assert.equal(keepCommonCodes(title, [title, other]), title);
  }
});

test("название из одного кода не остаётся пустым", () => {
  assert.equal(keepCommonCodes("ab123", ["ab123", "ab456"]), "ab123");
});

function fixture(titles: string[][], groupTitles: string[]) {
  const products = new Map<number, Product>();
  const groups = new Map<number, Group>();
  titles.forEach((list, index) => {
    const productIds = list.map((goodsTitle) => {
      const id = products.size + 1;
      products.set(id, { id, goodsTitle, order: id } as Product);
      return id;
    });
    const title = groupTitles[index];
    groups.set(index + 1, {
      id: index + 1,
      number: index + 1,
      title,
      titleKey: title.toLowerCase(),
      titleSource: "llm",
      categoryId: "1",
      productIds,
    } as Group);
  });
  return { products, groups };
}

test("разные группы не получают одинаковое название", () => {
  const { products, groups } = fixture(
    [
      ["Костюм k500 (ab123)", "Костюм k500 (ab456)"],
      ["Костюм k500 (xy123)", "Костюм k500 (xy456)"],
      ["Жакет k500 (q111)", "Жакет k500 (w222)"],
    ],
    ["Костюм k500 (ab123)", "Костюм k500 (xy123)", "Жакет k500 (q111)"],
  );
  assert.equal(applyCommonCodes(groups, products), 1);
  assert.deepEqual(
    [...groups.values()].map((group) => group.title),
    ["Костюм k500 (ab123)", "Костюм k500 (xy123)", "Жакет k500"],
  );
  assert.equal(groups.get(3)?.titleKey, "жакет k500");
});

test("название, заданное вручную, не меняется", () => {
  const { products, groups } = fixture([jacketTitles], [jacketTitles[0]]);
  groups.set(1, { ...groups.get(1)!, titleSource: "manual" });
  assert.equal(applyCommonCodes(groups, products), 0);
});

test("размер в конце кода убирается без сравнения с другими товарами", () => {
  const cases: Array<[string, Array<[string, string | null]>, string]> = [
    // Один товар: с полем размера, без него и с размером в самом названии.
    ["Костюм abc-12-S", [["Костюм abc-12-S", "S"]], "Костюм abc-12"],
    ["Костюм abc-12-S", [["Костюм abc-12-S", null]], "Костюм abc-12"],
    ["Костюм abc-12-XXL", [["Костюм 2XL abc-12-XXL", null]], "Костюм abc-12"],
    ["Костюм abc-12-S/M", [["Костюм abc-12-S/M", "S/M"]], "Костюм abc-12"],
    ["Жакет (nk3797-S)", [["Жакет 42 (nk3797-S)", "42"]], "Жакет (nk3797)"],
    ["Жакет nk3797-42", [["Жакет nk3797-42", "42"]], "Жакет nk3797"],
    ["Сукня HD839S", [["Сукня HD839S", "S"]], "Сукня HD839"],
    // Один размер, разные цвета.
    [
      "Костюм abc-12-S",
      [["Костюм S Чорний abc-12-S", "S"], ["Костюм S Білий abc-12-S", "S"]],
      "Костюм abc-12",
    ],
    // Растущий номер первого товара.
    [
      "Костюм like20672-S",
      [["Костюм like20672-S", "S"], ["Костюм like20673-M", "M"]],
      "Костюм like20672",
    ],
    // Не размер: код общий для разных размеров, другой размер, номер.
    [
      "Костюм abc-12-S",
      [["Костюм S abc-12-S", "S"], ["Костюм M abc-12-S", "M"]],
      "Костюм abc-12-S",
    ],
    ["Костюм abc-12-S", [["Костюм abc-12-S", "XL"]], "Костюм abc-12-S"],
    ["Костюм abc-12-46", [["Костюм abc-12-46", "42"]], "Костюм abc-12-46"],
    ["Сукня HD839S", [["Сукня HD839S", null]], "Сукня HD839S"],
  ];
  for (const [title, products, expected] of cases) {
    assert.equal(
      stripCodeSizes(
        title,
        products.map(([goodsTitle, size]) => ({ goodsTitle, size })),
      ),
      expected,
    );
  }
});

test("группа из одного товара: размер уходит из названия группы", () => {
  const { products, groups } = fixture([["Костюм abc-12-S"]], ["Костюм abc-12-S"]);
  assert.equal(applyCommonCodes(groups, products), 1);
  assert.equal(groups.get(1)?.title, "Костюм abc-12");
});
