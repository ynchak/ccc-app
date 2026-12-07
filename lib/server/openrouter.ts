import { NextResponse, type NextRequest } from "next/server";

import {
  SESSION_COOKIE,
  isAuthRequired,
  verifySessionToken,
} from "@/lib/auth/session";

/** Ответы API не кэшируются. */
export const NO_STORE = { "cache-control": "no-store" };

const OPENROUTER_URL = "https://openrouter.ai/api/v1";
const OPENROUTER_TIMEOUT_MS = 45_000;

/** JSON-ответ с ошибкой. */
export function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/**
 * Проверяет сессию. Proxy уже закрывает /api, это вторая линия защиты.
 * Возвращает ответ 401 или null, если доступ есть.
 */
export async function requireAuth(
  request: NextRequest,
): Promise<NextResponse | null> {
  if (!isAuthRequired()) return null;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  return (await verifySessionToken(token))
    ? null
    : jsonError("Потрібна авторизація", 401);
}

/** Ключ OpenRouter из окружения, если он задан. */
export function openRouterApiKey(): string | undefined {
  return process.env.OPENROUTER_API_KEY || undefined;
}

/** Тексты ошибок конкретного сервиса. */
export interface OpenRouterLabels {
  /** Префикс в логах сервера, например `[clean-titles]`. */
  log: string;
  /** Сервис не ответил или запрос оборвался. */
  timeout: string;
  /** OpenRouter вернул ошибку (кроме 429). */
  failed: string;
}

/**
 * POST-запрос к OpenRouter с таймаутом. Возвращает разобранный JSON
 * (`null`, если тело не JSON) или готовый ответ с ошибкой: 504 при
 * таймауте/сбое сети, 429 при ограничении частоты, 502 в остальных случаях.
 */
export async function callOpenRouter(
  apiKey: string,
  path: string,
  body: unknown,
  labels: OpenRouterLabels,
): Promise<{ payload: unknown } | { error: NextResponse }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), OPENROUTER_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${OPENROUTER_URL}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL || "https://akin.local",
        "X-Title": "Akin",
      },
      signal: controller.signal,
      body: JSON.stringify(body),
    });
  } catch (error) {
    console.error(
      `${labels.log} OpenRouter fetch failed:`,
      error instanceof Error ? error.message : error,
    );
    return { error: jsonError(labels.timeout, 504) };
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    return {
      error:
        response.status === 429
          ? jsonError("OpenRouter тимчасово обмежив запити", 429)
          : jsonError(labels.failed, 502),
    };
  }

  return { payload: await response.json().catch(() => null) };
}
