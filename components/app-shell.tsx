"use client";

import {
  Fragment,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  FileImportIcon,
  GroupLayersIcon,
} from "@hugeicons/core-free-icons";

import { AppHeader } from "@/components/app-header";
import { FlowSteps } from "@/components/flow-steps";
import {
  ImportChooser,
  type ImportMode,
  usePendingSuggestions,
} from "@/components/import/import-chooser";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { useFilesStore } from "@/lib/store/files-store";
import {
  MergeGroupsDialog,
  MoveProductsDialog,
} from "@/components/groups/group-dialogs";
import { CrossCategoryGroups } from "@/components/groups/cross-category-groups";
import { GroupSection } from "@/components/groups/group-section";
import { MergeSuggestionsDialog } from "@/components/groups/merge-suggestions-dialog";
import { GroupPagination } from "@/components/groups/group-pagination";
import { ProductSelectionBar } from "@/components/groups/product-selection-bar";
import {
  GroupHeaderActions,
  GroupHeaderMeta,
  GroupSelectionRow,
  GroupViewToolbar,
} from "@/components/groups/group-toolbar";
import { ProductDetailsDialog } from "@/components/groups/product-details-dialog";
import { CategoryImportDialog } from "@/components/categories/category-import-dialog";
import { ImportDialog } from "@/components/import/import-dialog";
import { Toaster } from "@/components/toaster";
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
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { PRODUCT_DRAG_TYPE, hasDragType, readDragIds } from "@/lib/dnd";
import { cleanupNotice } from "@/lib/cleanup/notice";
import { MAX_AI_CLEANUP_RUNS } from "@/lib/ai-limits";
import {
  buildExportBlobs,
  exportUnifiedXlsx,
} from "@/lib/export/unified-xlsx";
import { KRUSTY_GROUPING_FLOW } from "@/lib/extension-bridge";
import { sendToKrusty, toKrustyFiles } from "@/lib/krusty-send";
import { paginate } from "@/lib/pagination";
import { groupsLabel } from "@/lib/plural";
import {
  filterVisibleGroups,
  findGroupIndexByNumber,
  useAppStore,
  useVisibleGroups,
} from "@/lib/store/app-store";
import { notify } from "@/lib/store/toast-store";
import type { Group, Product } from "@/lib/types";
import { UNCATEGORIZED } from "@/lib/product";
import { useSidebarCollapsed } from "@/lib/use-sidebar-collapsed";
import { setSetting } from "@/lib/db/idb";
import { CATEGORY_ACTIVE_DATASET_KEY } from "@/lib/settings-keys";
import { openWorkspaceMode } from "@/lib/workspace-mode";
import { useExtensionImport } from "@/lib/store/extension-import-store";

/** Зона создания новой группы перетаскиванием. */
function NewGroupDropZone({
  onCreate,
}: {
  onCreate: (productIds: number[]) => Promise<void>;
}) {
  const [isDragOver, setIsDragOver] = useState(false);

  return (
    <div
      onDragOver={(event) => {
        if (!hasDragType(event, PRODUCT_DRAG_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setIsDragOver(true);
      }}
      onDragLeave={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        ) {
          return;
        }
        setIsDragOver(false);
      }}
      onDrop={(event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        setIsDragOver(false);
        if (!hasDragType(event, PRODUCT_DRAG_TYPE)) return;
        const ids = readDragIds(event, PRODUCT_DRAG_TYPE);
        if (ids.length > 0) void onCreate(ids);
      }}
      className={`mt-4 flex items-center justify-center gap-2 rounded-xl border border-dashed p-6 text-sm transition-colors ${
        isDragOver
          ? "border-foreground/40 bg-accent text-foreground"
          : "border-border text-muted-foreground"
      }`}
    >
      <HugeiconsIcon icon={Add01Icon} className="size-4" />
      Перетягніть товари сюди, щоб створити нову групу
    </div>
  );
}

/** Позиция списка, к которой нужно вернуться после очистки поиска. */
interface SearchOrigin {
  index: number;
  groupId: number | null;
  groupNumber: number | null;
  offset: number;
  scrollTop: number;
}

