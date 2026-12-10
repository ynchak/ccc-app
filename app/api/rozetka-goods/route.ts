import { NextResponse, type NextRequest } from "next/server";

import { NO_STORE, jsonError, requireAuth } from "@/lib/server/ai-gateway";
import { fetchRozetkaGoods } from "@/lib/server/rozetka";
import { ROZETKA_IDS_PER_REQUEST, isGoodsId } from "@/lib/rozetka/goods";

export const maxDuration = 60;

/**
 * Данные товаров с сайта Rozetka по ID. Браузер шлёт ID частями, чтобы
 * показывать прогресс; лимит на всю загрузку проверяется в интерфейсе.
 */
export async function POST(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const body: unknown = await request.json().catch(() => null);
  const ids =
    body && typeof body === "object" && "ids" in body
      ? (body as { ids: unknown }).ids
      : undefined;

  if (!Array.isArray(ids) || ids.length === 0) {
    return jsonError("Немає ID товарів", 400);
  }
  if (ids.length > ROZETKA_IDS_PER_REQUEST) {
    return jsonError(
      `Не більше ${ROZETKA_IDS_PER_REQUEST} ID за один запит`,
      400,
    );
  }
  if (!ids.every(isGoodsId)) {
    return jsonError("ID товару має складатися лише з цифр", 400);
  }

  const result = await fetchRozetkaGoods([...new Set(ids)]);
  return NextResponse.json(result, { headers: NO_STORE });
}
