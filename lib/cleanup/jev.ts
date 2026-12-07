import { usageCost } from "@/lib/ai-cost";
import type { CostMeter } from "@/lib/cleanup/cost";
import { buildJevGroupProfile, generateCandidatePairs } from "@/lib/jev/candidates";
import {
  JevNotConfiguredError,
  JevRequestError,
  fetchJevStatus,
  matchPairsBatch,
} from "@/lib/jev/client";
import type {
  CandidatePair,
  JevGroupProfile,
  JevPair,
  JevPairResult,
} from "@/lib/jev/types";
import { chunkArray, runPool } from "@/lib/pool";
import { retryTransient } from "@/lib/retry";
import type { Group, Product } from "@/lib/types";

const JEV_BATCH_SIZE = 10;
const JEV_CONCURRENCY = 3;
/** Повторный проход по парам, на которые Jev не ответил. */
const JEV_RETRY_BATCH_SIZE = 5;
const JEV_RETRY_CONCURRENCY = 2;

/** Строит профили групп и пары для Jev. */
function buildJevPairs(
  groups: Map<number, Group>,
  products: Map<number, Product>,
  candidates: CandidatePair[],
): JevPair[] {
  const profiles = new Map<number, JevGroupProfile>();
  for (const group of groups.values()) {
    const profile = buildJevGroupProfile(group, products);
    if (profile) profiles.set(group.id, profile);
  }

  return candidates
    .map((pair) => {
      const a = profiles.get(pair.aId);
      const b = profiles.get(pair.bId);
      return a && b ? { a, b } : null;
    })
    .filter((pair): pair is JevPair => pair !== null);
}

/** Ключ пары без учёта порядка. */
function pairKey(aId: string | number, bId: string | number): string {
  const a = Number(aId);
  const b = Number(bId);
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/** Результат этапа Jev. */
export interface JevStageResult {
  /** Ответы Jev по парам — без дублей. */
  decisions: JevPairResult[];
  /** Jev не настроен. */
  skipped: boolean;
  /** Jev ответил не на все пары или упал. */
  failed: boolean;
  /** Сколько пар-кандидатов подготовил код. */
  candidates: number;
  /** Сколько пар реально ушло в Jev. */
  pairs: number;
  /** На сколько пар Jev вернул ответ. */
  answered: number;
  /** Запуск прерван через `isCancelled`. */
  cancelled: boolean;
}

/**
 * Второй слой очистки: Jev проверяет пары групп, у которых разные
 * названия, но которые могут быть вариантами одной модели.
 *
 * Пары без ответа отправляются повторно меньшими батчами. Ошибки отдельных
 * батчей не фатальны, 401 пробрасывается. `isCancelled` проверяется после
 * каждого прохода. Стоимость добавляется в `cost`.
 */
export async function runJevStage(
  groups: Map<number, Group>,
  products: Map<number, Product>,
  cost: CostMeter,
  options: {
    onProgress?: (done: number, total: number) => void;
    isCancelled: () => boolean;
  },
): Promise<JevStageResult> {
  const result: JevStageResult = {
    decisions: [],
    skipped: false,
    failed: false,
    candidates: 0,
    pairs: 0,
    answered: 0,
    cancelled: false,
  };

  try {
    const status = await fetchJevStatus();
    if (!status.configured) {
      result.skipped = true;
      return result;
    }

    const candidatePairs = generateCandidatePairs(groups.values(), products);
    result.candidates = candidatePairs.length;
    const jevPairs = buildJevPairs(groups, products, candidatePairs);
    result.pairs = jevPairs.length;
    if (jevPairs.length === 0) return result;

    const total = jevPairs.length;
    options.onProgress?.(0, total);
    const answeredKeys = new Set<string>();

    const rememberAnswers = (answers: JevPairResult[]) => {
      for (const answer of answers) {
        const key = pairKey(answer.aId, answer.bId);
        if (answeredKeys.has(key)) continue;
        answeredKeys.add(key);
        result.decisions.push(answer);
      }
      result.answered = answeredKeys.size;
    };

    const unanswered = () =>
      jevPairs.filter((pair) => !answeredKeys.has(pairKey(pair.a.id, pair.b.id)));

    /** Отправляет пары батчами; skipped общий для всех потоков. */
    const runBatches = (
      pairs: JevPair[],
      batchSize: number,
      concurrency: number,
    ) =>
      runPool(
        chunkArray(pairs, batchSize),
        concurrency,
        async (batch) => {
          try {
            const data = await retryTransient(
              () => matchPairsBatch(batch),
              (error) =>
                error instanceof JevRequestError &&
                (error.status === 429 || error.status >= 500),
            );
            cost.usd += usageCost(data.usage);
            rememberAnswers(data.results);
            options.onProgress?.(Math.min(result.answered, total), total);
          } catch (error) {
            if (error instanceof JevNotConfiguredError) {
              result.skipped = true;
              return;
            }
            if (error instanceof JevRequestError && error.status === 401) {
              throw error;
            }
          }
        },
        () => result.skipped,
      );

    await runBatches(jevPairs, JEV_BATCH_SIZE, JEV_CONCURRENCY);
    if (options.isCancelled()) {
      result.cancelled = true;
      return result;
    }

    const missing = unanswered();
    if (missing.length > 0 && !result.skipped) {
      await runBatches(missing, JEV_RETRY_BATCH_SIZE, JEV_RETRY_CONCURRENCY);
      if (options.isCancelled()) {
        result.cancelled = true;
        return result;
      }
    }

    const stillMissing = unanswered();
    if (!result.skipped && stillMissing.length > 0) {
      result.failed = true;
      console.warn(
        `[jev] ${stillMissing.length} з ${total} пар без відповіді:`,
        stillMissing
          .slice(0, 10)
          .map((pair) => `${pair.a.title} ↔ ${pair.b.title}`),
      );
    }

    options.onProgress?.(Math.min(result.answered, total), total);
  } catch (error) {
    if (error instanceof JevRequestError && error.status === 401) throw error;
    // Этап прерван — частичные решения не применяем.
    result.decisions = [];
    if (error instanceof JevNotConfiguredError) result.skipped = true;
    else result.failed = true;
  }

  return result;
}
