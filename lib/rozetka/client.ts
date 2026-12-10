import { chunkArray } from "@/lib/pool";
import {
  requestJson,
  ServiceRequestError,
  type ServiceErrors,
} from "@/lib/api-client";
import {
  ROZETKA_IDS_PER_REQUEST,
  type RozetkaGoodsResponse,
} from "@/lib/rozetka/goods";

const ENDPOINT = "/api/rozetka-goods";

const errors: ServiceErrors = {
  notConfigured: () =>
    new ServiceRequestError("Сервіс не налаштовано на сервері", 503),
  request: (message, status) => new ServiceRequestError(message, status),
  fallbackMessage: "Не вдалося отримати товари з Rozetka",
};

/**
 * Получает товары частями по ROZETKA_IDS_PER_REQUEST, чтобы показывать
 * прогресс. `onProgress` — сколько ID уже обработано.
 */
export async function loadRozetkaGoods(
  ids: string[],
  onProgress?: (done: number) => void,
): Promise<RozetkaGoodsResponse> {
  const result: RozetkaGoodsResponse = { goods: [], failed: [] };
  let done = 0;
  onProgress?.(0);
  for (const chunk of chunkArray(ids, ROZETKA_IDS_PER_REQUEST)) {
    const part = await requestJson<RozetkaGoodsResponse>(ENDPOINT, errors, {
      ids: chunk,
    });
    result.goods.push(...part.goods);
    result.failed.push(...part.failed);
    done += chunk.length;
    onProgress?.(done);
  }
  return result;
}
