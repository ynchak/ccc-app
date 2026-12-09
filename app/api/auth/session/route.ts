import { NextResponse } from "next/server";

/**
 * Проверка сессии. Сам маршрут ничего не проверяет: без действующей сессии
 * запрос сюда не дойдёт — proxy.ts ответит 401. Клиент вызывает его перед
 * долгой обработкой, чтобы не начинать её с истёкшей сессией.
 */
export function GET() {
  return NextResponse.json(
    { ok: true },
    { headers: { "cache-control": "no-store" } },
  );
}
