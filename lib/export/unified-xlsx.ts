"use client";

import writeXlsxFile from "write-excel-file/browser";

import {
  buildExportFiles,
  toSheetData,
  type ExportSource,
} from "@/lib/export/xlsx-files";
import type { Product } from "@/lib/types";

/**
 * Скачивает файлы экспорта для режима (см. `buildExportFiles`).
 * Возвращает суммарное количество записанных строк.
 */
export async function exportUnifiedXlsx(
  products: Product[],
  fileName: string,
  source: ExportSource,
): Promise<number> {
  let count = 0;
  for (const file of buildExportFiles(products, fileName, source)) {
    await writeXlsxFile(toSheetData(file), {
      sheet: file.sheet,
      columns: file.columns.map(({ width }) => ({ width })),
    }).toFile(file.fileName);
    count += file.rows.length;
  }
  return count;
}