/**
 * Основной экран приложения.
 */
type ExportTarget = "file" | "krusty";

/** Итог проверки перед экспортом. */
interface ExportChecks {
  issues: string[];
  /** Группы с одинаковым названием в разных категориях, по названию. */
  crossCategory: Group[][];
}

export function AppShell() {
  const init = useAppStore((s) => s.init);
  const datasets = useAppStore((s) => s.datasets);
  const activeDatasetId = useAppStore((s) => s.activeDatasetId);
  const groups = useAppStore((s) => s.groups);
  const products = useAppStore((s) => s.products);
  const productToGroup = useAppStore((s) => s.productToGroup);
  const undoStack = useAppStore((s) => s.undoStack);
  const mergeSuggestions = useAppStore((s) => s.mergeSuggestions);
  // Поиск и страница откладываются вместе: список по новому запросу
  // считается и рисуется в фоне, ввод не ждёт перерисовки карточек.
  const storeSearch = useAppStore((s) => s.search);
  const storePage = useAppStore((s) => s.page);
  const search = useDeferredValue(storeSearch);
  const page = useDeferredValue(storePage);
  /** Отложенный список догнал стор: на экране то, что выбрано. */
  const listSettled = search === storeSearch && page === storePage;
  const pageSize = useAppStore((s) => s.pageSize);
  const setPage = useAppStore((s) => s.setPage);
  const setPageSize = useAppStore((s) => s.setPageSize);
  const restoreGroupRequest = useAppStore((s) => s.restoreGroupRequest);
  const clearRestoreGroupRequest = useAppStore(
    (s) => s.clearRestoreGroupRequest,
  );
  const isLoading = useAppStore((s) => s.isLoading);
  const lastSavedAt = useAppStore((s) => s.lastSavedAt);
  const deleteGroup = useAppStore((s) => s.deleteGroup);
  const undo = useAppStore((s) => s.undo);
  const createGroupFromProducts = useAppStore((s) => s.createGroupFromProducts);
  const detachProducts = useAppStore((s) => s.detachProducts);
  const cleanTitlesWithLlm = useAppStore((s) => s.cleanTitlesWithLlm);

  const visibleGroups = useVisibleGroups(search);

  const categoryGroupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const group of visibleGroups) {
      counts.set(group.categoryId, (counts.get(group.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [visibleGroups]);

  const pageData = useMemo(
    () => paginate(visibleGroups, page, pageSize),
    [visibleGroups, page, pageSize],
  );

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, toggleSidebarCollapsed] = useSidebarCollapsed();
  const [importOpen, setImportOpen] = useState(false);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [categoryImportOpen, setCategoryImportOpen] = useState(false);
  // ID из расширения, пришедшие, пока был виден этот экран.
  const extensionRequest = useExtensionImport((s) => s.request);
  const extensionImport =
    extensionRequest?.target === "grouping" ? extensionRequest : null;
  const clearExtensionImport = useExtensionImport((s) => s.clear);
  const [isExporting, setIsExporting] = useState(false);
  const [isCleaningTitles, setIsCleaningTitles] = useState(false);
  const [suggestionsOpenLocal, setSuggestionsOpenLocal] = useState(false);
  // Рекомендации могли прийти из загрузки на экране категорий.
  const suggestionsRequested = usePendingSuggestions((s) => s.requested);
  const suggestionsOpen = suggestionsOpenLocal || suggestionsRequested;
  const setSuggestionsOpen = (open: boolean) => {
    if (!open) usePendingSuggestions.getState().clear();
    setSuggestionsOpenLocal(open);
  };
  const [mergeGroupIds, setMergeGroupIds] = useState<number[] | null>(null);
  const [moveProductIds, setMoveProductIds] = useState<number[] | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Group | null>(null);
  const [exportWarnings, setExportWarnings] = useState<ExportChecks | null>(
    null,
  );
  /** Куда идёт файл после проверки: скачать или передать в Krusty. */
  const [exportTarget, setExportTarget] = useState<ExportTarget>("file");
  const [isSendingToKrusty, setIsSendingToKrusty] = useState(false);

  const mainRef = useRef<HTMLElement>(null);
  const searchOriginRef = useRef<SearchOrigin | null>(null);
  /** После закрытия окна импорта нужно открыть рекомендации по объединению. */
  const pendingSuggestionsRef = useRef(false);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    searchOriginRef.current = null;
  }, [activeDatasetId]);

  // Экран скрывается через Activity, и при каждом показе эффекты
  // запускаются заново — прокручиваем вверх, только когда сменились файл
  // или страница, а не при возврате из другого режима.
  const scrolledViewRef = useRef<string | null>(null);
  useEffect(() => {
    const viewKey = `${activeDatasetId}:${pageData.page}:${pageSize}`;
    if (scrolledViewRef.current === viewKey) return;
    scrolledViewRef.current = viewKey;
    if (useAppStore.getState().restoreGroupRequest) return;
    mainRef.current?.scrollTo({ top: 0 });
  }, [activeDatasetId, pageData.page, pageSize]);

  useEffect(() => {
    // Ждём, пока отложенный список дорисуется: иначе нужной группы ещё
    // нет на экране.
    if (!restoreGroupRequest || !listSettled) return;
    const frame = requestAnimationFrame(() => {
      const container = mainRef.current;
      if (!container) {
        clearRestoreGroupRequest();
        return;
      }
      const element =
        restoreGroupRequest.groupId === null
          ? null
          : container.querySelector<HTMLElement>(
              `[data-group-id="${restoreGroupRequest.groupId}"]`,
            );
      if (!element) {
        container.scrollTo({ top: restoreGroupRequest.fallbackTop });
      } else {
        const top =
          element.getBoundingClientRect().top -
          container.getBoundingClientRect().top +
          container.scrollTop;
        container.scrollTo({
          top: Math.max(0, top - restoreGroupRequest.offset),
        });
      }
      clearRestoreGroupRequest();
    });
    return () => cancelAnimationFrame(frame);
  }, [restoreGroupRequest, clearRestoreGroupRequest, listSettled]);

  useEffect(() => {
    const container = mainRef.current;
    if (!container || activeDatasetId === null) return;

    // Отслеживаем первую видимую группу через IntersectionObserver,
    // чтобы не читать getBoundingClientRect на каждом скролле.
    const observer = new IntersectionObserver(
      (entries) => {
        const state = useAppStore.getState();
        if (state.search.trim() || state.restoreGroupRequest) return;

        // Находим первую секцию, которая intersects и находится у верхнего края.
        let firstVisible: HTMLElement | null = null;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const el = entry.target as HTMLElement;
            const rect = entry.boundingClientRect;
            if (!firstVisible || rect.top < firstVisible.getBoundingClientRect().top) {
              firstVisible = el;
            }
          }
        }

        if (!firstVisible) return;
        const number = Number(firstVisible.dataset.groupNumber);
        if (!Number.isInteger(number) || number <= 0) return;

        const currentNumber =
          useAppStore
            .getState()
            .filtersByDataset[String(activeDatasetId)]?.lastViewedGroupNumber;
        if (currentNumber !== number) {
          // zustand persist автоматически запишет в localStorage.
          useAppStore.getState().setLastViewedGroupNumber(number);
        }
      },
      {
        root: container,
        rootMargin: "0px 0px -1px 0px",
        threshold: 0,
      },
    );

    const sections = container.querySelectorAll<HTMLElement>(
      "[data-group-number]",
    );
    for (const section of sections) {
      observer.observe(section);
    }

    // Первичное определение при монтировании.
    const firstSection = sections[0];
    if (firstSection) {
      const number = Number(firstSection.dataset.groupNumber);
      if (Number.isInteger(number) && number > 0) {
        const currentNumber =
          useAppStore
            .getState()
            .filtersByDataset[String(activeDatasetId)]?.lastViewedGroupNumber;
        if (currentNumber !== number) {
          useAppStore.getState().setLastViewedGroupNumber(number);
        }
      }
    }

    return () => {
      observer.disconnect();
    };
  }, [activeDatasetId, pageData.page, pageSize]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      void undo().then((ok) => {
        if (ok) notify("Дію скасовано");
      });
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo]);

  const handleSearchChange = useCallback(
    (value: string) => {
      const state = useAppStore.getState();
      const wasSearching = state.search.trim().length > 0;
      const willSearch = value.trim().length > 0;

      if (!wasSearching && willSearch) {
        const container = mainRef.current;
        const containerTop = container?.getBoundingClientRect().top ?? 0;
        let section: HTMLElement | null = null;
        if (container) {
          for (const candidate of container.querySelectorAll<HTMLElement>(
            "[data-group-number]",
          )) {
            if (candidate.getBoundingClientRect().bottom > containerTop + 1) {
              section = candidate;
              break;
            }
          }
        }

        const number = section ? Number(section.dataset.groupNumber) : NaN;
        const groupIndex = Number.isInteger(number)
          ? visibleGroups.findIndex((group) => group.number === number)
          : -1;
        const group = groupIndex >= 0 ? visibleGroups[groupIndex] : null;

        searchOriginRef.current = {
          // Если группа не найдена, запоминаем хотя бы место на странице.
          index:
            groupIndex >= 0
              ? groupIndex
              : Math.max(0, (pageData.page - 1) * pageSize),
          groupId: group?.id ?? null,
          groupNumber: group?.number ?? null,
          offset: section
            ? section.getBoundingClientRect().top - containerTop
            : 0,
          scrollTop: container?.scrollTop ?? 0,
        };
        state.clearRestoreGroupRequest();
        state.setSearch(value);
        mainRef.current?.scrollTo({ top: 0 });
        return;
      }

      if (wasSearching && !willSearch) {
        const origin = searchOriginRef.current;
        searchOriginRef.current = null;
        if (!origin) {
          state.setSearch("");
          return;
        }

        const full = filterVisibleGroups({
          groups: state.groups,
          products: state.products,
          orderedGroupIds: state.orderedGroupIds,
          sortBy: state.sortBy,
          search: "",
          categoryFilter: state.categoryFilter,
          quickFilter: state.quickFilter,
        });
        let index =
          origin.groupId === null
            ? -1
            : full.findIndex((group) => group.id === origin.groupId);
        if (index < 0 && origin.groupNumber !== null) {
          index = findGroupIndexByNumber(full, origin.groupNumber);
        }
        if (index < 0 && full.length > 0) {
          index = Math.min(origin.index, full.length - 1);
        }

        const target = index >= 0 ? full[index] : null;
        state.requestRestoreGroup({
          groupId: target?.id ?? null,
          offset: target?.id === origin.groupId ? origin.offset : 0,
          fallbackTop: origin.scrollTop,
        });
        state.setSearch(
          "",
          target ? Math.floor(index / state.pageSize) + 1 : 1,
        );
        return;
      }

      state.setSearch(value);
    },
    [visibleGroups, pageData.page, pageSize],
  );

  const activeDataset = datasets.find((d) => d.id === activeDatasetId) ?? null;
  const sourceDataset = useFilesStore((s) =>
    activeDataset?.sourceDatasetId === undefined
      ? null
      : (s.datasets.find((d) => d.id === activeDataset.sourceDatasetId) ?? null),
  );
  const cleanupRunsUsed = activeDataset?.aiCleanupRuns ?? 0;
  const cleanupRunsLeft = Math.max(
    0,
    MAX_AI_CLEANUP_RUNS - cleanupRunsUsed,
  );
  const cleanupLimitReached = cleanupRunsLeft === 0;

  const exportIssues = useMemo(() => {
    const issues: string[] = [];
    const productsWithoutGroup = [...products.values()].filter(
      (product) => !productToGroup.has(product.id),
    );
    if (productsWithoutGroup.length > 0) {
      issues.push(
        `Товарів без групи: ${productsWithoutGroup.length}. Їх буде експортовано з порожньою групою.`,
      );
    }

    const emptyTitleGroups = [...groups.values()].filter(
      (group) => !group.title.trim(),
    );
    if (emptyTitleGroups.length > 0) {
      issues.push(`Груп із порожньою назвою: ${emptyTitleGroups.length}.`);
    }

    const groupsByTitle = new Map<string, Group[]>();
    for (const group of groups.values()) {
      const list = groupsByTitle.get(group.titleKey) ?? [];
      list.push(group);
      groupsByTitle.set(group.titleKey, list);
    }
    const crossCategory = [...groupsByTitle.values()].filter(
      (list) => new Set(list.map((group) => group.categoryId)).size > 1,
    );
    if (crossCategory.length > 0) {
      issues.push(
        `Однакова назва групи в різних категоріях: ${crossCategory.length}. Можливо, частину товарів віднесено не до тієї категорії.`,
      );
    }

    return { issues, crossCategory };
  }, [products, productToGroup, groups]);

  const runExport = async () => {
    if (!activeDataset) return;
    setIsExporting(true);
    try {
      await exportUnifiedXlsx(
        [...products.values()],
        activeDataset.name,
        {
          // Файл из потока Категорий выгружается как изменения (два
          // файла), обычная группировка — одним файлом с группами.
          flow: activeDataset.flow === "categories" ? "categories" : "grouping",
          groups: [...groups.values()],
          productToGroup,
        },
      );
      notify("XLSX-файл сформовано", "success");
    } catch {
      notify("Не вдалося сформувати XLSX", "error");
    } finally {
      setIsExporting(false);
    }
  };

  // В Krusty уходит только файл обычной группировки (флоу «Групування
  // товарів»); файлы из потока Категорий пока только скачиваются.
  const canSendToKrusty = activeDataset?.flow !== "categories";

  const runSendToKrusty = async () => {
    if (!activeDataset) return;
    setIsSendingToKrusty(true);
    try {
      const files = await buildExportBlobs(
        [...products.values()],
        activeDataset.name,
        {
          flow: "grouping",
          forKrusty: true,
          groups: [...groups.values()],
          productToGroup,
        },
      );
      if (files.length === 0) {
        notify("У файлі немає товарів для Krusty", "error");
        return;
      }
      const result = await sendToKrusty({
        flow: KRUSTY_GROUPING_FLOW,
        taskId: activeDataset.taskId,
        files: await toKrustyFiles(files),
      });
      if (!result.ok) {
        notify(result.error, "error");
        return;
      }
      notify(
        activeDataset.taskId
          ? "Форму Krusty заповнено. Перевірте її й натисніть «Добавить задание»."
          : "Форму Krusty заповнено, крім номера заявки в Lisa: впишіть його й натисніть «Добавить задание».",
        "success",
      );
    } catch {
      notify("Не вдалося передати файл у Krusty", "error");
    } finally {
      setIsSendingToKrusty(false);
    }
  };

  const runTarget = (target: ExportTarget) =>
    target === "krusty" ? runSendToKrusty() : runExport();

  const startExport = (target: ExportTarget) => {
    if (!activeDataset) return;
    if (products.size === 0) {
      notify("У файлі немає товарів для експорту", "error");
      return;
    }
    setExportTarget(target);
    if (exportIssues.issues.length > 0) {
      setExportWarnings(exportIssues);
      return;
    }
    void runTarget(target);
  };

  const handleUndo = () => {
    void undo().then((ok) => {
      if (ok) notify("Дію скасовано");
      else notify("Більше немає що скасовувати");
    });
  };

  const handleCleanTitles = async () => {
    if (isCleaningTitles) return;
    if (cleanupLimitReached) {
      notify("Ліміт оновлень назв для цього файлу вичерпано.", "error");
      return;
    }
    setIsCleaningTitles(true);
    try {
      const result = await cleanTitlesWithLlm(undefined, { countRun: true });
      if (result.total === 0) {
        notify("Немає груп, назви яких можна оновити");
      } else if (result.skipped) {
        notify("Назви груп не оновлено.", "error");
      } else {
        const { suggestions, problem } = cleanupNotice(result);
        const changed =
          result.cleaned +
            result.merged +
            result.codeMerged +
            result.modelMerged +
            result.colorsSuggested >
          0;
        const lastRunNote =
          cleanupRunsLeft === 1 ? " Це був останній запуск." : "";
        notify(
          `${changed ? "Готово: назви груп оновлено." : "Готово, змін немає."}${suggestions}${problem}${lastRunNote}`,
          problem ? "error" : "success",
        );
      }
    } catch (caught) {
      notify(
        caught instanceof Error
          ? caught.message
          : "Не вдалося оновити назви",
        "error",
      );
    } finally {
      setIsCleaningTitles(false);
    }
  };

  const handleCreateFromSelected = async () => {
    const groupId = await createGroupFromProducts([
      ...useAppStore.getState().selectedProductIds,
    ]);
    if (groupId === null) {
      notify("Не вдалося створити групу: товари з різних категорій", "error");
      return;
    }
    notify("Товари згруповано", "success");
  };

  const handleDetachSelected = async () => {
    const ok = await detachProducts([
      ...useAppStore.getState().selectedProductIds,
    ]);
    if (!ok) {
      notify("Немає що виносити в окремі групи");
      return;
    }
    notify("Товари винесено в окремі групи", "success");
  };

  const handleDropNewGroup = async (productIds: number[]) => {
    const groupId = await createGroupFromProducts(productIds);
    if (groupId === null) {
      notify("Не можна об’єднати товари з різних категорій", "error");
      return;
    }
    notify("Товари згруповано", "success");
  };

  const handleChooseImport = (mode: ImportMode) => {
    setChooserOpen(false);
    // Файл для категорий выбирается прямо здесь: экран переключается
    // только после загрузки, а не на старый файл под окном импорта.
    if (mode === "grouping") setImportOpen(true);
    else setCategoryImportOpen(true);
  };


  /** Возврат к файлу категорий, из которого собрана эта группировка. */
  const openSourceCategories = async (sourceDatasetId: number) => {
    await setSetting(CATEGORY_ACTIVE_DATASET_KEY, sourceDatasetId);
    openWorkspaceMode("categories");
  };

  const handleMergeGroup = useCallback((target: Group) => {
    setMergeGroupIds([target.id]);
  }, []);

  const handleMoveProduct = useCallback((product: Product) => {
    setMoveProductIds([product.id]);
  }, []);

  return (
    <div className="ambient flex h-dvh overflow-hidden text-foreground lg:gap-2 lg:p-2">
      <WorkspaceSidebar
        mode="grouping"
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        onClose={() => setSidebarOpen(false)}
        onImport={() => setChooserOpen(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader
          title={
            // Группировка из категорий — второй шаг того же файла: его имя.
            sourceDataset?.name ?? activeDataset?.name ?? "Файл не завантажено"
          }
          meta={
            activeDataset ? (
              <GroupHeaderMeta saved={Boolean(lastSavedAt)} />
            ) : (
              "Завантажте CSV, щоб почати групування"
            )
          }
          onOpenSidebar={() => setSidebarOpen(true)}
          onToggleSidebar={toggleSidebarCollapsed}
          sidebarCollapsed={sidebarCollapsed}
          steps={
            activeDataset?.sourceDatasetId !== undefined ? (
              <FlowSteps
                current="grouping"
                groupingReady
                onOpenCategories={() =>
                  void openSourceCategories(activeDataset.sourceDatasetId!)
                }
              />
            ) : undefined
          }
          actions={
            activeDataset ? (
              <GroupHeaderActions
                onExport={() => startExport("file")}
                isExporting={isExporting}
                onSendToKrusty={
                  canSendToKrusty ? () => startExport("krusty") : undefined
                }
                isSendingToKrusty={isSendingToKrusty}
                onUndo={handleUndo}
                canUndo={undoStack.length > 0}
                onCleanTitles={() => void handleCleanTitles()}
                isCleaning={isCleaningTitles}
                cleanupRunsLeft={cleanupRunsLeft}
                cleanupLimitReached={cleanupLimitReached}
                aiCostUsd={activeDataset.aiCostUsd ?? 0}
                suggestionCount={mergeSuggestions.length}
                onOpenSuggestions={() => setSuggestionsOpen(true)}
                onImport={() => setChooserOpen(true)}
              />
            ) : undefined
          }
          toolbar={
            activeDataset ? (
              <GroupViewToolbar onSearchChange={handleSearchChange} />
            ) : undefined
          }
          below={
            activeDataset ? (
              <GroupSelectionRow
                onMergeSelected={() => {
                  const ids = [...useAppStore.getState().selectedGroupIds];
                  if (ids.length < 2) return;
                  setMergeGroupIds(ids);
                }}
              />
            ) : undefined
          }
        />

        <main
          ref={mainRef}
          className="min-h-0 flex-1 overflow-y-auto bg-background lg:rounded-2xl lg:shadow-e2 lg:ring-1 lg:ring-hairline"
        >
          <div className="mx-auto w-full max-w-[1440px] px-4 py-4">
            {!activeDataset ? (
              <Empty className="bg-card py-12 shadow-e2 ring-1 ring-hairline">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <HugeiconsIcon icon={FileImportIcon} />
                  </EmptyMedia>
                  <EmptyTitle>Файл не завантажено</EmptyTitle>
                  <EmptyDescription>
                    Завантажте CSV з товарами — вони автоматично згрупуються,
                    а ви зможете перевірити групи й експортувати їх у XLSX.
                  </EmptyDescription>
                </EmptyHeader>
                <Button onClick={() => setChooserOpen(true)}>
                  <HugeiconsIcon
                    icon={FileImportIcon}
                    data-icon="inline-start"
                  />
                  Завантажити CSV
                </Button>
              </Empty>
            ) : visibleGroups.length === 0 ? (
              <Empty className="bg-card py-12 shadow-e2 ring-1 ring-hairline">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <HugeiconsIcon icon={GroupLayersIcon} />
                  </EmptyMedia>
                  <EmptyTitle>Нічого не знайдено</EmptyTitle>
                  <EmptyDescription>
                    Змініть пошук, фільтр категорії або швидкий фільтр.
                  </EmptyDescription>
                </EmptyHeader>
                <Button
                  variant="outline"
                  onClick={() => {
                    useAppStore.getState().setSearch("", 1);
                    useAppStore.getState().setCategoryFilter(null);
                    useAppStore.getState().setQuickFilter("all");
                  }}
                >
                  Скинути фільтри
                </Button>
              </Empty>
            ) : (
              <>
                <GroupPagination
                  page={pageData.page}
                  totalPages={pageData.totalPages}
                  start={pageData.start}
                  end={pageData.end}
                  totalItems={pageData.totalItems}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                />

                <div className="flex flex-col">
                  {pageData.items.map((group, index) => {
                    const previous = pageData.items[index - 1];
                    const showCategoryHeader =
                      !previous || previous.categoryId !== group.categoryId;
                    const groupCount =
                      categoryGroupCounts.get(group.categoryId) ?? 0;

                    return (
                      <Fragment key={group.id}>
                        {showCategoryHeader ? (
                          <div className="sticky top-0 z-30 -mx-4 flex items-baseline gap-2 border-b bg-background px-4 py-2">
                            <h2 className="text-sm font-semibold">
                              {group.categoryTitle || UNCATEGORIZED}
                            </h2>
                            <span className="text-xs text-muted-foreground">
                              {groupsLabel(groupCount)}
                            </span>
                          </div>
                        ) : null}

                        <GroupSection
                          group={group}
                          onMerge={handleMergeGroup}
                          onDelete={setDeleteTarget}
                          onMoveProduct={handleMoveProduct}
                          onDetailsProduct={setDetailsTarget}
                        />
                      </Fragment>
                    );
                  })}
                </div>
                <NewGroupDropZone onCreate={handleDropNewGroup} />
                <GroupPagination
                  page={pageData.page}
                  totalPages={pageData.totalPages}
                  start={pageData.start}
                  end={pageData.end}
                  totalItems={pageData.totalItems}
                  pageSize={pageSize}
                  showPageSize={false}
                  hideWhenSinglePage
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                />
              </>
            )}
          </div>
        </main>
      </div>

      <ImportChooser
        open={chooserOpen}
        onOpenChange={setChooserOpen}
        onChoose={handleChooseImport}
      />

      <CategoryImportDialog
        open={categoryImportOpen}
        onOpenChange={setCategoryImportOpen}
        onImported={() => openWorkspaceMode("categories")}
      />

      <ImportDialog
        open={importOpen || extensionImport !== null}
        onOpenChange={(open) => {
          if (!open && extensionImport) clearExtensionImport();
          setImportOpen(open);
        }}
        prefill={extensionImport ?? undefined}
        onShowSuggestions={() => {
          pendingSuggestionsRef.current = true;
        }}
        onCloseComplete={() => {
          if (!pendingSuggestionsRef.current) return;
          pendingSuggestionsRef.current = false;
          setSuggestionsOpen(true);
        }}
      />

      <MergeSuggestionsDialog
        open={suggestionsOpen}
        onOpenChange={setSuggestionsOpen}
      />

      <MergeGroupsDialog
        initialGroupIds={mergeGroupIds ?? []}
        open={mergeGroupIds !== null}
        onOpenChange={(open) => {
          if (!open) setMergeGroupIds(null);
        }}
      />

      <MoveProductsDialog
        productIds={moveProductIds ?? []}
        open={moveProductIds !== null}
        onOpenChange={(open) => {
          if (!open) setMoveProductIds(null);
        }}
      />

      <ProductDetailsDialog
        product={detailsTarget}
        open={detailsTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDetailsTarget(null);
        }}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Видалити групу?</AlertDialogTitle>
            <AlertDialogDescription>
              Група № {deleteTarget?.number} «{deleteTarget?.title}» буде
              видалено. Її товари не
              зникнуть: кожен перейде в окрему групу або в наявну
              групу з такою самою назвою.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Скасувати</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) void deleteGroup(deleteTarget.id);
                setDeleteTarget(null);
              }}
            >
              Видалити
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={exportWarnings !== null}
        onOpenChange={(open) => {
          if (!open) setExportWarnings(null);
        }}
      >
        <AlertDialogContent
          className={
            exportWarnings?.crossCategory.length
              ? "data-[size=default]:sm:max-w-2xl"
              : undefined
          }
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Перевірка перед експортом</AlertDialogTitle>
            <AlertDialogDescription>
              Знайдено особливості, які варто перевірити:
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {exportWarnings?.issues.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
          {exportWarnings && exportWarnings.crossCategory.length > 0 ? (
            <CrossCategoryGroups
              sets={exportWarnings.crossCategory}
              products={products}
              onShow={(title) => {
                setExportWarnings(null);
                const state = useAppStore.getState();
                if (state.categoryFilter !== null) state.setCategoryFilter(null);
                if (state.quickFilter !== "all") state.setQuickFilter("all");
                handleSearchChange(title);
              }}
            />
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Скасувати</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setExportWarnings(null);
                void runTarget(exportTarget);
              }}
            >
              {exportTarget === "krusty"
                ? "Все одно передати в Krusty"
                : "Все одно експортувати"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {isLoading ? (
        <div className="pointer-events-none fixed right-4 bottom-4 rounded-2xl bg-popover/85 px-3.5 py-2 text-sm text-muted-foreground shadow-e4 ring-1 ring-hairline backdrop-blur-xl">
          Обробка…
        </div>
      ) : null}

      <ProductSelectionBar
        onMoveSelected={() =>
          setMoveProductIds([
            ...useAppStore.getState().selectedProductIds,
          ])
        }
        onCreateGroup={() => void handleCreateFromSelected()}
        onDetach={() => void handleDetachSelected()}
      />

      <Toaster />
    </div>
  );
}
