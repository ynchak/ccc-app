import { NextResponse, type NextRequest } from "next/server";

import {
  CLEANUP_PROMPT_VERSION,
  CLEANUP_RESPONSE_SCHEMA,
  applyModelResults,
  buildCleanupMessages,
  type CleanTitleInput,
  type ModelTitleResult,
} from "@/lib/llm/title-cleanup";
import {
  DEFAULT_CLEANUP_MODEL,
  cleanupRequestOptions,
} from "@/lib/llm/cleanup-models";
import {
  NO_STORE,
  GATEWAY_PATHS,
  callGateway,
  jsonError,
  gatewayApiKey,
  gatewayUsage,
  requireAuth,
} from "@/lib/server/ai-gateway";

export const maxDuration = 60;

const MAX_ITEMS = 30;
const MAX_TITLE_LENGTH = 500;

function modelName(): string {
  return process.env.AI_GATEWAY_MODEL?.trim() || DEFAULT_CLEANUP_MODEL;
}

function readItems(body: unknown): CleanTitleInput[] | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (!Array.isArray(record.items) || record.items.length === 0) return null;
  if (record.items.length > MAX_ITEMS) return null;

  const items: CleanTitleInput[] = [];
  for (const raw of record.items) {
    if (!raw || typeof raw !== "object") return null;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!id || !title || title.length > MAX_TITLE_LENGTH) return null;
    items.push({
      id,
      title,
      brand: typeof item.brand === "string" ? item.brand : undefined,
      article: typeof item.article === "string" ? item.article : undefined,
      size: typeof item.size === "string" ? item.size : undefined,
      color: typeof item.color === "string" ? item.color : undefined,
      height: typeof item.height === "string" ? item.height : undefined,
      category: typeof item.category === "string" ? item.category : undefined,
    });
  }
  return items;
}

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;
  return NextResponse.json(
    {
      configured: Boolean(gatewayApiKey()),
      model: modelName(),
      promptVersion: CLEANUP_PROMPT_VERSION,
    },
    { headers: NO_STORE },
  );
}

export async function POST(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const apiKey = gatewayApiKey();
  if (!apiKey) {
    return jsonError("LLM не налаштована: відсутній AI_GATEWAY_API_KEY", 503);
  }

  const items = readItems(await request.json().catch(() => null));
  if (!items) return jsonError("Некоректний запит", 400);

  const model = modelName();
  const call = await callGateway(
    apiKey,
    GATEWAY_PATHS.chat,
    {
      model,
      temperature: 0,
      max_tokens: 4000,
      messages: buildCleanupMessages(items),
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "title_cleanup",
          strict: true,
          schema: CLEANUP_RESPONSE_SCHEMA,
        },
      },
      ...cleanupRequestOptions(model),
    },
    {
      log: "[clean-titles]",
      timeout: "AI Gateway не відповів вчасно",
      failed: "AI Gateway повернув помилку",
    },
  );
  if ("error" in call) return call.error;

  const payload = call.payload as {
    choices?: Array<{ message?: { content?: unknown } }>;
  } | null;
  const usage = gatewayUsage(payload);
  const content = payload?.choices?.[0]?.message?.content;

  if (typeof content !== "string") {
    return jsonError("Некоректна відповідь LLM", 502);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return jsonError("LLM повернула невалідний JSON", 502);
  }

  const resultsValue = (parsed as { results?: unknown } | null)?.results;
  if (!Array.isArray(resultsValue)) {
    return jsonError("LLM повернула неочікуваний формат", 502);
  }

  const modelResults: ModelTitleResult[] = [];
  for (const raw of resultsValue) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, unknown>;
    if (
      typeof record.id !== "string" ||
      !Array.isArray(record.labels) ||
      typeof record.confidence !== "number"
    ) {
      continue;
    }
    modelResults.push({
      id: record.id,
      labels: record.labels.filter(
        (value): value is string => typeof value === "string",
      ),
      confidence: record.confidence,
    });
  }

  const results = applyModelResults(items, modelResults);
  return NextResponse.json(
    { results, model, promptVersion: CLEANUP_PROMPT_VERSION, usage },
    { headers: NO_STORE },
  );
}
