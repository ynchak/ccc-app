import { runPool } from "@/lib/pool";
import { retryTransient } from "@/lib/retry";
import {
  RozetkaFormatError,
  buildGoods,
  type RozetkaFailure,
  type RozetkaGoodsResponse,
} from "@/lib/rozetka/goods";

/**
 * Запросы к неофициальному API сайта Rozetka (им пользуется сам
 * rozetka.com.ua). Один товар на запрос, пакетного запроса нет.
 * Нагрузочная проверка — в docs/rozetka-import-plan.md.
 */

const API_BASE = "https://product-api.rozetka.com.ua/v4/goods";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const TIMEOUT_MS = 10_000;

/** Одновременных товаров (по 3 запроса на каждый). */
const CONCURRENCY = 5;

/** Товара нет на сайте: get-main отвечает 404, характеристики — 400. */
class NotFoundError extends Error {}

/** Сайт не ответил или ответил ошибкой сервера — стоит повторить. */
class UnavailableError extends Error {}

async function getJson(path: string, goodsId: string, lang: "ru" | "ua") {
  const url = `${API_BASE}/${path}?front-type=xl&country=UA&lang=${lang}&goodsId=${goodsId}`;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    // У fetch настоящая причина (таймаут, сертификат) лежит в cause.
    const cause =
      error instanceof Error && error.cause instanceof Error
        ? `: ${(error.cause as Error & { code?: string }).code ?? error.cause.message}`
        : "";
    throw new UnavailableError(
      `${path}: ${error instanceof Error ? error.message : String(error)}${cause}`,
    );
  }
  if (response.status === 404 || response.status === 400) {
    throw new NotFoundError(`${path} ${response.status}`);
  }
  if (!response.ok) {
    throw new UnavailableError(`${path} ${response.status}`);
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new RozetkaFormatError(`${path}: відповідь не JSON`);
  }
}

function getWithRetry(path: string, goodsId: string, lang: "ru" | "ua") {
  return retryTransient(
    () => getJson(path, goodsId, lang),
    (error) => error instanceof UnavailableError,
    3,
    500,
  );
}

function failureReason(error: unknown): RozetkaFailure {
  if (error instanceof NotFoundError) return "not_found";
  if (error instanceof RozetkaFormatError) return "format";
  return "unavailable";
}

/** Получает товары по ID; порядок результата — как у `ids`. */
export async function fetchRozetkaGoods(
  ids: string[],
): Promise<RozetkaGoodsResponse> {
  const results = new Map<
    string,
    RozetkaGoodsResponse["goods"][number] | RozetkaFailure
  >();

  await runPool(ids, CONCURRENCY, async (goodsId) => {
    try {
      const [mainRu, mainUa, characteristics] = await Promise.all([
        getWithRetry("get-main", goodsId, "ru"),
        getWithRetry("get-main", goodsId, "ua"),
        getWithRetry("get-characteristic", goodsId, "ru"),
      ]);
      results.set(goodsId, buildGoods(goodsId, mainRu, mainUa, characteristics));
    } catch (error) {
      const reason = failureReason(error);
      if (reason !== "not_found") {
        console.error("rozetka goods", goodsId, error);
      }
      results.set(goodsId, reason);
    }
  });

  const response: RozetkaGoodsResponse = { goods: [], failed: [] };
  for (const goodsId of ids) {
    const result = results.get(goodsId);
    if (result === undefined) continue;
    if (typeof result === "string") response.failed.push({ goodsId, reason: result });
    else response.goods.push(result);
  }
  return response;
}
