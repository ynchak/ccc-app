import type { SheetData } from "write-excel-file/universal";

import { buildChangeExportRows } from "@/lib/export/change-rows";
import { buildExportRows } from "@/lib/export/rows";
import { stripTableFileExtension } from "@/lib/file-name";
import type {
  CategoryCluster,
  DatasetFlow,
  Group,
  Product,
} from "@/lib/types";

/**
 * Описание одного XLSX-файла экспорта. Формат — контракт с внешней
 * системой группировки: имена файлов, листов, заголовки и порядок колонок
 * менять только по согласованию. Зафиксирован тестом `xlsx-format`.
 */
export interface XlsxFileSpec {
  fileName: string;
  sheet: string;
  columns: { header: string; width: number }[];
  /** Значения ячеек по строкам, в порядке `columns`. */
  rows: string[][];
}

export interface ExportSource {
  flow: DatasetFlow;
  /**
   * Файл для Krusty: только `id` и `Группа`. Название и категория в
   * скачиваемом файле нужны человеку для проверки, Krusty их не читает.
   */
  forKrusty?: boolean;
  clusters?: CategoryCluster[];
  groups?: Group[];
  productToGroup?: Map<number, number>;
}

/**
 * Файлы экспорта для режима.
 *
 * `flow: "grouping"` — обычная Группировка: один файл `<имя>.xlsx` со
 * столбцами `id`, `Название`, `Категория`, `Группа` (для Krusty — только
 * `id` и `Группа`).
 *
 * `flow: "categories"` — режим Категории или Группировка, собранная из
 * файла категорий: `-categories.xlsx` (товары с изменённой категорией) и
 * `-changes.xlsx` (изменённые название, цвет или группа). Пустые файлы не
 * создаются.
 */
export function buildExportFiles(
  products: Product[],
  fileName: string,
  source: ExportSource,
): XlsxFileSpec[] {
  const baseName = stripTableFileExtension(fileName);

  if (source.flow === "grouping") {
    const rows = buildExportRows(
      products,
      source.groups ?? [],
      source.productToGroup ?? new Map(),
    );
    if (rows.length === 0) return [];
    if (source.forKrusty) {
      return [
        {
          fileName: `${baseName}.xlsx`,
          sheet: "Группы",
          columns: [
            { header: "id", width: 16 },
            { header: "Группа", width: 64 },
          ],
          rows: rows.map((row) => [row.id, row.groupTitle]),
        },
      ];
    }
    return [
      {
        fileName: `${baseName}.xlsx`,
        sheet: "Группы",
        columns: [
          { header: "id", width: 16 },
          { header: "Название", width: 64 },
          { header: "Категория", width: 28 },
          { header: "Группа", width: 64 },
        ],
        rows: rows.map((row) => [
          row.id,
          row.goodsTitle,
          row.categoryTitle,
          row.groupTitle,
        ]),
      },
    ];
  }

  const { categoryRows, changeRows } = buildChangeExportRows(products, source);
  const files: XlsxFileSpec[] = [];

  if (categoryRows.length > 0) {
    files.push({
      fileName: `${baseName}-categories.xlsx`,
      sheet: "Категории",
      columns: [
        { header: "id", width: 16 },
        { header: "Категория", width: 32 },
        { header: "Категория ID", width: 18 },
      ],
      rows: categoryRows.map((row) => [
        row.id,
        row.categoryNew,
        row.categoryIdNew,
      ]),
    });
  }

  if (changeRows.length > 0) {
    files.push({
      fileName: `${baseName}-changes.xlsx`,
      sheet: "Изменения",
      columns: [
        { header: "id", width: 16 },
        { header: "Название (was)", width: 42 },
        { header: "Название", width: 42 },
        { header: "Название (UA) (was)", width: 42 },
        { header: "Название (UA)", width: 42 },
        { header: "Цвет (was)", width: 24 },
        { header: "Цвет", width: 24 },
        { header: "Группа", width: 42 },
      ],
      rows: changeRows.map((row) => [
        row.id,
        row.titleWas,
        row.titleNew,
        row.titleUkWas,
        row.titleUkNew,
        row.colorWas ?? "",
        row.colorNew ?? "",
        row.groupNew,
      ]),
    });
  }

  return files;
}

const border = {
  borderStyle: "thin" as const,
  borderColor: "#DDDDDD",
};

/** Ячейки листа с оформлением: жирный заголовок с фоном, тонкие рамки. */
export function toSheetData(file: XlsxFileSpec): SheetData {
  return [
    file.columns.map((column) => ({
      value: column.header,
      fontWeight: "bold" as const,
      backgroundColor: "#F4F4F5",
      align: "center" as const,
      ...border,
    })),
    ...file.rows.map((row) => row.map((value) => ({ value, ...border }))),
  ];
}
