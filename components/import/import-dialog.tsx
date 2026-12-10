"use client";

import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  CheckmarkCircle02Icon,
  FileImportIcon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ImportPreviewSummary } from "@/lib/csv/preview";
import type { ImportContext } from "@/lib/types";
import { useAppStore } from "@/lib/store/app-store";
import { notify } from "@/lib/store/toast-store";
import { ensureSession } from "@/lib/api-client";
import { cleanupNotice } from "@/lib/cleanup/notice";
import { groupsLabel, productsLabel } from "@/lib/plural";
import {
  ImportSourceSwitch,
  RozetkaIdsForm,
  type ImportSource,
} from "@/components/import/rozetka-ids-form";
import type { ExtensionImport } from "@/lib/extension-bridge";

type Stage =
  | "idle"
  | "preview"
  | "grouping"
  | "saving"
  | "cleaning"
  | "done"
  | "error";

function Step({
  label,
  active,
  done,
}: {
  label: string;
  active: boolean;
  done: boolean;
}) {
  return (
    <div className="flex items-start gap-2.5 text-sm">
      <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
        {done ? (
          <HugeiconsIcon
            icon={CheckmarkCircle02Icon}
            className="size-4 text-success"
          />
        ) : active ? (
          <HugeiconsIcon
            icon={Loading03Icon}
            className="size-4 animate-spin text-muted-foreground"
          />
        ) : (
          <span className="size-2 rounded-full bg-muted-foreground/30" />
        )}
      </span>
      <span className={active || done ? "font-medium" : "text-muted-foreground"}>
        {label}
      </span>
    </div>
  );
}

/**
 * Импорт CSV: группировка по фото, сохранение и очистка названий ИИ.
 */
