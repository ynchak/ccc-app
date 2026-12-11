/**
 * Формат XLSX — контракт с внешней системой группировки, куда загружаются
 * файлы экспорта. Если тест упал после намеренного изменения формата,
 * обновляйте ожидания здесь только после согласования с этой системой.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { strFromU8, unzipSync } from "fflate";
import writeXlsxFile from "write-excel-file/node";

import { buildExportFiles, toSheetData, type XlsxFileSpec } from "@/lib/export/xlsx-files";
import type { CategoryCluster, Group, Product } from "@/lib/types";

/** Товар в том виде, в каком его создаёт импорт CSV: исходные значения заполнены. */
const product = (overrides: Partial<Product>): Product => {
  const base = rawProduct(overrides);
  return {
    ...base,
    goodsTitleUk: base.goodsTitleUk ?? base.goodsTitle,
    originalGoodsTitle: base.originalGoodsTitle ?? base.goodsTitle,
    originalGoodsTitleUk:
      base.originalGoodsTitleUk ?? base.goodsTitleUk ?? base.goodsTitle,
    originalColor:
      base.originalColor !== undefined ? base.originalColor : base.color,
  };
};

const rawProduct = (overrides: Partial<Product>): Product => ({
  id: 1,
  datasetId: 1,
  order: 0,
  goodsId: "100",
  goodsTitle: "Товар",
  goodsArticle: "",
  producersTitle: "",
  categoryId: "cat-1",
  categoryTitle: "Пальто",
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
});

const group = (overrides: Partial<Group>): Group => ({
  id: 10,
  datasetId: 1,
  number: 1,
  title: "Группа",
  titleRaw: "Группа",
  titleKey: "группа",
  titleSource: "derived",
  categoryId: "cat-1",
  categoryTitle: "Пальто",
  productIds: [],
  order: 0,
  ...overrides,
});

