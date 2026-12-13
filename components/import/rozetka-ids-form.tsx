"use client";

import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon } from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { productsLabel } from "@/lib/plural";
import { loadRozetkaGoods } from "@/lib/rozetka/client";
import type { ExtensionImport } from "@/lib/extension-bridge";
import {
  goodsToCsv,
  type RozetkaFailure,
  type RozetkaGoodsResponse,
} from "@/lib/rozetka/goods";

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
 * ID товаров, присланные расширением со страницы Gomer → данные с сайта
 * Rozetka → CSV в формате выгрузки. Дальше окно загрузки обрабатывает его
 * как файл. Вручную ID не вводятся: мелкие задачи идут из Gomer, большие —
 * файлом.
 */
export function RozetkaIdsForm({
  onLoaded,
  prefill,
}: {
  /** CSV собран; вызывается один раз за загрузку. */
  onLoaded: (csv: string) => void;
  /** ID, номер заявки и источник, присланные расширением со страницы Gomer. */
  prefill: ExtensionImport;
}) {
  const ids = prefill.ids;
  const [phase, setPhase] = useState<Phase>({ kind: "input" });
  const [error, setError] = useState<string | null>(null);
  // Окно могли закрыть, пока шёл запрос: тогда результат не нужен.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);


  const finish = (result: RozetkaGoodsResponse) => {
    onLoaded(goodsToCsv(result.goods, { sourceId: prefill.sourceId }));
  };

  const load = async () => {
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
      <div className="rounded-xl bg-primary/8 px-3.5 py-2.5 text-sm">
        Передано з Gomer: {productsLabel(ids.length)}
        {prefill.taskId ? ` · заявка в Lisa ${prefill.taskId}` : ""}
        {prefill.seller ? ` · продавець ${prefill.seller}` : ""}
        {prefill.sourceId ? ` · джерело ${prefill.sourceId}` : ""}
      </div>

      {error ? (
        <div className="rounded-xl bg-destructive/8 px-3.5 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button onClick={() => void load()}>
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
