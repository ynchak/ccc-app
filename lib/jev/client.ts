import {
  requestJson,
  ServiceRequestError,
  type ServiceErrors,
} from "@/lib/api-client";
import type { JevPair, JevPairResult } from "@/lib/jev/types";

export interface JevStatus {
  configured: boolean;
  model: string;
  promptVersion: string;
}

export interface JevBatchResponse {
  results: JevPairResult[];
  model: string;
  promptVersion: string;
  usage: unknown;
}

export class JevNotConfiguredError extends Error {}

export class JevRequestError extends ServiceRequestError {}

const ENDPOINT = "/api/group-matches";

const errors: ServiceErrors = {
  notConfigured: () => new JevNotConfiguredError("Jev не налаштований"),
  request: (message, status) => new JevRequestError(message, status),
  fallbackMessage: "Помилка перевірки моделей",
};

/** Проверяет, настроен ли Jev на сервере. */
export function fetchJevStatus(): Promise<JevStatus> {
  return requestJson<JevStatus>(ENDPOINT, errors);
}

/** Отправляет батч пар групп на проверку Jev. */
export function matchPairsBatch(pairs: JevPair[]): Promise<JevBatchResponse> {
  return requestJson<JevBatchResponse>(ENDPOINT, errors, { pairs });
}
