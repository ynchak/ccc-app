import assert from "node:assert/strict";
import { test } from "node:test";

import { applyCleanedTitles, mergeIdenticalTitles } from "@/lib/cleanup/apply";
import { runJevStage } from "@/lib/cleanup/jev";
import { cleanupCandidates } from "@/lib/cleanup/titles";
import type { CleanTitleResult } from "@/lib/llm/title-cleanup";
import type { Group, Product } from "@/lib/types";

function product(id: number, overrides: Partial<Product> = {}): Product {
  return {
    id,
    datasetId: 1,
    order: id,
    goodsId: String(id),
    goodsTitle: `Товар ${id}`,
    goodsArticle: `art-${id}`,
    producersTitle: "ISSA PLUS",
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
  };
}

function group(id: number, productIds: number[], overrides: Partial<Group> = {}): Group {
  return {
    id,
    datasetId: 1,
    number: id,
    title: `Группа ${id}`,
    titleRaw: `Группа ${id}`,
    titleKey: `группа ${id}`,
    titleSource: "derived",
    categoryId: "cat-1",
    categoryTitle: "Пальто",
    productIds,
    order: id,
    ...overrides,
  };
}

function result(id: number, title: string): [string, CleanTitleResult] {
  return [
    String(id),
    { id: String(id), title, originalTitle: "", removed: [], confidence: 1 },
  ];
}

test("очистка: ручные и пустые группы не отправляются в LLM", () => {
  const candidates = cleanupCandidates([
    group(1, [1]),
    group(2, [2], { titleSource: "manual" }),
    group(3, [3], { manual: true }),
    group(4, [4], { title: "  " }),
  ]);
  assert.deepEqual(candidates.map((item) => item.id), [1]);
});

test("очистка: новые названия подставляются, одинаковые сливаются в меньший номер", () => {
  const products = new Map([1, 2, 3, 4].map((id) => [id, product(id)]));
  const groups = new Map<number, Group>([
    [1, group(1, [3])],
    [2, group(2, [1, 2])],
    [3, group(3, [4], { categoryId: "cat-2" })],
  ]);
  const candidates = [...groups.values()];
  const results = new Map([
    result(1, "Пальто женское"),
    result(2, "пальто  женское"),
    result(3, "Пальто женское"),
  ]);

  const cleaned = applyCleanedTitles(groups, candidates, results);
  assert.equal(cleaned, 3);
  assert.equal(groups.get(1)?.titleSource, "llm");

  const merged = mergeIdenticalTitles(groups, products);
  // 1 и 2 совпали в одной категории, 3 — в другой и остаётся.
  assert.equal(merged, 1);
  assert.deepEqual([...groups.keys()].sort(), [1, 3]);
  assert.deepEqual(groups.get(1)?.productIds, [1, 2, 3], "товары в порядке файла");
});

test("очистка: пустой или тот же результат не меняет группу", () => {
  const groups = new Map<number, Group>([
    [1, group(1, [1], { title: "Пальто" })],
    [2, group(2, [2])],
  ]);
  const before = new Map(groups);
  const cleaned = applyCleanedTitles(
    groups,
    [...groups.values()],
    new Map([result(1, "Пальто"), result(2, "   ")]),
  );
  assert.equal(cleaned, 0);
  assert.equal(groups.get(1), before.get(1));
  assert.equal(groups.get(2), before.get(2));
});

function withFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(String(input), init)) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

/** Две группы с общим кодом модели — Jev получит одну пару. */
function jevFixture() {
  const products = new Map<number, Product>([
    [1, product(1, { goodsTitle: "Пальто женское ISSA PLUS 15946" })],
    [2, product(2, { goodsTitle: "Пальто-миди ISSA PLUS 15946" })],
  ]);
  const groups = new Map<number, Group>([
    [1, group(1, [1], { title: "Пальто женское ISSA PLUS 15946" })],
    [2, group(2, [2], { title: "Пальто-миди ISSA PLUS 15946" })],
  ]);
  return { products, groups };
}

const answer = { aId: "1", bId: "2", sameType: 1, sameModel: 1 };

test("Jev: не настроен — этап пропускается без запросов пар", async () => {
  const { products, groups } = jevFixture();
  let posts = 0;
  const restore = withFetch((_url, init) => {
    if (init?.method === "POST") posts++;
    return new Response(null, { status: 503 });
  });
  try {
    const cost = { usd: 0 };
    const stage = await runJevStage(groups, products, cost, {
      isCancelled: () => false,
    });
    assert.equal(stage.skipped, true);
    assert.equal(stage.decisions.length, 0);
    assert.equal(posts, 0);
  } finally {
    restore();
  }
});

test("Jev: пара без ответа уходит повторно, стоимость суммируется", async () => {
  const { products, groups } = jevFixture();
  let posts = 0;
  const restore = withFetch((_url, init) => {
    if ((init?.method ?? "GET") === "GET") {
      return Response.json({ configured: true, model: "jev" });
    }
    posts++;
    // Первый проход — пустой ответ, повторный — с решением.
    return Response.json({
      results: posts === 1 ? [] : [answer],
      usage: { cost: 0.01 },
    });
  });
  try {
    const cost = { usd: 0 };
    const progress: number[] = [];
    const stage = await runJevStage(groups, products, cost, {
      onProgress: (done) => progress.push(done),
      isCancelled: () => false,
    });
    assert.equal(stage.pairs, 1);
    assert.equal(posts, 2, "второй проход для пары без ответа");
    assert.equal(stage.answered, 1);
    assert.equal(stage.failed, false);
    assert.deepEqual(stage.decisions, [answer]);
    assert.ok(Math.abs(cost.usd - 0.02) < 1e-9);
    assert.equal(progress.at(-1), 1);
  } finally {
    restore();
  }
});

test("Jev: отмена после первого прохода — без повтора и без решений в работе", async () => {
  const { products, groups } = jevFixture();
  let posts = 0;
  const restore = withFetch((_url, init) => {
    if ((init?.method ?? "GET") === "GET") {
      return Response.json({ configured: true, model: "jev" });
    }
    posts++;
    return Response.json({ results: [], usage: { cost: 0 } });
  });
  try {
    const stage = await runJevStage(groups, products, { usd: 0 }, {
      isCancelled: () => true,
    });
    assert.equal(stage.cancelled, true);
    assert.equal(posts, 1);
  } finally {
    restore();
  }
});

test("Jev: 401 пробрасывается", async () => {
  const { products, groups } = jevFixture();
  const restore = withFetch((_url, init) =>
    (init?.method ?? "GET") === "GET"
      ? Response.json({ configured: true, model: "jev" })
      : new Response(JSON.stringify({ error: "x" }), { status: 401 }),
  );
  try {
    await assert.rejects(
      runJevStage(groups, products, { usd: 0 }, { isCancelled: () => false }),
    );
  } finally {
    restore();
  }
});
