import { usageCost } from "@/lib/ai-cost";
import {
  getLlmCacheMany,
  putLlmCacheMany,
  type LlmCacheEntry,
} from "@/lib/db/idb";
import type { CostMeter } from "@/lib/cleanup/cost";
import {
  LlmNotConfiguredError,
  LlmRequestError,
  cleanTitlesBatch,
  type CleanupStatus,
} from "@/lib/llm/client";
import {
  LEGACY_CLEANUP_PROMPT_VERSIONS,
  finalizeCleanTitle,
  normalizeTitleBeforeLlm,
  type CleanTitleInput,
  type CleanTitleResult,
} from "@/lib/llm/title-cleanup";
import { chunkArray, runPool } from "@/lib/pool";
import { retryTransient } from "@/lib/retry";
import type { Group, Product } from "@/lib/types";

const CLEANUP_BATCH_SIZE = 10;
// 8 потоков: на 85 группах ~13.4 с вместо ~18.2 с при 6, на 400 группах
// без 429. Больше 8 не даёт выигрыша, 20 групп в батче — только +max_tokens.
const CLEANUP_CONCURRENCY = 8;

/** Группы, которые можно чистить автоматически: не тронутые вручную. */
export function cleanupCandidates(groups: Iterable<Group>): Group[] {
  return [...groups].filter(
    (group) =>
      group.titleSource !== "manual" && !group.manual && group.title.trim(),
  );
}

/** Запрос на очистку названия группы с подсказками из первого товара. */
export function buildCleanupInputs(
  candidates: Group[],
  products: Map<number, Product>,
): CleanTitleInput[] {
  return candidates.map((group) => {
    const first = products.get(group.productIds[0]);
    return {
      id: String(group.id),
      title: normalizeTitleBeforeLlm(group.title),
      brand: first?.producersTitle || undefined,
      article: first?.goodsArticle || undefined,
      size: first?.size || undefined,
      color: first?.color || undefined,
      height: first?.height || undefined,
      category: group.categoryTitle || undefined,
    };
  });
}

/** Ключ кэша очистки названия. */
function cleanupCacheKey(
  input: CleanTitleInput,
  model: string,
  promptVersion: string,
): string {
  return JSON.stringify({
    model,
    promptVersion,
    title: input.title,
    brand: input.brand ?? "",
    article: input.article ?? "",
    size: input.size ?? "",
    color: input.color ?? "",
    height: input.height ?? "",
    category: input.category ?? "",
  });
}

/**
 * Берёт из кэша уже очищенные названия. Ищет текущую версию промпта, затем
 * прежние; старые записи дочищает локально и пересохраняет под текущей
 * версией. Возвращает найденные результаты и то, что нужно отправить в LLM.
 */
async function readCachedTitles(
  inputs: CleanTitleInput[],
  status: CleanupStatus,
): Promise<{
  results: Map<string, CleanTitleResult>;
  uncached: CleanTitleInput[];
}> {
  const results = new Map<string, CleanTitleResult>();
  const uncached: CleanTitleInput[] = [];
  const promptVersions = [
    status.promptVersion,
    ...LEGACY_CLEANUP_PROMPT_VERSIONS,
  ];

  // Весь кэш читаем одной транзакцией: по ключу на каждую пару
  // «название × версия промпта». Берём самую свежую найденную версию.
  const cachedEntries = await getLlmCacheMany(
    inputs.flatMap((input) =>
      promptVersions.map((version) =>
        cleanupCacheKey(input, status.model, version),
      ),
    ),
  );
  const cacheUpdates: LlmCacheEntry[] = [];

  for (const [inputIndex, input] of inputs.entries()) {
    let cached: LlmCacheEntry | undefined;
    let cachedVersion: string | null = null;
    for (const [versionIndex, version] of promptVersions.entries()) {
      cached = cachedEntries[inputIndex * promptVersions.length + versionIndex];
      if (cached) {
        cachedVersion = version;
        break;
      }
    }

    if (!cached) {
      uncached.push(input);
      continue;
    }

    // Старый кэш мог сохранить название с цветом. Дочищаем локально,
    // без повторного запроса к LLM.
    const finalized = finalizeCleanTitle(cached.cleanedTitle, input);
    const removed = [...new Set([...cached.removed, ...finalized.removed])];
    const color = finalized.color ?? cached.color;

    results.set(input.id, {
      id: input.id,
      title: finalized.title,
      originalTitle: input.title,
      removed,
      color,
      confidence: cached.confidence,
    });

    if (
      cachedVersion !== status.promptVersion ||
      finalized.title !== cached.cleanedTitle
    ) {
      cacheUpdates.push({
        ...cached,
        key: cleanupCacheKey(input, status.model, status.promptVersion),
        cleanedTitle: finalized.title,
        removed,
        color,
        promptVersion: status.promptVersion,
        createdAt: Date.now(),
      });
    }
  }

  await putLlmCacheMany(cacheUpdates);
  return { results, uncached };
}

/** Результат этапа очистки названий. */
export interface CleanTitlesStageResult {
  /** id группы (строкой) → очищенное название. */
  results: Map<string, CleanTitleResult>;
  /** Сколько названий не удалось очистить из-за ошибок запросов. */
  failed: number;
  /** LLM оказалась не настроена посреди запуска. */
  notConfigured: boolean;
}

/**
 * Очищает названия: сначала из кэша, остальное — батчами через LLM.
 * Ошибки отдельных батчей не фатальны (считаются в `failed`), 401
 * пробрасывается. Стоимость добавляется в `cost`.
 */
export async function cleanTitles(
  inputs: CleanTitleInput[],
  status: CleanupStatus,
  cost: CostMeter,
  onProgress?: (done: number, total: number) => void,
): Promise<CleanTitlesStageResult> {
  const total = inputs.length;
  const { results, uncached } = await readCachedTitles(inputs, status);

  let processed = results.size;
  onProgress?.(processed, total);
  let failed = 0;

  // Общий флаг: если LLM не настроена, останавливаем все потоки,
  // а не только тот, который получил ошибку.
  let notConfigured = false;
  await runPool(
    chunkArray(uncached, CLEANUP_BATCH_SIZE),
    CLEANUP_CONCURRENCY,
    async (batch) => {
      try {
        const data = await retryTransient(
          () => cleanTitlesBatch(batch),
          (error) =>
            error instanceof LlmRequestError &&
            (error.status === 429 || error.status >= 500),
        );
        cost.usd += usageCost(data.usage);
        const entries: LlmCacheEntry[] = [];
        for (const result of data.results) {
          results.set(result.id, result);
          const input = batch.find((item) => item.id === result.id);
          if (!input) continue;
          entries.push({
            key: cleanupCacheKey(input, status.model, status.promptVersion),
            cleanedTitle: result.title,
            removed: result.removed,
            color: result.color,
            confidence: result.confidence,
            model: status.model,
            promptVersion: status.promptVersion,
            createdAt: Date.now(),
          });
        }
        await putLlmCacheMany(entries);
      } catch (error) {
        if (error instanceof LlmNotConfiguredError) {
          notConfigured = true;
          return;
        }
        if (error instanceof LlmRequestError && error.status === 401) {
          throw error;
        }
        failed += batch.length;
      }

      processed += batch.length;
      onProgress?.(Math.min(processed, total), total);
    },
    () => notConfigured,
  );

  return { results, failed, notConfigured };
}
