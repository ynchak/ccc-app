import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_CLEANUP_MODEL,
  cleanupRequestOptions,
} from "@/lib/llm/cleanup-models";

test("Inkling вызывается без рассуждения", () => {
  assert.equal(DEFAULT_CLEANUP_MODEL, "thinkingmachines/inkling-2-mini");
  assert.deepEqual(cleanupRequestOptions(DEFAULT_CLEANUP_MODEL), {
    reasoning: { enabled: false },
  });
});

test("Haiku и неизвестные модели — с настройками провайдера", () => {
  assert.deepEqual(cleanupRequestOptions("anthropic/claude-haiku-5.5"), {});
  assert.deepEqual(cleanupRequestOptions("some/new-model"), {});
});
