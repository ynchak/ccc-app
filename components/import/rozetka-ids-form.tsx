"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ClipboardPasteIcon, Loading03Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { productsLabel } from "@/lib/plural";
import { loadRozetkaGoods } from "@/lib/rozetka/client";
import type { ExtensionImport } from "@/lib/extension-bridge";
import {
  MAX_ROZETKA_IDS,
  goodsToCsv,
  parseGoodsIds,
  type RozetkaFailure,
  type RozetkaGoodsResponse,
} from "@/lib/rozetka/goods";

/** Откуда берутся товары: файл CSV или ID из расширения. */
export type ImportSource = "file" | "ids";

const SOURCE_OPTIONS = [
  { value: "file", label: "Файл CSV" },
  { value: "ids", label: "ID товарів" },
] as const;

export function ImportSourceSwitch({
  value,
  onChange,
}: {
  value: ImportSource;
  onChange: (value: ImportSource) => void;
}) {
  return (
    <SegmentedControl
      label="Звідки взяти товари"
      value={value}
      onChange={onChange}
      options={SOURCE_OPTIONS}
      className="self-start"
    />
  );
}

const FAILURE_TEXT: Record<RozetkaFailure, string> = {
  not_found: "не знайдено на сайті",
  unavailable: "сайт не відповів",
  format: "незрозуміла відповідь сайту",
};

type Phase =
  | { kind: "input" }
  | { kind: "loading"; done: number; total: number }
  | { kind: "review"; result: RozetkaGoodsResponse; total: number };

/**
 * ID товаров из расширения (через запятую) → данные с сайта Rozetka →
 * CSV в формате выгрузки. Дальше окно загрузки обрабатывает его как файл.
 */
export function RozetkaIdsForm({
  onLoaded,
  prefill,
}: {
  /** CSV собран; вызывается один раз за загрузку. */
  onLoaded: (csv: string) => void;
  /** ID, номер заявки и источник, присланные расширением со страницы Gomer. */
  prefill?: ExtensionImport;
}) {
  const [text, setText] = useState(() => prefill?.ids.join(",") ?? "");
  const [phase, setPhase] = useState<Phase>({ kind: "input" });
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Окно могли закрыть, пока шёл запрос: тогда результат не нужен.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const parsed = useMemo(() => parseGoodsIds(text), [text]);
  const tooMany = parsed.ids.length > MAX_ROZETKA_IDS;
  const canLoad = parsed.ids.length > 0 && !tooMany;

  const pasteFromClipboard = async () => {
    setError(null);
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) {
        setError("Буфер обміну порожній. Скопіюйте ID у розширенні.");
        return;
      }
      setText(value.trim());
    } catch {
      setError("Браузер не дав прочитати буфер. Вставте ID у поле: Ctrl+V.");
      textareaRef.current?.focus();
    }
  };

  const finish = (result: RozetkaGoodsResponse) => {
    onLoaded(goodsToCsv(result.goods, { sourceId: prefill?.sourceId }));
  };

  const load = async () => {
    if (!canLoad) return;
    const ids = parsed.ids;
    setError(null);
    setPhase({ kind: "loading", done: 0, total: ids.length });
    try {
      const result = await loadRozetkaGoods(ids, (done) => {
        if (aliveRef.current) {
          setPhase({ kind: "loading", done, total: ids.length });
        }
      });
      if (!aliveRef.current) return;
      if (result.goods.length === 0) {
        setPhase({ kind: "input" });
        setError(
          `Не вдалося отримати жодного товару: ${describeFailures(result)}.`,
        );
        return;
      }
      if (result.failed.length > 0) {
        setPhase({ kind: "review", result, total: ids.length });
        return;
      }
      finish(result);
    } catch (caught) {
      if (!aliveRef.current) return;
      setPhase({ kind: "input" });
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : "Не вдалося отримати товари з Rozetka",
      );
    }
  };

  if (phase.kind === "loading") {
    return (
      <div className="flex flex-col gap-2 rounded-2xl bg-well p-5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <HugeiconsIcon
            icon={Loading03Icon}
            className="size-4 animate-spin text-muted-foreground"
          />
          Отримуємо товари з Rozetka: {phase.done} з {phase.total}
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.08]">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${(phase.done / phase.total) * 100}%` }}
          />
        </div>
      </div>
    );
  }

  if (phase.kind === "review") {
    const { result, total } = phase;
    return (
      <div className="flex min-w-0 flex-col gap-3">
        <div className="rounded-xl bg-primary/8 p-3 text-sm">
          Отримано {result.goods.length} з {total}. Ці товари не вдалося
          отримати:
        </div>
        <div className="flex max-h-48 min-w-0 flex-col overflow-y-auto rounded-xl bg-well px-3 py-1.5">
          {result.failed.map((item) => (
            <div
              key={item.goodsId}
              className="flex min-w-0 items-baseline gap-2 border-b border-hairline py-1.5 text-xs last:border-b-0"
            >
              <span className="flex-1 tabular-nums">ID {item.goodsId}</span>
              <span className="shrink-0 text-muted-foreground">
                {FAILURE_TEXT[item.reason]}
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" onClick={() => setPhase({ kind: "input" })}>
            Назад
          </Button>
          <Button onClick={() => finish(result)}>Продовжити без них</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {prefill ? (
        <div className="rounded-xl bg-primary/8 px-3.5 py-2.5 text-sm">
          Передано з Gomer
          {prefill.taskId ? ` · заявка в Lisa ${prefill.taskId}` : ""}
          {prefill.sourceId ? ` · джерело ${prefill.sourceId}` : ""}
        </div>
      ) : null}
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
        rows={4}
        placeholder="610947845,610947809,610947794"
        aria-label="ID товарів через кому"
        aria-invalid={tooMany || undefined}
        className="max-h-48 min-h-24 w-full resize-y rounded-lg border border-field-edge bg-card px-3 py-2 font-mono text-sm inset-shadow-field shadow-e1 transition-[border-color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/20 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-muted"
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className={tooMany ? "font-medium text-destructive" : undefined}>
          {tooMany
            ? `Не більше ${MAX_ROZETKA_IDS} ID за раз, зараз ${parsed.ids.length}`
            : parsed.ids.length > 0
              ? `Знайдено ${productsLabel(parsed.ids.length)}`
              : "Вставте ID товарів через кому"}
        </span>
        {parsed.duplicates > 0 ? (
          <span>повтори прибрано: {parsed.duplicates}</span>
        ) : null}
        {parsed.invalid.length > 0 ? (
          <span
            className="min-w-0 truncate text-destructive"
            title={parsed.invalid.join(", ")}
          >
            не ID, пропущено: {parsed.invalid.slice(0, 5).join(", ")}
            {parsed.invalid.length > 5 ? "…" : ""}
          </span>
        ) : null}
      </div>

      {error ? (
        <div className="rounded-xl bg-destructive/8 px-3.5 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button variant="outline" onClick={() => void pasteFromClipboard()}>
          <HugeiconsIcon icon={ClipboardPasteIcon} data-icon="inline-start" />
          Вставити з буфера
        </Button>
        <Button disabled={!canLoad} onClick={() => void load()}>
          Отримати товари
        </Button>
      </div>
    </div>
  );
}

function describeFailures(result: RozetkaGoodsResponse): string {
  const counts = new Map<RozetkaFailure, number>();
  for (const item of result.failed) {
    counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1);
  }
  return [...counts]
    .map(([reason, count]) => `${FAILURE_TEXT[reason]} — ${count}`)
    .join(", ");
}
