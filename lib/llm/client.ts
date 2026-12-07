import {
  requestJson,
  ServiceRequestError,
  type ServiceErrors,
} from "@/lib/api-client";
import type {
  CleanTitleInput,
  CleanTitleResult,
} from "@/lib/llm/title-cleanup";

export interface CleanupStatus {
  configured: boolean;
  model: string;
  promptVersion: string;
}

export interface CleanupBatchResponse {
  results: CleanTitleResult[];
  model: string;
  promptVersion: string;
  usage: unknown;
}

export class LlmNotConfiguredError extends Error {}

export class LlmRequestError extends ServiceRequestError {}

const ENDPOINT = "/api/clean-titles";

const errors: ServiceErrors = {
  notConfigured: () => new LlmNotConfiguredError("LLM не налаштована"),
  request: (message, status) => new LlmRequestError(message, status),
  fallbackMessage: "Помилка сервісу очищення назв",
};

/** Проверяет, настроена ли LLM на сервере. */
export function fetchCleanupStatus(): Promise<CleanupStatus> {
  return requestJson<CleanupStatus>(ENDPOINT, errors);
}

/** Очищает батч названий групп через сервер. */
export function cleanTitlesBatch(
  items: CleanTitleInput[],
): Promise<CleanupBatchResponse> {
  return requestJson<CleanupBatchResponse>(ENDPOINT, errors, { items });
}
