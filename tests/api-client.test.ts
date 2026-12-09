import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  ensureSession,
  requestJson,
  ServiceRequestError,
} from "@/lib/api-client";
import { JevNotConfiguredError, JevRequestError } from "@/lib/jev/client";
import {
  LlmNotConfiguredError,
  LlmRequestError,
  fetchCleanupStatus,
} from "@/lib/llm/client";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function mockFetch(status: number, body: unknown, calls: RequestInit[] = []) {
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    calls.push(init);
    return new Response(
      typeof body === "string" ? body : JSON.stringify(body),
      { status },
    );
  }) as typeof fetch;
  return calls;
}

class NotConfigured extends Error {}
class RequestFailed extends ServiceRequestError {}
const errors = {
  notConfigured: () => new NotConfigured("off"),
  request: (message: string, status: number) =>
    new RequestFailed(message, status),
  fallbackMessage: "fallback",
};

test("requestJson: GET без тела, POST с JSON", async () => {
  const calls = mockFetch(200, { ok: true });
  assert.deepEqual(await requestJson("/api/x", errors), { ok: true });
  await requestJson("/api/x", errors, { a: 1 });
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].body, undefined);
  assert.equal(calls[1].method, "POST");
  assert.equal(calls[1].body, JSON.stringify({ a: 1 }));
  assert.equal(calls[1].cache, "no-store");
});

test("requestJson: 503 — сервис не настроен", async () => {
  mockFetch(503, { error: "x" });
  await assert.rejects(requestJson("/api/x", errors), NotConfigured);
});

test("requestJson: 401 — сессия закончилась", async () => {
  mockFetch(401, { error: "x" });
  await assert.rejects(requestJson("/api/x", errors), (error) => {
    assert.ok(error instanceof RequestFailed);
    assert.equal(error.status, 401);
    assert.match(error.message, /Сесія завершилася/);
    return true;
  });
});

test("requestJson: текст ошибки от сервера или запасной", async () => {
  mockFetch(500, { error: "Серверна помилка" });
  await assert.rejects(requestJson("/api/x", errors), /Серверна помилка/);
  mockFetch(502, "<html>");
  await assert.rejects(requestJson("/api/x", errors), (error) => {
    assert.ok(error instanceof RequestFailed);
    assert.equal(error.message, "fallback");
    assert.equal(error.status, 502);
    return true;
  });
});

test("клиенты LLM и Jev различают свои ошибки", async () => {
  mockFetch(503, {});
  await assert.rejects(fetchCleanupStatus(), LlmNotConfiguredError);
  mockFetch(429, {});
  await assert.rejects(fetchCleanupStatus(), (error) => {
    assert.ok(error instanceof LlmRequestError);
    assert.ok(!(error instanceof JevRequestError));
    assert.equal(error.status, 429);
    return true;
  });
  assert.ok(!(new LlmNotConfiguredError() instanceof JevNotConfiguredError));
});

/** Подменяет window.location и собирает адреса переходов. */
function mockLocation(pathname: string, search = "") {
  const assigned: string[] = [];
  (globalThis as { window?: unknown }).window = {
    location: { pathname, search, assign: (url: string) => assigned.push(url) },
  };
  return assigned;
}

test("401 отправляет на вход и возвращает на тот же экран", async () => {
  const assigned = mockLocation("/categories", "?file=3");
  try {
    mockFetch(401, { error: "x" });
    await assert.rejects(requestJson("/api/x", errors));
    assert.deepEqual(assigned, ["/login?next=%2Fcategories%3Ffile%3D3"]);
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});

test("ensureSession: истёкшая сессия — вход, действующая — продолжаем", async () => {
  const assigned = mockLocation("/");
  try {
    mockFetch(401, { error: "x" });
    assert.equal(await ensureSession(), false);
    assert.deepEqual(assigned, ["/login"]);

    mockFetch(200, { ok: true });
    assert.equal(await ensureSession(), true);
    assert.equal(assigned.length, 1);
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});
