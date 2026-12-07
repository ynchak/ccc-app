import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { NextRequest } from "next/server";

import { GET as cleanGet, POST as cleanPost } from "@/app/api/clean-titles/route";
import { POST as jevPost } from "@/app/api/group-matches/route";

const realFetch = globalThis.fetch;
const realKey = process.env.OPENROUTER_API_KEY;

beforeEach(() => {
  process.env.OPENROUTER_API_KEY = "test-key";
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.OPENROUTER_API_KEY;
  else process.env.OPENROUTER_API_KEY = realKey;
});

const cleanRequest = (body: unknown) =>
  new NextRequest("http://localhost/api/clean-titles", {
    method: "POST",
    body: JSON.stringify(body),
  });
const validItems = { items: [{ id: "1", title: "Сукня жіноча" }] };
const validPairs = {
  pairs: [{ a: { id: "1", title: "Сукня A" }, b: { id: "2", title: "Сукня B" } }],
};

function mockOpenRouter(response: () => Response | Promise<Response>) {
  const urls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    urls.push(String(url));
    return response();
  }) as typeof fetch;
  return urls;
}

test("api: GET показывает, настроен ли ключ", async () => {
  let body = await (await cleanGet(new NextRequest("http://localhost/api/clean-titles"))).json();
  assert.equal(body.configured, true);
  delete process.env.OPENROUTER_API_KEY;
  body = await (await cleanGet(new NextRequest("http://localhost/api/clean-titles"))).json();
  assert.equal(body.configured, false);
});

test("api: без ключа — 503, некорректное тело — 400", async () => {
  delete process.env.OPENROUTER_API_KEY;
  assert.equal((await cleanPost(cleanRequest(validItems))).status, 503);
  process.env.OPENROUTER_API_KEY = "test-key";
  assert.equal((await cleanPost(cleanRequest({ items: [] }))).status, 400);
  assert.equal((await jevPost(cleanRequest({ pairs: "x" }))).status, 400);
});

test("api: ошибки OpenRouter — 429, 502 и 504", async () => {
  mockOpenRouter(() => new Response("{}", { status: 429 }));
  assert.equal((await cleanPost(cleanRequest(validItems))).status, 429);

  mockOpenRouter(() => new Response("{}", { status: 401 }));
  assert.equal((await cleanPost(cleanRequest(validItems))).status, 502);

  mockOpenRouter(() => {
    throw new Error("network down");
  });
  const originalError = console.error;
  console.error = () => undefined;
  try {
    const response = await jevPost(cleanRequest(validPairs));
    assert.equal(response.status, 504);
    assert.match((await response.json()).error, /Jev не відповів/);
  } finally {
    console.error = originalError;
  }
});

test("api: не-JSON ответ OpenRouter — 502, а не падение", async () => {
  mockOpenRouter(() => new Response("<html>oops</html>", { status: 200 }));
  assert.equal((await cleanPost(cleanRequest(validItems))).status, 502);
  assert.equal((await jevPost(cleanRequest(validPairs))).status, 502);
});

test("api: успешная очистка идёт в chat/completions и возвращает результаты", async () => {
  const urls = mockOpenRouter(
    () =>
      new Response(
        JSON.stringify({
          usage: { cost: 0.001 },
          choices: [
            {
              message: {
                content: JSON.stringify({
                  results: [{ id: "1", labels: [], confidence: 0.9 }],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
  );
  const response = await cleanPost(cleanRequest(validItems));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.equal(urls[0], "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(body.results.length, 1);
  assert.equal(body.results[0].id, "1");
  assert.deepEqual(body.usage, { cost: 0.001 });
});
