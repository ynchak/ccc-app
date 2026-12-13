/**
 * Обмен сообщениями с рабочим расширением браузера (Akin Bridge).
 * Страница общается только с content script расширения на своей вкладке
 * через window.postMessage. Протокол и решения: docs/extension-bridge-plan.md.
 */

import { MAX_ROZETKA_IDS, isGoodsId } from "@/lib/rozetka/goods";

export const BRIDGE_CHANNEL = "akin";
export const BRIDGE_VERSION = 1;

export interface BridgeMessage {
  channel: typeof BRIDGE_CHANNEL;
  from: "extension" | "app";
  version: number;
  type: string;
  requestId?: string;
  payload?: unknown;
}

/** Что расширение передаёт со страницы Gomer для загрузки по ID. */
export interface ExtensionImport {
  ids: string[];
  /** Номер заявки в Lisa (`ItemSearch[bpm_number]`). */
  taskId?: string;
  /** Источник Gomer (`gomer_sync_source_id`). */
  sourceId?: string;
  /** Продавец со страницы Gomer: имя файла, если нет номера заявки. */
  seller?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Сообщение от расширения по нашему каналу (содержимое ещё не проверено). */
export function readExtensionMessage(data: unknown): BridgeMessage | null {
  if (!isRecord(data)) return null;
  if (data.channel !== BRIDGE_CHANNEL || data.from !== "extension") return null;
  if (typeof data.type !== "string") return null;
  return {
    channel: BRIDGE_CHANNEL,
    from: "extension",
    version: typeof data.version === "number" ? data.version : 0,
    type: data.type,
    requestId: typeof data.requestId === "string" ? data.requestId : undefined,
    payload: data.payload,
  };
}

const DIGITS = /^\d{1,20}$/;

function optionalNumber(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return String(value);
  }
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return DIGITS.test(trimmed) ? trimmed : undefined;
}

function optionalText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Проверяет payload `import-ids`. Возвращает текст ошибки для ответа
 * расширению, если данные не подходят.
 */
export function parseExtensionImport(
  payload: unknown,
): { ok: true; value: ExtensionImport } | { ok: false; error: string } {
  if (!isRecord(payload) || !Array.isArray(payload.ids)) {
    return { ok: false, error: "Немає списку ID" };
  }
  const ids = [
    ...new Set(
      payload.ids
        .map((id) => (typeof id === "number" ? String(id) : id))
        .filter(isGoodsId),
    ),
  ];
  if (ids.length === 0) return { ok: false, error: "Немає коректних ID" };
  if (ids.length > MAX_ROZETKA_IDS) {
    return {
      ok: false,
      error: `Не більше ${MAX_ROZETKA_IDS} ID за раз, зараз ${ids.length}`,
    };
  }
  return {
    ok: true,
    value: {
      ids,
      taskId: optionalNumber(payload.taskId),
      sourceId: optionalNumber(payload.sourceId),
      seller: optionalText(payload.seller),
    },
  };
}

export function bridgeMessage(
  type: string,
  payload?: unknown,
  requestId?: string,
): BridgeMessage {
  return {
    channel: BRIDGE_CHANNEL,
    from: "app",
    version: BRIDGE_VERSION,
    type,
    ...(requestId ? { requestId } : {}),
    ...(payload === undefined ? {} : { payload }),
  };
}

/** Флоу, который выбирается в Krusty для файла группировки. */
export const KRUSTY_GROUPING_FLOW = "Групування товарів";

/** Файл для Krusty: сообщения расширения передают только JSON. */
export interface KrustyFile {
  name: string;
  base64: string;
}

/** Что Akin просит расширение вписать в форму Krusty. */
export interface SendToKrustyPayload {
  flow: string;
  /** Номер заявки в Lisa; без него поле остаётся пустым. */
  taskId?: string;
  files: KrustyFile[];
}

export type KrustyResult = { ok: true } | { ok: false; error: string };

/** Ответ расширения на `send-to-krusty`. */
export function parseKrustyResult(payload: unknown): KrustyResult {
  if (isRecord(payload) && payload.ok === true) return { ok: true };
  const error =
    isRecord(payload) && typeof payload.error === "string" && payload.error
      ? payload.error
      : "Розширення не змогло заповнити форму Krusty";
  return { ok: false, error };
}
