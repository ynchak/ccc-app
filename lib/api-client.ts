/** Ошибка запроса к серверному API с HTTP-статусом. */
export class ServiceRequestError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/**
 * Сессия закончилась: отправляем на вход, а после входа — обратно на
 * текущий экран. Данные файла лежат в браузере и никуда не пропадают.
 */
export function redirectToLogin(): void {
  if (typeof window === "undefined") return;
  const { pathname, search } = window.location;
  if (pathname === "/login") return;
  const next = `${pathname}${search}`;
  window.location.assign(
    next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`,
  );
}

/**
 * Проверяет сессию перед долгой обработкой. Если она закончилась,
 * отправляет на вход и возвращает false.
 */
export async function ensureSession(): Promise<boolean> {
  try {
    const response = await fetch("/api/auth/session", { cache: "no-store" });
    if (response.status === 401) {
      redirectToLogin();
      return false;
    }
  } catch {
    // Сеть недоступна — пусть ошибку покажет сама обработка.
  }
  return true;
}

/** Как сервис сообщает о своих ошибках. */
export interface ServiceErrors {
  /** Сервис не настроен на сервере (503). */
  notConfigured: () => Error;
  /** Любая другая ошибка запроса. */
  request: (message: string, status: number) => Error;
  /** Текст, если сервер не прислал свой. */
  fallbackMessage: string;
}

/** Достаёт текст ошибки из JSON-ответа `{ error }`. */
async function readError(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object" && "error" in data) {
      return String((data as { error?: unknown }).error);
    }
  } catch {
    // Тело не JSON — используем текст по умолчанию.
  }
  return fallback;
}

/**
 * JSON-запрос к собственному API без кэша. 503 — сервис не настроен,
 * 401 — сессия закончилась, остальные ошибки — с текстом от сервера.
 */
export async function requestJson<T>(
  url: string,
  errors: ServiceErrors,
  body?: unknown,
): Promise<T> {
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers:
      body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });

  if (response.status === 503) throw errors.notConfigured();
  if (response.status === 401) {
    redirectToLogin();
    throw errors.request("Сесія завершилася. Увійдіть знову.", 401);
  }
  if (!response.ok) {
    throw errors.request(
      await readError(response, errors.fallbackMessage),
      response.status,
    );
  }
  return (await response.json()) as T;
}
