/**
 * Прогон моделей очистки названий на проверочном наборе.
 *
 * Использует тот же промпт, схему и `applyModelResults`, что и приложение,
 * поэтому словарная дочистка цвета и размера учитывается.
 *
 * Запуск: node --env-file=.env --import tsx eval/run-cleanup.ts [модель[+noreason|+reason] ...]
 * Без аргументов — набор по умолчанию. `none` — без LLM, только код.
 * Без флага модель вызывается с настройками из `lib/llm/cleanup-models.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";

import {
  CLEANUP_RESPONSE_SCHEMA,
  applyModelResults,
  buildCleanupMessages,
  tokenizeTitle,
  type CleanTitleInput,
  type CleanTitleResult,
  type ModelTitleResult,
} from "@/lib/llm/title-cleanup";
import { cleanupRequestOptions } from "@/lib/llm/cleanup-models";

const BATCH_SIZE = 10;
const CONCURRENCY = 5;
const DEFAULT_MODELS = [
  "none",
  "thinkingmachines/inkling-2-mini",
  "anthropic/claude-haiku-5.5",
  "google/gemini-2.5-flash-lite",
  "openai/gpt-5-nano",
  "deepseek/deepseek-v4-flash",
  "alibaba/qwen3.7-flash",
];

interface Gold {
  required: Set<string>;
  optional: Set<string>;
}

function loadGold(path: string): Map<string, Gold> {
  const gold = new Map<string, Gold>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = /^(t\d+):(.*)$/.exec(line);
    if (!match) continue;
    const required = new Set<string>();
    const optional = new Set<string>();
    for (const token of tokenizeTitle(match[2])) {
      if (token.startsWith("?")) optional.add(token.slice(1));
      else required.add(token);
    }
    gold.set(match[1], { required, optional });
  }
  return gold;
}

interface CallResult {
  results: ModelTitleResult[];
  cost: number;
  ms: number;
  error?: string;
}

async function callModel(
  spec: string,
  batch: CleanTitleInput[],
): Promise<CallResult> {
  const [model, flag] = spec.split("+");
  const started = Date.now();
  const response = await fetch(
    "https://ai-gateway.vercel.sh/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.AI_GATEWAY_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 4000,
        messages: buildCleanupMessages(batch),
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "title_cleanup",
            strict: true,
            schema: CLEANUP_RESPONSE_SCHEMA,
          },
        },
        // Без флага — настройки из lib/llm/cleanup-models.ts, как в приложении.
        ...(flag === "noreason"
          ? { reasoning: { enabled: false } }
          : flag === "reason"
            ? {}
            : cleanupRequestOptions(model)),
      }),
    },
  );
  const ms = Date.now() - started;
  const payload = (await response.json().catch(() => null)) as {
    usage?: { cost?: number };
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  } | null;
  const cost = payload?.usage?.cost ?? 0;
  if (!response.ok) {
    return {
      results: [],
      cost,
      ms,
      error: `${response.status} ${payload?.error?.message?.slice(0, 160) ?? ""}`,
    };
  }
  try {
    const content = payload?.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    return { results: parsed.results ?? [], cost, ms };
  } catch {
    return { results: [], cost, ms, error: "invalid JSON" };
  }
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) await fn(items[next++]);
    }),
  );
}

interface ItemReport {
  id: string;
  title: string;
  cleaned: string;
  missed: string[];
  wrong: string[];
  labelsUsed: boolean;
}

async function evaluate(
  spec: string,
  inputs: CleanTitleInput[],
  gold: Map<string, Gold>,
) {
  const batches: CleanTitleInput[][] = [];
  for (let i = 0; i < inputs.length; i += BATCH_SIZE) {
    batches.push(inputs.slice(i, i + BATCH_SIZE));
  }

  let cost = 0;
  const times: number[] = [];
  const errors: string[] = [];
  const results: CleanTitleResult[] = [];
  const modelResults = new Map<string, ModelTitleResult>();

  await pool(batches, CONCURRENCY, async (batch) => {
    if (spec === "none") {
      results.push(...applyModelResults(batch, []));
      return;
    }
    const call = await callModel(spec, batch);
    cost += call.cost;
    times.push(call.ms);
    if (call.error) errors.push(call.error);
    for (const result of call.results) modelResults.set(result.id, result);
    results.push(...applyModelResults(batch, call.results));
  });

  const items: ItemReport[] = [];
  for (const result of results) {
    const g = gold.get(result.id)!;
    const removed = new Set(result.removed);
    const tokens = tokenizeTitle(result.originalTitle);
    const modelResult = modelResults.get(result.id);
    items.push({
      id: result.id,
      title: result.originalTitle,
      cleaned: result.title,
      missed: [...g.required].filter((token) => !removed.has(token)),
      wrong: [...removed].filter(
        (token) => !g.required.has(token) && !g.optional.has(token),
      ),
      labelsUsed: Boolean(
        modelResult &&
          modelResult.confidence >= 0.5 &&
          modelResult.labels?.length === tokens.length,
      ),
    });
  }
  items.sort((a, b) => a.id.localeCompare(b.id));

  const exact = items.filter((i) => !i.missed.length && !i.wrong.length).length;
  times.sort((a, b) => a - b);
  return {
    spec,
    exact,
    withMissed: items.filter((i) => i.missed.length).length,
    withWrong: items.filter((i) => i.wrong.length).length,
    labelsUsed: items.filter((i) => i.labelsUsed).length,
    cost,
    medianMs: times[Math.floor(times.length / 2)] ?? 0,
    errors,
    items,
  };
}

(async () => {
  const inputs = JSON.parse(
    readFileSync("eval/data/sample.json", "utf8"),
  ) as CleanTitleInput[];
  const gold = loadGold("eval/data/gold.txt");
  const specs = process.argv.slice(2).length
    ? process.argv.slice(2)
    : DEFAULT_MODELS;

  const reports = [];
  for (const spec of specs) {
    const report = await evaluate(spec, inputs, gold);
    reports.push(report);
    const total = inputs.length;
    console.log(
      [
        spec.padEnd(40),
        `верно ${report.exact}/${total}`,
        `не удалено ${report.withMissed}`,
        `лишнее ${report.withWrong}`,
        `разметка ${report.labelsUsed}/${total}`,
        `$${report.cost.toFixed(5)}`,
        `${(report.medianMs / 1000).toFixed(1)}с/батч`,
        report.errors.length ? `ошибок ${report.errors.length}: ${report.errors[0]}` : "",
      ].join(" | "),
    );
  }
  writeFileSync(
    "eval/data/report.json",
    JSON.stringify(reports, null, 1),
  );
})();
