import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyModelResults,
  tokenizeTitle,
  type CleanTitleInput,
} from "@/lib/llm/title-cleanup";

const BASE = "Жакет на запах Nenka";
const HEADER =
  "goods_id,goods_title,goods_article,producers_title,goods_category_id,goods_category_title,goods_images_url";

/** Два цвета по два размера: по фото получаются две группы. */
function csv(prefix: string): string {
  const rows = ["Чорний", "Серый"].flatMap((color, c) =>
    ["S", "M"].map((size, s) =>
      [
        `${prefix}${c}${s}`,
        `${BASE} ${42 + s * 2} ${color} nenka3903-c0${c + 1} (nenka3797-${size})`,
        `${prefix}${c}${s}`,
        "Nenka",
        "1",
        "Жакети",
        `['https://img.test/${prefix}${c}.jpg']`,
      ].join(","),
    ),
  );
  return [HEADER, ...rows].join("\n");
}

/** Сервер очистки: разметка поддельная, но применяет её настоящий код. */
function mockCleanup(options: { configured: boolean; fail?: boolean }) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== "/api/clean-titles") {
      return new Response(null, { status: 503 });
    }
    // Своя версия на каждый сценарий: иначе ответ придёт из кэша.
    const meta = { model: "m", promptVersion: JSON.stringify(options) };
    if (init?.method !== "POST") {
      return Response.json({ configured: options.configured, ...meta });
    }
    if (options.fail) return new Response(null, { status: 400 });
    const { items } = JSON.parse(String(init.body)) as {
      items: CleanTitleInput[];
    };
    const labels = (title: string) =>
      tokenizeTitle(title).map((token) =>
        /^\d\d$/.test(token)
          ? "size"
          : /^(Чорний|Серый)$/.test(token)
            ? "color"
            : "other",
      );
    return Response.json({
      ...meta,
      results: applyModelResults(
        items,
        items.map((item) => ({
          id: item.id,
          labels: labels(item.title),
          confidence: 1,
        })),
      ),
      usage: { cost: 0 },
    });
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

async function run(
  prefix: string,
  options: { configured: boolean; fail?: boolean },
) {
  const { useAppStore } = await import("@/lib/store/app-store");
  await useAppStore.getState().importFile(`${prefix}.csv`, csv(prefix));
  const groups = () =>
    [...useAppStore.getState().groups.values()].sort((a, b) =>
      a.title.localeCompare(b.title, "uk"),
    );
  const before = groups();
  const restore = mockCleanup(options);
  try {
    const result = await useAppStore.getState().cleanTitlesWithLlm();
    return { useAppStore, groups, before, result };
  } finally {
    restore();
  }
}

test("store: цвет, размер и код варианта уходят из названия", async () => {
  const { useAppStore, groups } = await run("ok", { configured: true });
  const titles = () => groups().map((group) => group.title);
  // Группы по цветам: размер из кода ушёл, код цвета ещё общий.
  assert.deepEqual(titles(), [
    `${BASE} nenka3903-c01 (nenka3797)`,
    `${BASE} nenka3903-c02 (nenka3797)`,
  ]);

  const ids = groups().map((group) => group.id);
  assert.equal(await useAppStore.getState().mergeGroups(ids, ids[0]), true);
  assert.deepEqual(titles(), [`${BASE} nenka3903 (nenka3797)`]);

  assert.equal(await useAppStore.getState().undo(), true);
  assert.equal(titles().length, 2);
});

test("store: без ключа ИИ названия не меняются", async () => {
  const { groups, before, result } = await run("nokey", { configured: false });
  assert.equal(result.skipped, true);
  assert.deepEqual(groups(), before);
});

test("store: при ошибке LLM название не выглядит очищенным", async () => {
  const { groups, before, result } = await run("fail", {
    configured: true,
    fail: true,
  });
  assert.equal(result.failed, 2);
  assert.deepEqual(groups(), before);
});
