import { NextResponse, type NextRequest } from "next/server";

import { NO_STORE, jsonError, requireAuth } from "@/lib/server/ai-gateway";

/**
 * Временная проверка: отвечает ли Rozetka серверу, на котором работает
 * сервис (Vercel может быть вне Украины). Делает те же запросы, что
 * будущая загрузка по ID, и возвращает статусы и краткую выжимку.
 * Удалить после проверки.
 */

export const maxDuration = 30;

const API_BASE = "https://product-api.rozetka.com.ua/v4/goods";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const TIMEOUT_MS = 10_000;
const DEFAULT_ID = "646495394";

interface ProbeResult {
  url: string;
  status: number | null;
  ms: number;
  contentType: string | null;
  error?: string;
  /** Начало ответа, если это не JSON (страница блокировки, капча). */
  bodyStart?: string;
  json?: unknown;
}

async function probe(url: string): Promise<ProbeResult> {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      headers: {
        "user-agent": USER_AGENT,
        accept: "application/json",
        "accept-language": "uk-UA,uk;q=0.9",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    const contentType = response.headers.get("content-type");
    const result: ProbeResult = {
      url,
      status: response.status,
      ms: Date.now() - started,
      contentType,
    };
    try {
      result.json = JSON.parse(text);
    } catch {
      result.bodyStart = text.slice(0, 500);
    }
    return result;
  } catch (caught) {
    return {
      url,
      status: null,
      ms: Date.now() - started,
      contentType: null,
      error: caught instanceof Error ? `${caught.name}: ${caught.message}` : String(caught),
    };
  }
}

/** Только то, что нужно для решения: дошли ли данные и какие. */
function summarizeMain(json: unknown) {
  const data = (json as { data?: Record<string, unknown> } | undefined)?.data;
  if (!data) return null;
  const images = Array.isArray(data.images) ? data.images : [];
  return {
    title: data.title,
    categoryId: data.category_id,
    status: data.status,
    sellStatus: data.sell_status,
    groupId: data.group_id,
    images: images.length,
  };
}

function summarizeCharacteristics(json: unknown) {
  const groups = (json as { data?: { options?: { id: number; title: string; values?: { title: string }[] }[] }[] } | undefined)?.data;
  if (!Array.isArray(groups)) return null;
  return groups.flatMap((group) =>
    (group.options ?? []).map((option) => ({
      id: option.id,
      title: option.title,
      values: (option.values ?? []).map((value) => value.title),
    })),
  );
}

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const id = request.nextUrl.searchParams.get("id")?.trim() || DEFAULT_ID;
  if (!/^\d{1,12}$/.test(id)) return jsonError("Невірний ID товару", 400);

  const query = `front-type=xl&country=UA&lang=ua&goodsId=${id}`;
  const [main, characteristics] = await Promise.all([
    probe(`${API_BASE}/get-main?${query}`),
    probe(`${API_BASE}/get-characteristic?${query}`),
  ]);

  const strip = (result: ProbeResult): Omit<ProbeResult, "json"> => {
    const rest = { ...result };
    delete rest.json;
    return rest;
  };

  return NextResponse.json(
    {
      id,
      server: {
        region: process.env.VERCEL_REGION ?? null,
        env: process.env.VERCEL_ENV ?? "local",
      },
      main: { ...strip(main), summary: summarizeMain(main.json) },
      characteristics: {
        ...strip(characteristics),
        summary: summarizeCharacteristics(characteristics.json),
      },
    },
    { headers: NO_STORE },
  );
}
