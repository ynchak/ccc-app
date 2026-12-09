"use client";

import { useRef, useState, type ReactNode } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Cancel01Icon,
  Delete02Icon,
  Edit02Icon,
  FileImportIcon,
  MoreHorizontalIcon,
} from "@hugeicons/core-free-icons";

import { AccountControls } from "@/components/account-controls";
import { BrandMark } from "@/components/brand-mark";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { notify } from "@/lib/store/toast-store";
import type { Dataset } from "@/lib/types";

/** Inline-переименование файла в списке. */
function useInlineRename(
  onRename: (datasetId: number, name: string) => Promise<boolean>,
) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftName, setDraftName] = useState("");
  const pendingRenameRef = useRef<Dataset | null>(null);
  const cancelEditRef = useRef(false);
  const savingRef = useRef(false);
  const finishedRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const ignoreBlurRef = useRef(false);

  /**
   * Меню сначала закрывается и возвращает фокус. Input открываем после
   * этого (в `onMenuClosed`), иначе он сразу получит blur и закроется.
   */
  const requestRename = (dataset: Dataset) => {
    pendingRenameRef.current = dataset;
  };

  const onMenuClosed = () => {
    const pending = pendingRenameRef.current;
    if (!pending) return;
    pendingRenameRef.current = null;
    cancelEditRef.current = false;
    finishedRef.current = false;
    // Сразу после закрытия меню фокус возвращается на кнопку. Игнорируем
    // этот blur и возвращаем фокус в input.
    ignoreBlurRef.current = true;
    window.setTimeout(() => {
      ignoreBlurRef.current = false;
    }, 300);
    setEditingId(pending.id);
    setDraftName(pending.name);
  };

  const save = async () => {
    if (editingId === null || savingRef.current || finishedRef.current) return;
    if (cancelEditRef.current) {
      cancelEditRef.current = false;
      return;
    }
    savingRef.current = true;

    const value = draftName.trim();
    if (!value) {
      notify("Назва файлу не може бути порожньою", "error");
      finishedRef.current = true;
      setEditingId(null);
      savingRef.current = false;
      return;
    }

    const ok = await onRename(editingId, value);
    finishedRef.current = true;
    savingRef.current = false;
    setEditingId(null);
    if (!ok) notify("Не вдалося перейменувати файл", "error");
  };

  const cancel = () => {
    cancelEditRef.current = true;
    setEditingId(null);
  };

  const handleBlur = () => {
    if (ignoreBlurRef.current) {
      ignoreBlurRef.current = false;
      window.requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    void save();
  };

  return {
    editingId,
    draftName,
    setDraftName,
    inputRef,
    requestRename,
    onMenuClosed,
    save,
    cancel,
    handleBlur,
  };
}

/**
 * Левая панель со списком файлов: выбор, переименование, удаление,
 * загрузка CSV и переход в другой режим. Общая для Группировки и Категорий.
 */
