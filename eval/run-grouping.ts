/**
 * Проверка группировки на реальных файлах с правильной разбивкой.
 *
 * Случай — пара файлов в eval/data/grouping/ (папка не в git, как и все CSV):
 *   <имя>.csv       — файл как есть, из Gomer или выгрузки;
 *   <имя>.gold.csv  — правильная разбивка: goods_id,group. В group любая
 *                     метка; товары с одной меткой — одна модель. Остальные
 *                     колонки шаблона только для удобства разметки.
 *
 * Разметку делает человек, а не код и не модель: иначе проверка подгоняет
 * ответ сама под себя.
 *
 * Прогоняются шаги без LLM, тем же кодом, что в приложении:
 *   1. импорт: фото + одинаковые названия (groupCsvText);
 *   2. слияние по одинаковому артикулу (mergeGroupsByArticleCode).
 * Чистка названий и Jev требуют LLM и пока не проверяются.
 *
 * Запуск:
 *   npx tsx eval/run-grouping.ts               — все случаи
 *   npx tsx eval/run-grouping.ts input         — один случай
 *   npx tsx eval/run-grouping.ts --template input
 *       — создать input.gold.csv с пустой колонкой group для разметки
 *
 * Код выхода 1, если где-то склеены разные модели: такую ошибку в
 * интерфейсе легко не заметить. Разбитая модель видна сразу, поэтому она
 * только в отчёте.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import Papa from "papaparse";

import { groupCsvText } from "@/lib/csv/group";
import { mergeGroupsByArticleCode } from "@/lib/jev/code-merge";
import type { Group, Product } from "@/lib/types";

const CASES_DIR = path.join(__dirname, "data", "grouping");

/** Разбивка: id товара (индекс строки) → id группы. */
type Partition = Map<number, string>;

interface Stage {
  name: string;
  partition: Partition;
  groups: number;
}

interface LoadedCase {
  name: string;
  products: Product[];
  stages: Stage[];
}

function loadCase(name: string): LoadedCase {
  const text = readFileSync(path.join(CASES_DIR, `${name}.csv`), "utf8");
  const parsed = groupCsvText(text);
  const products: Product[] = parsed.products.map((product, index) => ({
    ...product,
    id: index,
    datasetId: 1,
  }));
  const productMap = new Map(products.map((product) => [product.id, product]));

  let groups = new Map<number, Group>(
    parsed.groups.map((group, index) => [
      index,
      {
        id: index,
        datasetId: 1,
        number: index + 1,
        title: group.title,
        titleRaw: group.titleRaw,
        titleKey: group.titleKey,
        titleSource: "derived",
        categoryId: group.categoryId,
        categoryTitle: group.categoryTitle,
        productIds: [...group.memberIndexes],
        order: index,
      },
    ]),
  );

  const stages: Stage[] = [];
  const snapshot = (stageName: string) => {
    const partition: Partition = new Map();
    for (const group of groups.values()) {
      for (const id of group.productIds) partition.set(id, String(group.id));
    }
    stages.push({ name: stageName, partition, groups: groups.size });
  };

  snapshot("імпорт");
  groups = mergeGroupsByArticleCode(groups, productMap).groups;
  snapshot("артикул");

  return { name, products, stages };
}

function readGold(name: string, products: Product[]): Partition {
  const file = path.join(CASES_DIR, `${name}.gold.csv`);
  const rows = Papa.parse<Record<string, string>>(readFileSync(file, "utf8"), {
    header: true,
    skipEmptyLines: true,
  }).data;
  const labelByGoodsId = new Map<string, string>();
  for (const row of rows) {
    const goodsId = row.goods_id?.trim();
    const label = row.group?.trim();
    if (goodsId && label) labelByGoodsId.set(goodsId, label);
  }

  const gold: Partition = new Map();
  const missing: string[] = [];
  for (const product of products) {
    const label = labelByGoodsId.get(product.goodsId);
    if (label) gold.set(product.id, label);
    else missing.push(product.goodsId);
  }
  if (missing.length > 0) {
    throw new Error(
      `${name}.gold.csv: немає group для ${missing.length} товарів (${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ", …" : ""})`,
    );
  }
  return gold;
}

