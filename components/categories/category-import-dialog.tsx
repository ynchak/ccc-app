"use client";

import { useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  FileImportIcon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ImportSourceSwitch,
  RozetkaIdsForm,
  type ImportSource,
} from "@/components/import/rozetka-ids-form";
import type { ExtensionImport } from "@/lib/extension-bridge";
import { useCategoryStore } from "@/lib/store/category-store";
import type { ImportContext } from "@/lib/types";
import { notify } from "@/lib/store/toast-store";

type Stage = "idle" | "parsing" | "saving" | "error";

/** Загрузка CSV в поток разнесения по категориям. */
export function CategoryImportDialog({
  open,
  onOpenChange,
  onImported,
  prefill,
}: {
  /** ID, присланные расширением: окно открывается на вкладке «ID товарів». */
  prefill?: ExtensionImport;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Файл сохранён и стал активным в режиме категорий. */
  onImported?: () => void;
}) {
  const importFile = useCategoryStore((state) => state.importFile);
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  // Пока пользователь не переключил сам, источник берётся из присланного.
  const [sourceChoice, setSource] = useState<ImportSource | null>(null);
  const source: ImportSource = sourceChoice ?? (prefill ? "ids" : "file");
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = stage === "parsing" || stage === "saving";

  const reset = () => {
    setStage("idle");
    setError(null);
    setFileName("");
    setSource(null);
    setIsDragging(false);
  };

  const handleFile = (file: File) =>
    processContent(file.name, () => file.text());

  /** CSV из файла или собранный из товаров Rozetka — дальше одинаково. */
  const processContent = async (
    name: string,
    readContent: () => Promise<string>,
    context?: ImportContext,
  ) => {
    if (busy) return;
    setError(null);
    setFileName(name);
    setStage("parsing");

    try {
      const content = await readContent();
      if (!content.trim()) {
        throw new Error("Файл порожній — немає даних для розбору.");
      }
      const result = await importFile(
        name,
        content,
        (nextStage) => {
          setStage(nextStage);
        },
        context,
      );
      notify(
        `Файл завантажено: ${result.clusterCount} кластерів.`,
        "success",
      );
      reset();
      onOpenChange(false);
      onImported?.();
    } catch (caught) {
      setStage("error");
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : "Не вдалося обробити файл",
      );
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Завантаження для категорій</DialogTitle>
          <DialogDescription>
            {source === "file"
              ? "Виберіть CSV-файл з товарами."
              : "Вставте ID товарів, скопійовані в розширенні."}
          </DialogDescription>
        </DialogHeader>

        {busy ? (
          <div className="flex flex-col gap-2 rounded-2xl bg-well p-5">
            <div className="flex items-center gap-2 text-sm font-medium">
              <HugeiconsIcon
                icon={Loading03Icon}
                className="size-4 animate-spin text-muted-foreground"
              />
              {source === "file" ? "Читаємо файл" : "Розбираємо товари"}
            </div>
            {source === "file" ? (
              <p className="truncate text-xs text-muted-foreground">
                {fileName}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Не закривайте вікно, поки триває обробка.
            </p>
          </div>
        ) : (
          <>
            <ImportSourceSwitch value={source} onChange={setSource} />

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
                    або натисніть, щоб вибрати файл
                  </p>
                </div>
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
        )}
      </DialogContent>
    </Dialog>
  );
}