export function DatasetSidebar({
  open,
  collapsed,
  onClose,
  onImport,
  onHome,
  subtitle,
  listTitle,
  datasets,
  activeDatasetId,
  removingIds,
  onSelect,
  onRename,
  onRemove,
  renderDetails,
  itemIcon,
  deleteDescription,
}: {
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
  onImport: () => void;
  /** Клик по логотипу: возврат на основной экран. */
  onHome?: () => void;
  /** Подпись под названием сервиса. */
  subtitle: string;
  /** Заголовок списка файлов. */
  listTitle: string;
  datasets: Dataset[];
  activeDatasetId: number | null;
  /** Удаляемые файлы: пункт схлопывается, пока идёт очистка базы. */
  removingIds?: ReadonlySet<number>;
  onSelect: (datasetId: number) => void;
  onRename: (datasetId: number, name: string) => Promise<boolean>;
  onRemove: (datasetId: number) => void;
  /** Строки под названием файла. */
  renderDetails: (dataset: Dataset) => ReactNode;
  /** Иконка перед названием файла. */
  itemIcon?: (dataset: Dataset) => IconSvgElement;
  /** Что ещё удалится вместе с файлом. */
  deleteDescription: (dataset: Dataset) => string;
}) {
  const [deleteTarget, setDeleteTarget] = useState<Dataset | null>(null);
  const rename = useInlineRename(onRename);

  const selectDataset = (datasetId: number) => {
    if (datasetId !== activeDatasetId) onSelect(datasetId);
    onClose();
  };

  return (
    <>
      {open ? (
        <div
          className="fixed inset-0 z-30 bg-black/25 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col mica text-sidebar-foreground shadow-e5 transition-transform duration-300 ease-standard lg:static lg:z-auto lg:translate-x-0 lg:rounded-2xl lg:bg-sidebar/45 lg:bg-none lg:shadow-e1 lg:ring-1 lg:ring-hairline ${
          open ? "translate-x-0" : "-translate-x-full"
        } ${collapsed ? "lg:hidden" : ""}`}
      >
        <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
          <button
            type="button"
            onClick={() => {
              onHome?.();
              onClose();
            }}
            disabled={!onHome}
            title="До групування"
            className="-m-1.5 flex min-w-0 items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors outline-none enabled:hover:bg-foreground/[0.05] focus-visible:ring-3 focus-visible:ring-ring/40"
          >
            <BrandMark className="size-7" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold">Akin</h1>
              <p className="truncate text-xs text-muted-foreground">
                {subtitle}
              </p>
            </div>
          </button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto lg:hidden"
            onClick={onClose}
            aria-label="Закрити меню"
          >
            <HugeiconsIcon icon={Cancel01Icon} />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 px-3 py-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-muted-foreground">
              {listTitle}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {removingIds
                ? datasets.filter((dataset) => !removingIds.has(dataset.id))
                    .length
                : datasets.length}
            </span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
            {datasets.length === 0 ? (
              <div className="rounded-xl bg-sidebar-accent p-4 text-center text-xs text-muted-foreground">
                Файлів поки немає. Завантажте CSV, щоб почати.
              </div>
            ) : (
              datasets.map((dataset) => {
                const active = dataset.id === activeDatasetId;
                const editing = rename.editingId === dataset.id;
                const removing = removingIds?.has(dataset.id) ?? false;

                return (
                  // Удаление: пункт сжимается по высоте и гаснет, а не
                  // висит в списке, пока база очищается.
                  <div
                    key={dataset.id}
                    aria-hidden={removing || undefined}
                    inert={removing}
                    className={`grid transition-[grid-template-rows,opacity,translate] duration-300 ease-standard ${
                      removing
                        ? "pointer-events-none -translate-x-3 grid-rows-[0fr] opacity-0"
                        : "grid-rows-[1fr]"
                    }`}
                  >
                    <div
                      className={`group/file relative min-h-0 min-w-0 rounded-xl transition-colors ${
                        removing ? "overflow-hidden" : ""
                      } ${
                        active
                          ? "bg-card/80 shadow-e1 ring-1 ring-hairline dark:bg-white/[0.08]"
                          : "hover:bg-sidebar-accent"
                      }`}
                    >
                      {editing ? (
                        <div className="flex flex-col gap-1 p-2">
                          <Input
                            ref={rename.inputRef}
                            value={rename.draftName}
                            autoFocus
                            onChange={(event) =>
                              rename.setDraftName(event.target.value)
                            }
                            onBlur={rename.handleBlur}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                void rename.save();
                              }
                              if (event.key === "Escape") {
                                event.preventDefault();
                                rename.cancel();
                              }
                            }}
                            className="h-8 text-sm"
                            aria-label="Назва файлу"
                            title="Enter — зберегти, Esc — скасувати"
                          />
                          <span className="px-1 text-xs text-muted-foreground">
                            Enter — зберегти, Esc — скасувати
                          </span>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => selectDataset(dataset.id)}
                            className="flex w-full flex-col gap-1 px-3 py-2.5 pr-10 text-left"
                          >
                            <span className="flex items-center gap-1.5">
                              {itemIcon ? (
                                <HugeiconsIcon
                                  icon={itemIcon(dataset)}
                                  className={`size-4 shrink-0 ${
                                    active
                                      ? "text-primary"
                                      : "text-muted-foreground"
                                  }`}
                                />
                              ) : null}
                              <span
                                className="min-w-0 truncate text-sm font-medium"
                                title={dataset.name}
                              >
                                {dataset.name}
                              </span>
                            </span>
                            {renderDetails(dataset)}
                          </button>

                          <DropdownMenu
                            onOpenChangeComplete={(nextOpen) => {
                              if (!nextOpen) rename.onMenuClosed();
                            }}
                          >
                            <DropdownMenuTrigger
                              render={
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  className="absolute top-2 right-2"
                                  aria-label={`Дії з файлом ${dataset.name}`}
                                />
                              }
                            >
                              <HugeiconsIcon icon={MoreHorizontalIcon} />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuGroup>
                                <DropdownMenuItem
                                  onClick={() => rename.requestRename(dataset)}
                                >
                                  <HugeiconsIcon
                                    icon={Edit02Icon}
                                    data-icon="inline-start"
                                  />
                                  Перейменувати
                                </DropdownMenuItem>
                              </DropdownMenuGroup>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setDeleteTarget(dataset)}
                              >
                                <HugeiconsIcon
                                  icon={Delete02Icon}
                                  data-icon="inline-start"
                                />
                                Видалити
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="mt-auto flex flex-col gap-3 p-3">
          <Button variant="tonal" size="lg" onClick={onImport}>
            <HugeiconsIcon icon={FileImportIcon} data-icon="inline-start" />
            Завантажити CSV
          </Button>
          <AccountControls />
        </div>
      </aside>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Видалити файл?</AlertDialogTitle>
            <AlertDialogDescription>
              «{deleteTarget?.name}» буде видалено{" "}
              {deleteTarget ? deleteDescription(deleteTarget) : ""}. Дію не
              можна скасувати.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Скасувати</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) onRemove(deleteTarget.id);
                setDeleteTarget(null);
              }}
            >
              Видалити
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
