"use client";

import writeXlsxFile from "write-excel-file/browser";

import {
  buildExportFiles,
  toSheetData,
  type ExportSource,
  type XlsxFileSpec,
} from "@/lib/export/xlsx-files";
import type { Product } from "@/lib/types";

function writeFile(file: XlsxFileSpec) {
  return writeXlsxFile(toSheetData(file), {
    sheet: file.sheet,
    columns: file.columns.map(({ width }) => ({ width })),
  });
}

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
    await writeFile(file).toFile(file.fileName);
    count += file.rows.length;
  }
  return count;
}

/** Те же файлы экспорта, но в памяти — для передачи в Krusty. */
export async function buildExportBlobs(
  products: Product[],
  fileName: string,
  source: ExportSource,
): Promise<{ fileName: string; blob: Blob }[]> {
  const result: { fileName: string; blob: Blob }[] = [];
  for (const file of buildExportFiles(products, fileName, source)) {
    result.push({
      fileName: file.fileName,
      blob: await writeFile(file).toBlob(),
    });
  }
  return result;
}
