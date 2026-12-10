/**
 * Товары с сайта Rozetka по ID: разбор вставленного списка, разбор
 * ответов API сайта и превращение в CSV того же вида, что выгрузка.
 * Дальше такой CSV идёт обычным импортом. План: docs/rozetka-import-plan.md.
 */

import Papa from "papaparse";

/** Больше ID за одну загрузку не принимаем. */
export const MAX_ROZETKA_IDS = 100;

/** Столько ID браузер отправляет серверу за один запрос (для прогресса). */
export const ROZETKA_IDS_PER_REQUEST = 10;

/** ID товара Rozetka: только цифры. */
const GOODS_ID = /^\d{1,12}$/;

export interface ParsedGoodsIds {
  /** ID без повторов, в порядке вставки. */
  ids: string[];
  /** Фрагменты, которые не похожи на ID. */
  invalid: string[];
  /** Сколько повторов убрано. */
  duplicates: number;
}

/**
 * Разбирает список из расширения: ID через запятую. Пробелы, переносы
 * строк и точки с запятой тоже считаются разделителями — на случай
 * вставки вручную или столбца из Excel.
 */
export function parseGoodsIds(text: string): ParsedGoodsIds {
  const ids: string[] = [];
  const seen = new Set<string>();
  const invalid: string[] = [];
  let duplicates = 0;

  for (const part of text.split(/[\s,;]+/)) {
    const value = part.trim();
    if (!value) continue;
    if (!GOODS_ID.test(value)) {
      invalid.push(value);
      continue;
    }
    if (seen.has(value)) {
      duplicates++;
      continue;
    }
    seen.add(value);
    ids.push(value);
  }

  return { ids, invalid, duplicates };
}

export function isGoodsId(value: unknown): value is string {
  return typeof value === "string" && GOODS_ID.test(value);
}

/** Характеристика товара: как колонка `Название;ID` в CSV. */
export interface RozetkaAttribute {
  id: number;
  title: string;
  values: string[];
}

/** Товар с сайта в том объёме, который нужен импорту. */
export interface RozetkaGoods {
  goodsId: string;
  /** Название RU (goods_title). */
  title: string;
  /** Название UA (goods_title_uk). */
  titleUk: string;
  categoryId: string;
  categoryTitle: string;
  brand: string;
  price: string;
  article: string;
  imageUrls: string[];
  attributes: RozetkaAttribute[];
}

/** Почему товар не получен. */
export type RozetkaFailure = "not_found" | "unavailable" | "format";

export interface RozetkaGoodsResponse {
  goods: RozetkaGoods[];
  failed: { goodsId: string; reason: RozetkaFailure }[];
}

/** Ответ сайта не того вида: формат API поменялся. */
export class RozetkaFormatError extends Error {}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/** `data` из ответа get-main. */
export function readMain(json: unknown): JsonRecord {
  const data = isRecord(json) ? json.data : undefined;
  if (!isRecord(data) || !text(data.title)) {
    throw new RozetkaFormatError("get-main: немає data.title");
  }
  return data;
}

/** Характеристики из ответа get-characteristic. */
export function readAttributes(json: unknown): RozetkaAttribute[] {
  const groups = isRecord(json) ? json.data : undefined;
  if (!Array.isArray(groups)) {
    throw new RozetkaFormatError("get-characteristic: немає data[]");
  }
  const attributes: RozetkaAttribute[] = [];
  for (const group of groups) {
    const options = isRecord(group) ? group.options : undefined;
    if (!Array.isArray(options)) continue;
    for (const option of options) {
      if (!isRecord(option)) continue;
      const id = typeof option.id === "number" ? option.id : NaN;
      const title = text(option.title);
      if (!Number.isFinite(id) || !title) continue;
      const values = Array.isArray(option.values)
        ? option.values
            .map((value) => (isRecord(value) ? text(value.title) : ""))
            .filter(Boolean)
        : [];
      if (values.length > 0) attributes.push({ id, title, values });
    }
  }
  return attributes;
}

function imageUrls(data: JsonRecord): string[] {
  if (!Array.isArray(data.images)) return [];
  return data.images
    .map((image) =>
      isRecord(image) && isRecord(image.original) ? text(image.original.url) : "",
    )
    .filter(Boolean);
}

/**
 * Собирает товар из трёх ответов: основные данные RU и UA и
 * характеристики (RU — как в выгрузке CSV).
 */
export function buildGoods(
  goodsId: string,
  mainRu: unknown,
  mainUa: unknown,
  characteristics: unknown,
): RozetkaGoods {
  const ru = readMain(mainRu);
  const ua = readMain(mainUa);
  const category = isRecord(ru.last_category) ? ru.last_category : {};
  return {
    goodsId,
    title: text(ru.title),
    titleUk: text(ua.title),
    categoryId: text(ru.category_id) || text(category.id),
    categoryTitle: text(category.title),
    brand: text(ru.brand),
    price: text(ru.price),
    article: text(ru.article),
    imageUrls: imageUrls(ru),
    attributes: readAttributes(characteristics),
  };
}

/** Фото в том же виде, что в выгрузке: python-список. */
function pythonList(values: string[]): string {
  return `[${values.map((value) => `'${value.replace(/'/g, "%27")}'`).join(", ")}]`;
}

const BASE_COLUMNS = [
  "goods_id",
  "goods_title",
  "goods_title_uk",
  "goods_category_id",
  "goods_category_title",
  "producers_title",
  "goods_price",
  "goods_article",
  "goods_images_url",
] as const;

/**
 * CSV в формате выгрузки: те же базовые колонки и характеристики как
 * `Название;ID` (ID атрибутов на сайте и в выгрузке одни и те же).
 * Несколько значений — через запятую, как в выгрузке («L,XL»).
 * `sourceId` — источник Gomer (на сайте его нет, приходит из расширения):
 * с ним у товаров работают ссылки в Gomer.
 */
export function goodsToCsv(
  goods: RozetkaGoods[],
  { sourceId }: { sourceId?: string } = {},
): string {
  const attributeColumns: string[] = [];
  const seen = new Set<string>();
  for (const item of goods) {
    for (const attribute of item.attributes) {
      const column = `${attribute.title};${attribute.id}`;
      if (seen.has(column)) continue;
      seen.add(column);
      attributeColumns.push(column);
    }
  }

  const source = sourceId?.trim();
  const fields = [
    ...BASE_COLUMNS,
    ...(source ? ["gomer_sync_source_id"] : []),
    ...attributeColumns,
  ];

  const rows = goods.map((item) => {
    const byColumn = new Map(
      item.attributes.map((attribute) => [
        `${attribute.title};${attribute.id}`,
        attribute.values.join(","),
      ]),
    );
    return [
      item.goodsId,
      item.title,
      item.titleUk,
      item.categoryId,
      item.categoryTitle,
      item.brand,
      item.price,
      item.article,
      pythonList(item.imageUrls),
      ...(source ? [source] : []),
      ...attributeColumns.map((column) => byColumn.get(column) ?? ""),
    ];
  });

  return Papa.unparse({ fields, data: rows });
}
