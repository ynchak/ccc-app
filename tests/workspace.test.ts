import assert from "node:assert/strict";
import { test } from "node:test";

import type { Dataset } from "@/lib/types";
import {
  buildWorkspaceEntries,
  entryForCategories,
  entryForGrouping,
} from "@/lib/workspace";

function dataset(partial: Partial<Dataset> & { id: number }): Dataset {
  return {
    name: `file-${partial.id}`,
    importedAt: partial.id,
    rowCount: 1,
    groupCount: 1,
    autoMergedCount: 0,
    columnMap: [],
    header: [],
    ...partial,
  };
}

test("общий список: работа из категорий — один пункт на оба шага", () => {
  const datasets = [
    dataset({ id: 1 }), // обычная группировка
    dataset({ id: 2, stage: "categories", flow: "categories" }), // без перехода
    dataset({ id: 3, stage: "categories", flow: "categories" }),
    dataset({ id: 4, stage: "grouping", flow: "categories", sourceDatasetId: 3 }),
    // Старая копия от прошлых переходов — показывается отдельным файлом.
    dataset({ id: 5, stage: "grouping", flow: "categories", sourceDatasetId: 3, importedAt: 0 }),
  ];

  const entries = buildWorkspaceEntries(datasets);
  assert.deepEqual(
    entries.map((entry) => entry.dataset.id),
    [3, 2, 1, 5],
  );

  const locked = entries.find((entry) => entry.dataset.id === 3);
  assert.equal(locked?.kind, "categories");
  assert.equal(locked?.locked, true);
  assert.equal(locked?.groupingId, 4);

  const open = entries.find((entry) => entry.dataset.id === 2);
  assert.equal(open?.locked, false);
  assert.equal(open?.groupingId, null);

  // Открытая группировка подсвечивает пункт своего файла категорий.
  assert.equal(entryForGrouping(entries, 4)?.dataset.id, 3);
  assert.equal(entryForGrouping(entries, 1)?.dataset.id, 1);
  assert.equal(entryForCategories(entries, 2)?.dataset.id, 2);
  assert.equal(entryForCategories(entries, 1), null);
});