function writeTemplate(name: string): void {
  const file = path.join(CASES_DIR, `${name}.gold.csv`);
  if (existsSync(file)) {
    throw new Error(`${file} вже є — не перезаписую`);
  }
  const { products } = groupCsvText(
    readFileSync(path.join(CASES_DIR, `${name}.csv`), "utf8"),
  );
  const rows = [...products]
    .sort((a, b) => a.goodsTitle.localeCompare(b.goodsTitle, "uk"))
    .map((product) => ({
      goods_id: product.goodsId,
      group: "",
      goods_title: product.goodsTitle,
      goods_article: product.goodsArticle,
      color: product.color ?? "",
      size: product.size ?? "",
    }));
  writeFileSync(file, Papa.unparse(rows) + "\n");
  console.log(`Створено ${file}: заповніть колонку group.`);
}

/** Пары товаров в одной группе. */
function pairs(partition: Partition): Set<string> {
  const members = new Map<string, number[]>();
  for (const [id, label] of partition) {
    const list = members.get(label);
    if (list) list.push(id);
    else members.set(label, [id]);
  }
  const result = new Set<string>();
  for (const ids of members.values()) {
    ids.sort((a, b) => a - b);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) result.add(`${ids[i]}:${ids[j]}`);
    }
  }
  return result;
}

function invert(partition: Partition): Map<string, number[]> {
  const result = new Map<string, number[]>();
  for (const [id, label] of partition) {
    const list = result.get(label);
    if (list) list.push(id);
    else result.set(label, [id]);
  }
  return result;
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/** Возвращает число групп, где склеены разные модели. */
function report(loaded: LoadedCase, gold: Partition): number {
  const goldPairs = pairs(gold);
  const goldGroups = invert(gold).size;
  console.log(
    `\n=== ${loaded.name}: ${loaded.products.length} товарів, правильно ${goldGroups} груп`,
  );

  for (const stage of loaded.stages) {
    const predicted = pairs(stage.partition);
    let common = 0;
    for (const pair of predicted) if (goldPairs.has(pair)) common++;
    const precision = predicted.size === 0 ? 1 : common / predicted.size;
    const recall = goldPairs.size === 0 ? 1 : common / goldPairs.size;
    console.log(
      `  ${stage.name.padEnd(8)} груп ${String(stage.groups).padStart(4)}  ` +
        `точність пар ${percent(precision).padStart(6)}  повнота пар ${percent(recall).padStart(6)}`,
    );
  }

  const final = loaded.stages[loaded.stages.length - 1].partition;
  const describe = (id: number) => {
    const product = loaded.products[id];
    return `${product.goodsId} ${product.goodsArticle || "—"} | ${product.goodsTitle}`;
  };

  let wrongMerges = 0;
  for (const ids of invert(final).values()) {
    const models = new Map<string, number[]>();
    for (const id of ids) {
      const label = gold.get(id)!;
      const list = models.get(label);
      if (list) list.push(id);
      else models.set(label, [id]);
    }
    if (models.size < 2) continue;
    wrongMerges++;
    console.log(`  ✗ склеєно ${models.size} моделей в одну групу:`);
    for (const [label, members] of models) {
      console.log(`      [${label}] ${members.length} шт., напр. ${describe(members[0])}`);
    }
  }

  for (const [label, ids] of invert(gold)) {
    const parts = new Set(ids.map((id) => final.get(id)));
    if (parts.size < 2) continue;
    console.log(`  · модель [${label}] розбита на ${parts.size} групи`);
  }

  return wrongMerges;
}

function main(): void {
  const args = process.argv.slice(2);
  if (args[0] === "--template") {
    if (!args[1]) throw new Error("Вкажіть ім’я випадку: --template <ім’я>");
    writeTemplate(args[1]);
    return;
  }

  if (!existsSync(CASES_DIR)) {
    throw new Error(`Немає папки ${CASES_DIR}`);
  }
  const names =
    args.length > 0
      ? args
      : readdirSync(CASES_DIR)
          .filter((file) => file.endsWith(".gold.csv"))
          .map((file) => file.slice(0, -".gold.csv".length))
          .sort();
  if (names.length === 0) {
    throw new Error(`У ${CASES_DIR} немає жодного <ім’я>.gold.csv`);
  }

  let wrongMerges = 0;
  for (const name of names) {
    const loaded = loadCase(name);
    wrongMerges += report(loaded, readGold(name, loaded.products));
  }
  console.log(
    wrongMerges > 0
      ? `\nСклеєних різних моделей: ${wrongMerges}`
      : "\nСклеєних різних моделей немає.",
  );
  if (wrongMerges > 0) process.exitCode = 1;
}

main();
