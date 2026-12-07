"use client";

import writeXlsxFile from "write-excel-file/browser";

import {
  buildChangeExportRows,
  type CategoryRow,
  type ChangeRow,
} from "@/lib/export/change-rows";
import { buildExportRows, type ExportRow } from "@/lib/export/rows";
import { stripTableFileExtension } from "@/lib/file-name";
import type {
  CategoryCluster,
  DatasetFlow,
  Group,
  Product,
} from "@/lib/types";

const border = {
  borderStyle: "thin" as const,
  borderColor: "#DDDDDD",
};

/** Колонка XLSX с общим оформлением заголовка и ячеек. */
function column<Row>(
  header: string,
  width: number,
  value: (row: Row) => string,
) {
  return {
    header: {
      value: header,
      fontWeight: "bold" as const,
      backgroundColor: "#F4F4F5",
      align: "center" as const,
      ...border,
    },
    width,
    cell: (row: Row) => ({ value: value(row), ...border }),
  };
}

/**
 * Единый экспорт для обоих режимов.
 *
 * `flow: "categories"` — режим Категории или Группировка, собранная из
 * файла категорий. Создаёт два файла:
 * 1. `-categories.xlsx` — только товары с изменённой категорией.
 * 2. `-changes.xlsx` — товары с изменённым названием, цветом или группой.
 *
 * `flow: "grouping"` — обычная Группировка. Создаёт один файл `.xlsx` со
 * столбцами `id`, `Название`, `Категория`, `Группа`.
 *
 * Возвращает суммарное количество записанных строк.
 */
export async function exportUnifiedXlsx(
  products: Product[],
  fileName: string,
  options: {
    flow: DatasetFlow;
    clusters?: CategoryCluster[];
    groups?: Group[];
    productToGroup?: Map<number, number>;
  },
): Promise<number> {
  const baseName = stripTableFileExtension(fileName);

  if (options.flow === "grouping") {
    const rows = buildExportRows(
      products,
      options.groups ?? [],
      options.productToGroup ?? new Map(),
    );
    if (rows.length === 0) return 0;
    await writeXlsxFile(rows, {
      sheet: "Группы",
      columns: [
        column<ExportRow>("id", 16, (row) => row.id),
        column<ExportRow>("Название", 64, (row) => row.goodsTitle),
        column<ExportRow>("Категория", 28, (row) => row.categoryTitle),
        column<ExportRow>("Группа", 64, (row) => row.groupTitle),
      ],
    }).toFile(`${baseName}.xlsx`);
    return rows.length;
  }

  const { categoryRows, changeRows } = buildChangeExportRows(products, options);
  let count = 0;

  if (categoryRows.length > 0) {
    await writeXlsxFile(categoryRows, {
      sheet: "Категории",
      columns: [
        column<CategoryRow>("id", 16, (row) => row.id),
        column<CategoryRow>("Категория", 32, (row) => row.categoryNew),
        column<CategoryRow>("Категория ID", 18, (row) => row.categoryIdNew),
      ],
    }).toFile(`${baseName}-categories.xlsx`);
    count += categoryRows.length;
  }

  if (changeRows.length > 0) {
    await writeXlsxFile(changeRows, {
      sheet: "Изменения",
      columns: [
        column<ChangeRow>("id", 16, (row) => row.id),
        column<ChangeRow>("Название (was)", 42, (row) => row.titleWas),
        column<ChangeRow>("Название", 42, (row) => row.titleNew),
        column<ChangeRow>("Название (UA) (was)", 42, (row) => row.titleUkWas),
        column<ChangeRow>("Название (UA)", 42, (row) => row.titleUkNew),
        column<ChangeRow>("Цвет (was)", 24, (row) => row.colorWas ?? ""),
        column<ChangeRow>("Цвет", 24, (row) => row.colorNew ?? ""),
        column<ChangeRow>("Группа", 42, (row) => row.groupNew),
      ],
    }).toFile(`${baseName}-changes.xlsx`);
    count += changeRows.length;
  }

  return count;
}
