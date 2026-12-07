"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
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
import { Button, buttonVariants } from "@/components/ui/button";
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
  subtitle,
  listTitle,
  datasets,
  activeDatasetId,
  onSelect,
  onRename,
  onRemove,
  renderDetails,
  itemIcon,
  deleteDescription,
  switchLink,
}: {
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
  onImport: () => void;
  /** Подпись под названием сервиса. */
  subtitle: string;
  /** Заголовок списка файлов. */
  listTitle: string;
  datasets: Dataset[];
  activeDatasetId: number | null;
  onSelect: (datasetId: number) => void;
  onRename: (datasetId: number, name: string) => Promise<boolean>;
  onRemove: (datasetId: number) => void;
  /** Строки под названием файла. */
  renderDetails: (dataset: Dataset) => ReactNode;
  /** Иконка перед названием файла. */
  itemIcon?: IconSvgElement;
  /** Что ещё удалится вместе с файлом. */
  deleteDescription: string;
  /** Ссылка в другой режим. */
  switchLink: { href: string; label: string; icon: IconSvgElement };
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
          className="fixed inset-0 z-30 bg-black/20 lg:hidden"
          onClick={onClose}
          aria-hidden
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground transition-transform duration-200 lg:static lg:z-auto lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        } ${collapsed ? "lg:hidden" : ""}`}
      >
        <div className="flex items-center gap-2 border-b px-4 py-4">
          <BrandMark className="size-5" />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold">Akin</h1>
            <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
          </div>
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
            <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {listTitle}
            </span>
            <span className="text-xs text-muted-foreground">{datasets.length}</span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
            {datasets.length === 0 ? (
              <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                Файлів поки немає. Завантажте CSV, щоб почати.
              </div>
            ) : (
              datasets.map((dataset) => {
                const active = dataset.id === activeDatasetId;
                const editing = rename.editingId === dataset.id;

                return (
                  <div
                    key={dataset.id}
                    className={`group/file relative rounded-lg border transition-colors ${
                      active
                        ? "border-foreground/20 bg-accent"
                        : "border-transparent hover:bg-muted/60"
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
                        <span className="px-1 text-[11px] text-muted-foreground">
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
                                icon={itemIcon}
                                className="size-3.5 shrink-0 text-muted-foreground"
                              />
                            ) : null}
                            <span className="truncate text-sm font-medium">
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
                );
              })
            )}
          </div>
        </div>

        <div className="mt-auto flex flex-col gap-2 border-t p-3">
          <Button className="justify-start" onClick={onImport}>
            <HugeiconsIcon icon={FileImportIcon} data-icon="inline-start" />
            Завантажити CSV
          </Button>
          <Link
            href={switchLink.href}
            className={buttonVariants({
              variant: "outline",
              className: "justify-start",
            })}
          >
            <HugeiconsIcon icon={switchLink.icon} data-icon="inline-start" />
            {switchLink.label}
          </Link>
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
              «{deleteTarget?.name}» буде видалено {deleteDescription}. Дію не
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