/** Разворачивает XLSX и возвращает имя листа и ячейки как текст. */
async function readXlsx(file: XlsxFileSpec) {
  const buffer = await writeXlsxFile(toSheetData(file), {
    sheet: file.sheet,
    columns: file.columns.map(({ width }) => ({ width })),
  }).toBuffer();
  const zip = unzipSync(new Uint8Array(buffer));
  const xml = (path: string) => {
    const entry = zip[path];
    assert.ok(entry, `нет ${path} в архиве`);
    return strFromU8(entry);
  };
  const decode = (text: string) =>
    text
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&");

  const sheetName = /<sheet [^>]*name="([^"]*)"/.exec(xml("xl/workbook.xml"))?.[1];

  const shared = zip["xl/sharedStrings.xml"]
    ? [...xml("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map(
        ([, si]) =>
          decode([...si.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")),
      )
    : [];

  const rows = [...xml("xl/worksheets/sheet1.xml").matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(
    ([, row]) => {
      const cells: string[] = [];
      for (const match of row.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = match[1];
        const body = match[2] ?? "";
        const ref = /r="([A-Z]+)\d+"/.exec(attrs)?.[1] ?? "A";
        const index =
          [...ref].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1;
        let value = "";
        if (/t="s"/.test(attrs)) {
          value = shared[Number(/<v>(\d+)<\/v>/.exec(body)?.[1])] ?? "";
        } else if (/t="inlineStr"/.test(attrs)) {
          value = decode(/<t[^>]*>([\s\S]*?)<\/t>/.exec(body)?.[1] ?? "");
        } else {
          value = decode(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "");
        }
        cells[index] = value;
      }
      return Array.from(cells, (cell) => cell ?? "");
    },
  );

  return { sheetName, rows };
}

test("XLSX Группировки: один файл, 4 колонки, строки по группам", async () => {
  const products = [
    product({ id: 1, order: 0, goodsId: "501", goodsTitle: "Пальто чорне 44" }),
    product({ id: 2, order: 1, goodsId: "502", goodsTitle: "Сукня <нова> & ко" }),
    product({ id: 3, order: 2, goodsId: "503", goodsTitle: "Пальто беж 46" }),
    product({ id: 4, order: 3, goodsId: "504", goodsTitle: "Без групи" }),
  ];
  const groups = [
    group({ id: 10, title: "Пальто жіноче", productIds: [1, 3] }),
    group({ id: 11, title: "Сукня", productIds: [2] }),
  ];
  const productToGroup = new Map([
    [1, 10],
    [3, 10],
    [2, 11],
  ]);

  const files = buildExportFiles(products, "catalog.csv", {
    flow: "grouping",
    groups,
    productToGroup,
  });
  assert.deepEqual(
    files.map((file) => [file.fileName, file.sheet]),
    [["catalog.xlsx", "Группы"]],
  );

  const xlsx = await readXlsx(files[0]);
  assert.equal(xlsx.sheetName, "Группы");
  assert.deepEqual(xlsx.rows, [
    ["id", "Название", "Категория", "Группа"],
    ["501", "Пальто чорне 44", "Пальто", "Пальто жіноче"],
    ["503", "Пальто беж 46", "Пальто", "Пальто жіноче"],
    ["502", "Сукня <нова> & ко", "Пальто", "Сукня"],
    ["504", "Без групи", "Пальто", ""],
  ]);

  const [krusty] = buildExportFiles(products, "catalog.csv", {
    flow: "grouping",
    forKrusty: true,
    groups,
    productToGroup,
  });
  assert.equal(krusty.fileName, "catalog.xlsx");
  const krustyXlsx = await readXlsx(krusty);
  assert.equal(krustyXlsx.sheetName, "Группы");
  assert.deepEqual(krustyXlsx.rows, [
    ["id", "Группа"],
    ["501", "Пальто жіноче"],
    ["503", "Пальто жіноче"],
    ["502", "Сукня"],
    ["504", ""],
  ]);
});

test("XLSX потока Категорий: файлы категорий и изменений", async () => {
  const products = [
    // Категория меняется решением по кластеру.
    product({
      id: 1,
      order: 0,
      goodsId: "601",
      goodsTitle: "Костюм",
      originalCategoryId: "cat-1",
      originalCategoryTitle: "Пальто",
    }),
    // Название и цвет изменены, группа есть.
    product({
      id: 2,
      order: 1,
      goodsId: "602",
      goodsTitle: "Сукня нова",
      originalGoodsTitle: "Сукня стара",
      goodsTitleUk: "Сукня UA",
      originalGoodsTitleUk: "Сукня UA",
      color: "синій",
      originalColor: "блакитний",
    }),
    // Ничего не изменилось и группы нет — в файлы не попадает.
    product({ id: 3, order: 2, goodsId: "603", goodsTitle: "Без змін" }),
  ];
  const clusters: CategoryCluster[] = [
    {
      id: 1,
      datasetId: 1,
      number: 1,
      title: "Костюми",
      order: 0,
      productIds: [1],
      targetCategoryId: "cat-9",
      targetCategoryTitle: "Костюми жіночі",
    } as CategoryCluster,
  ];
  const groups = [group({ id: 20, title: "Сукня жіноча", productIds: [2] })];

  const files = buildExportFiles(products, "catalog.xlsx", {
    flow: "categories",
    clusters,
    groups,
    productToGroup: new Map([[2, 20]]),
  });
  assert.deepEqual(
    files.map((file) => [file.fileName, file.sheet]),
    [
      ["catalog-categories.xlsx", "Категории"],
      ["catalog-changes.xlsx", "Изменения"],
    ],
  );

  const categories = await readXlsx(files[0]);
  assert.equal(categories.sheetName, "Категории");
  assert.deepEqual(categories.rows, [
    ["id", "Категория", "Категория ID"],
    ["601", "Костюми жіночі", "cat-9"],
  ]);

  const changes = await readXlsx(files[1]);
  assert.equal(changes.sheetName, "Изменения");
  assert.deepEqual(changes.rows, [
    [
      "id",
      "Название (was)",
      "Название",
      "Название (UA) (was)",
      "Название (UA)",
      "Цвет (was)",
      "Цвет",
      "Группа",
    ],
    ["602", "Сукня стара", "Сукня нова", "Сукня UA", "", "блакитний", "синій", "Сукня жіноча"],
  ]);
});

test("XLSX: без строк файлы не создаются", () => {
  assert.deepEqual(buildExportFiles([], "empty.csv", { flow: "grouping" }), []);
  assert.deepEqual(
    buildExportFiles([product({})], "empty.csv", { flow: "categories" }),
    [],
  );
});