export function ImportDialog({
  open,
  onOpenChange,
  onShowSuggestions,
  onImported,
  onCloseComplete,
  prefill,
}: {
  /** ID, присланные расширением: окно открывается на вкладке «ID товарів». */
  prefill?: ExtensionImport;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Импорт завершён и Jev нашёл рекомендации по объединению. */
  onShowSuggestions?: () => void;
  /** Файл сохранён (даже если названия подготовить не удалось). */
  onImported?: () => void;
  /** Окно импорта полностью закрылось (анимация завершена). */
  onCloseComplete?: () => void;
}) {
  const importFile = useAppStore((s) => s.importFile);
  const cleanTitlesWithLlm = useAppStore((s) => s.cleanTitlesWithLlm);
  const [stage, setStageState] = useState<Stage>("idle");
  const stageRef = useRef<Stage>("idle");
  const setStage = (next: Stage) => {
    stageRef.current = next;
    setStageState(next);
  };
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [suggestColors, setSuggestColors] = useState(false);
  // Пока пользователь не переключил сам, источник берётся из присланного.
  const [sourceChoice, setSource] = useState<ImportSource | null>(null);
  const source: ImportSource = sourceChoice ?? (prefill ? "ids" : "file");
  /** Названия готовы, идёт проверка групп (Jev). */
  const [checkingGroups, setCheckingGroups] = useState(false);
  const [preview, setPreview] = useState<ImportPreviewSummary | null>(null);
  const previewResolverRef = useRef<((proceed: boolean) => void) | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const busy =
    stage === "grouping" || stage === "saving" || stage === "cleaning";

  /** Товары, которые не сгруппируются из-за фото. */
  const problemProducts = preview?.issues ?? [];

  const reset = () => {
    setStage("idle");
    setError(null);
    setCheckingGroups(false);
    setPreview(null);
    setIsDragging(false);
    setSuggestColors(false);
    setSource(null);
  };

  const resolvePreview = (proceed: boolean) => {
    const resolve = previewResolverRef.current;
    previewResolverRef.current = null;
    setPreview(null);
    resolve?.(proceed);
  };

  /**
   * Экран проверки показываем, только если с фото что-то не так: товары
   * без фото или с неправильными ссылками не сгруппируются. Одиночные
   * группы — обычное дело и вопросов не требуют.
   */
  const handlePreview = (summary: ImportPreviewSummary) => {
    if (
      summary.productsWithoutPhotos === 0 &&
      summary.productsWithInvalidUrls === 0
    ) {
      return Promise.resolve(true);
    }
    setPreview(summary);
    setStage("preview");
    return new Promise<boolean>((resolve) => {
      previewResolverRef.current = resolve;
    });
  };

  const confirmPreview = (proceed: boolean) => {
    resolvePreview(proceed);
    if (!proceed) {
      reset();
      onOpenChange(false);
    }
  };

  const handleFile = async (file: File) => {
    await processContent(file.name, () => file.text());
  };

  /** CSV из файла или собранный из товаров Rozetka — дальше одинаково. */
  const processContent = async (
    fileName: string,
    readContent: () => Promise<string>,
    context?: ImportContext,
  ) => {
    if (busy) return;
    setError(null);
    setCheckingGroups(false);
    setStage("grouping");
    /** Файл уже сохранён: при ошибке не предлагаем выбирать его заново. */
    let saved = false;

    try {
      // Обработка долгая и в конце обращается к серверу: с истёкшей
      // сессией сразу отправляем на вход, а не после сохранения файла.
      if (!(await ensureSession())) return;

      const content = await readContent();
      if (!content.trim()) {
        throw new Error("Файл порожній — немає даних для групування.");
      }

      const imported = await importFile(
        fileName,
        content,
        (nextStage) => {
          setStage(nextStage);
        },
        handlePreview,
        context,
      );
      if (!imported) return;
      saved = true;
      onImported?.();
      setStage("cleaning");

      const result = await cleanTitlesWithLlm(undefined, {
        suggestColors,
        onModelProgress: () => setCheckingGroups(true),
      });
      setStage("done");

      // Менеджеру не важно, как устроена обработка: только итог и то,
      // что требует его внимания. Подробности остаются в коде и логах.
      const state = useAppStore.getState();
      const dataset = state.datasets.find(
        (item) => item.id === state.activeDatasetId,
      );
      const summary = dataset
        ? `Готово: ${productsLabel(dataset.rowCount)}, ${groupsLabel(state.groups.size)}.`
        : "Готово.";

      if (result.skipped) {
        notify(`${summary} Назви груп не підготовлено.`, "error");
      } else {
        const { suggestions, problem } = cleanupNotice(result);
        notify(
          `${summary}${suggestions}${problem}`,
          problem ? "error" : "success",
        );
      }

      const hasSuggestions =
        !result.skipped && result.suggestions.length > 0;

      reset();
      onOpenChange(false);
      if (hasSuggestions) onShowSuggestions?.();
    } catch (caught) {
      const message =
        caught instanceof Error && caught.message
          ? caught.message
          : "Не вдалося обробити файл";

      // Если файл уже сохранён, не предлагаем выбирать его заново.
      if (saved) {
        notify(
          `Файл завантажено, але назви груп не підготовлено: ${message}`,
          "error",
        );
        reset();
        onOpenChange(false);
        return;
      }

      setStage("error");
      setError(message);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && stageRef.current === "preview") {
          resolvePreview(false);
        }
        const isWorking =
          stageRef.current === "grouping" ||
          stageRef.current === "saving" ||
          stageRef.current === "cleaning";
        if (!next && isWorking) return;
        if (!next) reset();
        onOpenChange(next);
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onCloseComplete?.();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] min-w-0 overflow-x-hidden overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Завантаження CSV</DialogTitle>
          <DialogDescription>
            {source === "file"
              ? "Виберіть CSV-файл з товарами."
              : "Вставте ID товарів, скопійовані в розширенні."}
          </DialogDescription>
        </DialogHeader>

        {stage === "preview" && preview ? (
          <div className="flex min-w-0 flex-col gap-3">
            {preview.noPhotoPercent > 10 ? (
              <div className="rounded-xl bg-destructive/8 p-3 text-sm text-destructive">
                У {Math.round(preview.noPhotoPercent)}% товарів немає фото, тому
                їх не вдасться згрупувати. Виправте файл і завантажте його
                знову.
              </div>
            ) : (
              <div className="rounded-xl bg-primary/8 p-3 text-sm text-foreground">
                У деяких товарів немає фото або посилання на фото неправильні.
                Такі товари залишаться окремими групами.
              </div>
            )}

            {problemProducts.length > 0 ? (
              <div className="flex max-h-48 min-w-0 flex-col overflow-y-auto rounded-xl bg-well px-3 py-1.5">
                {problemProducts.map((issue) => (
                  <div
                    key={issue.goodsId}
                    className="flex min-w-0 items-baseline gap-2 border-b border-hairline py-1.5 text-xs last:border-b-0"
                  >
                    <span className="min-w-0 flex-1 truncate" title={issue.title}>
                      {issue.title}
                    </span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      ID {issue.goodsId}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => confirmPreview(false)}
              >
                Скасувати
              </Button>
              {preview.noPhotoPercent <= 10 ? (
                <Button onClick={() => confirmPreview(true)}>
                  Продовжити
                </Button>
              ) : null}
            </div>
          </div>
        ) : stage === "idle" || stage === "error" ? (
          <>
            <ImportSourceSwitch value={source} onChange={setSource} />

            <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-well p-3.5 text-sm transition-colors hover:bg-foreground/[0.06]">
              <Checkbox
                checked={suggestColors}
                onCheckedChange={(checked) => setSuggestColors(checked === true)}
                aria-label="Топ продавець"
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium">Топ продавець</span>
                <span className="text-xs text-muted-foreground">
                  Запропонувати колір для товарів без кольору
                </span>
              </span>
            </label>

            {source === "ids" ? (
              <RozetkaIdsForm
                prefill={prefill}
                onLoaded={(csv) =>
                  void processContent("rozetka.csv", async () => csv, {
                    taskId: prefill?.taskId,
                  })
                }
              />
            ) : (
              <div
                role="button"
                tabIndex={0}
                aria-label="Вибрати CSV-файл"
                onClick={() => inputRef.current?.click()}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    inputRef.current?.click();
                  }
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsDragging(false);
                  const file = event.dataTransfer.files[0];
                  if (file) void handleFile(file);
                }}
                className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-[1.5px] border-dashed p-8 text-center transition-colors outline-none focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring/40 ${
                  isDragging
                    ? "border-primary bg-primary/5"
                    : "border-input bg-muted/40 hover:border-primary/50 hover:bg-primary/[0.03]"
                }`}
              >
                <HugeiconsIcon
                  icon={FileImportIcon}
                  strokeWidth={1.5}
                  className="size-9 text-primary"
                />
                <div className="flex flex-col items-center gap-1">
                  <p className="text-sm font-medium">Перетягніть CSV сюди</p>
                  <p className="text-xs text-muted-foreground">
                    або натисніть, щоб вибрати файл із папки
                  </p>
                </div>
                <span className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-card px-3 text-sm font-medium shadow-e1 ring-1 ring-hairline">
                  <HugeiconsIcon icon={FileImportIcon} className="size-4" />
                  Вибрати файл
                </span>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void handleFile(file);
                    event.target.value = "";
                  }}
                />
              </div>
            )}

            {error ? (
              <div className="flex flex-col gap-2 rounded-xl bg-destructive/8 px-3.5 py-3 text-sm text-destructive">
                <span>{error}</span>
                <Button
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={reset}
                >
                  Спробувати знову
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="flex flex-col gap-3 rounded-2xl bg-well p-5">
            <Step
              label="Читаємо файл"
              active={stage === "grouping" || stage === "saving"}
              done={stage === "cleaning" || stage === "done"}
            />
            <Step
              label="Готуємо назви"
              active={stage === "cleaning" && !checkingGroups}
              done={stage === "done" || (stage === "cleaning" && checkingGroups)}
            />
            <Step
              label="Перевіряємо групи"
              active={stage === "cleaning" && checkingGroups}
              done={stage === "done"}
            />
            <p className="pt-1 text-xs text-muted-foreground">
              Не закривайте вікно, поки триває обробка.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
