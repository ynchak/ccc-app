import assert from "node:assert/strict";
import { test } from "node:test";

import {
  bridgeMessage,
  parseExtensionImport,
  parseKrustyResult,
  readExtensionMessage,
} from "@/lib/extension-bridge";
import { MAX_ROZETKA_IDS } from "@/lib/rozetka/goods";

test("readExtensionMessage: лише наш канал і лише від розширення", () => {
  const message = {
    channel: "akin",
    from: "extension",
    version: 1,
    type: "import-ids",
    requestId: "r1",
    payload: { ids: ["1"] },
  };
  assert.equal(readExtensionMessage(message)?.type, "import-ids");
  assert.equal(readExtensionMessage(message)?.requestId, "r1");
  // Власні відповіді сторінки, чужі канали й сміття ігноруються.
  assert.equal(readExtensionMessage(bridgeMessage("ready")), null);
  assert.equal(readExtensionMessage({ ...message, channel: "other" }), null);
  assert.equal(readExtensionMessage({ ...message, type: 5 }), null);
  assert.equal(readExtensionMessage("import-ids"), null);
  assert.equal(readExtensionMessage(null), null);
});

test("parseExtensionImport: ID, заявка й джерело зі сторінки Gomer", () => {
  const result = parseExtensionImport({
    ids: ["646495394", 646495400, "646495394", "abc"],
    taskId: "123456",
    sourceId: 6457,
    seller: "  Allegro  ",
  });
  assert.deepEqual(result, {
    ok: true,
    value: {
      ids: ["646495394", "646495400"],
      taskId: "123456",
      sourceId: "6457",
      seller: "Allegro",
    },
  });
});

test("parseExtensionImport: некоректні заявка, джерело чи продавець просто не передаються", () => {
  for (const seller of ["   ", 5, null]) {
    const result = parseExtensionImport({
      ids: ["1"],
      taskId: "12a",
      sourceId: -1,
      seller,
    });
    assert.deepEqual(result, {
      ok: true,
      value: { ids: ["1"], taskId: undefined, sourceId: undefined, seller: undefined },
    });
  }
});

test("parseExtensionImport: помилки", () => {
  assert.equal(parseExtensionImport(null).ok, false);
  assert.equal(parseExtensionImport({ ids: "1,2" }).ok, false);
  assert.equal(parseExtensionImport({ ids: ["x"] }).ok, false);
  const tooMany = parseExtensionImport({
    ids: Array.from({ length: MAX_ROZETKA_IDS + 1 }, (_, index) => String(index + 1)),
  });
  assert.deepEqual(tooMany, {
    ok: false,
    error: `Не більше ${MAX_ROZETKA_IDS} ID за раз, зараз ${MAX_ROZETKA_IDS + 1}`,
  });
});

test("відповідь розширення про Krusty", () => {
  assert.deepEqual(parseKrustyResult({ ok: true }), { ok: true });
  assert.deepEqual(
    parseKrustyResult({ ok: false, error: "Немає поля «Флоу»" }),
    { ok: false, error: "Немає поля «Флоу»" },
  );
  assert.equal(parseKrustyResult(undefined).ok, false);
});
