import { NextResponse, type NextRequest } from "next/server";

import {
  SESSION_COOKIE,
  isAuthRequired,
  verifySessionToken,
} from "@/lib/auth/session";

/** Ответы API не кэшируются. */
export const NO_STORE = { "cache-control": "no-store" };

const GATEWAY_URL = "https://ai-gateway.vercel.sh";
const GATEWAY_TIMEOUT_MS = 45_000;

/** Пути Vercel AI Gateway. */
export const GATEWAY_PATHS = {
  /** OpenAI-совместимый чат. */
  chat: "/v1/chat/completions",
  /** TypeSafe-совместимый System One API для Jev. */
  systemOne: "/typesafe/v1/systemone",
} as const;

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

/**
 * Ключ AI Gateway из окружения. На Vercel без ключа подходит OIDC-токен
 * проекта; ключ, если задан, важнее токена.
 */
export function gatewayApiKey(): string | undefined {
  return (
    process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || undefined
  );
}

/** Тексты ошибок конкретного сервиса. */
export interface GatewayLabels {
  /** Префикс в логах сервера, например `[clean-titles]`. */
  log: string;
  /** Сервис не ответил или запрос оборвался. */
  timeout: string;
  /** Шлюз вернул ошибку (кроме 429). */
  failed: string;
}

/**
 * POST-запрос к AI Gateway с таймаутом. Возвращает разобранный JSON
 * (`null`, если тело не JSON) или готовый ответ с ошибкой: 504 при
 * таймауте/сбое сети, 429 при ограничении частоты, 502 в остальных случаях.
 */
export async function callGateway(
  apiKey: string,
  path: string,
  body: unknown,
  labels: GatewayLabels,
): Promise<{ payload: unknown } | { error: NextResponse }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GATEWAY_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${GATEWAY_URL}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify(body),
    });
  } catch (error) {
    console.error(
      `${labels.log} AI Gateway fetch failed:`,
      error instanceof Error ? error.message : error,
    );
    return { error: jsonError(labels.timeout, 504) };
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error(
      `${labels.log} AI Gateway ${response.status}:`,
      detail.slice(0, 500),
    );
    return {
      error:
        response.status === 429
          ? jsonError("AI Gateway тимчасово обмежив запити", 429)
          : jsonError(labels.failed, 502),
    };
  }

  return { payload: await response.json().catch(() => null) };
}

/**
 * Usage для клиента: токены из ответа шлюза плюс стоимость в долларах
 * числом. Шлюз отдаёт стоимость строкой в `provider_metadata.gateway.cost`.
 */
export function gatewayUsage(payload: unknown): Record<string, unknown> {
  const record =
    payload && typeof payload === "object"
      ? (payload as {
          usage?: unknown;
          provider_metadata?: { gateway?: { cost?: unknown } };
        })
      : {};
  const usage =
    record.usage && typeof record.usage === "object"
      ? (record.usage as Record<string, unknown>)
      : {};
  const raw = record.provider_metadata?.gateway?.cost ?? usage.cost;
  const cost = typeof raw === "string" ? Number(raw) : raw;
  return {
    ...usage,
    cost: typeof cost === "number" && Number.isFinite(cost) ? cost : 0,
  };
}
