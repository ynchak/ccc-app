import { NextResponse, type NextRequest } from "next/server";

import {
  DEFAULT_JEV_MODEL,
  JEV_PROMPT_VERSION,
  buildJevRequestBody,
  parseJevAnswers,
} from "@/lib/jev/system-one";
import type { JevPair, JevGroupProfile } from "@/lib/jev/types";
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

const MAX_PAIRS = 30;
const MAX_TEXT_LENGTH = 500;
const MAX_EXAMPLES = 3;

function modelName(): string {
  return process.env.AI_GATEWAY_JEV_MODEL?.trim() || DEFAULT_JEV_MODEL;
}

function readProfile(value: unknown): JevGroupProfile | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const title = typeof record.title === "string" ? record.title.trim() : "";
  if (!id || !title || title.length > MAX_TEXT_LENGTH) return null;

  const text = (key: string): string | undefined => {
    const raw = record[key];
    if (typeof raw !== "string") return undefined;
    const trimmed = raw.trim();
    return trimmed ? trimmed.slice(0, MAX_TEXT_LENGTH) : undefined;
  };

  const examples = Array.isArray(record.examples)
    ? record.examples
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim().slice(0, MAX_TEXT_LENGTH))
        .filter(Boolean)
        .slice(0, MAX_EXAMPLES)
    : undefined;

  return {
    id,
    title,
    rawTitle: text("rawTitle"),
    category: text("category"),
    brand: text("brand"),
    mdg: text("mdg"),
    article: text("article"),
    articleBase: text("articleBase"),
    examples,
  };
}

function readPairs(body: unknown): JevPair[] | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (!Array.isArray(record.pairs) || record.pairs.length === 0) return null;
  if (record.pairs.length > MAX_PAIRS) return null;

  const pairs: JevPair[] = [];
  for (const raw of record.pairs) {
    if (!raw || typeof raw !== "object") return null;
    const pairRecord = raw as Record<string, unknown>;
    const a = readProfile(pairRecord.a);
    const b = readProfile(pairRecord.b);
    if (!a || !b || a.id === b.id) return null;
    pairs.push({ a, b });
  }
  return pairs;
}

export async function GET(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;
  return NextResponse.json(
    {
      configured: Boolean(gatewayApiKey()),
      model: modelName(),
      promptVersion: JEV_PROMPT_VERSION,
    },
    { headers: NO_STORE },
  );
}

export async function POST(request: NextRequest) {
  const unauthorized = await requireAuth(request);
  if (unauthorized) return unauthorized;

  const apiKey = gatewayApiKey();
  if (!apiKey) {
    return jsonError("Jev не налаштований: відсутній AI_GATEWAY_API_KEY", 503);
  }

  const pairs = readPairs(await request.json().catch(() => null));
  if (!pairs) return jsonError("Некоректний запит", 400);

  const model = modelName();
  const call = await callGateway(
    apiKey,
    GATEWAY_PATHS.systemOne,
    buildJevRequestBody(pairs, model),
    {
      log: "[group-matches]",
      timeout: "Jev не відповів вчасно",
      failed: "AI Gateway повернув помилку Jev",
    },
  );
  if ("error" in call) return call.error;

  const payload = call.payload;
  if (!payload || typeof payload !== "object") {
    return jsonError("Некоректна відповідь Jev", 502);
  }

  const results = parseJevAnswers(pairs, payload);
  if (results.length === 0) {
    return jsonError("Jev не повернув результати", 502);
  }

  const record = payload as { model?: unknown };

  return NextResponse.json(
    {
      results,
      model:
        typeof record.model === "string" && record.model
          ? record.model
          : model,
      promptVersion: JEV_PROMPT_VERSION,
      usage: gatewayUsage(payload),
    },
    { headers: NO_STORE },
  );
}
