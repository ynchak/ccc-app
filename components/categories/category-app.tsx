"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  CheckmarkCircle01Icon,
  FileImportIcon,
  GitMergeIcon,
  PaintBoardIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";

import { AddCategoryDialog } from "@/components/categories/add-category-dialog";
import { BulkColorDialog } from "@/components/categories/bulk-color-dialog";
import { BulkProductsDialog } from "@/components/categories/bulk-products-dialog";
import { CategoryGroupDialog } from "@/components/categories/category-group-dialog";
import { LockedBanner } from "@/components/categories/locked-banner";
import {
  CategoryHeaderActions,
  CategoryHeaderMeta,
  CategoryViewToolbar,
} from "@/components/categories/category-header-controls";
import { CategorySectionBlock } from "@/components/categories/category-section";
import { CategoryImportDialog } from "@/components/categories/category-import-dialog";
import { MergeSetsDialog } from "@/components/categories/merge-sets-dialog";
import { CategoryPicker } from "@/components/categories/category-picker";
import { FlowSteps } from "@/components/flow-steps";
import {
  ImportChooser,
  usePendingSuggestions,
} from "@/components/import/import-chooser";
import { ImportDialog } from "@/components/import/import-dialog";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { AppHeader } from "@/components/app-header";
import { Toaster, useBottomBarOffset } from "@/components/toaster";
import { GroupPagination } from "@/components/groups/group-pagination";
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
import { colorOptions, matchesClusterFilter } from "@/lib/category/color-filter";
import { buildMergeSets, buildModelLinks } from "@/lib/category/links";
import { exportUnifiedXlsx } from "@/lib/export/unified-xlsx";
import { paginate, type PageSize } from "@/lib/pagination";
import {
  categoriesLabel,
  groupsLabel,
  productsLabel,
  setsLabel,
} from "@/lib/plural";
import {
  ATTENTION_SECTION_ID,
  clusterCategories,
  isClusterChanged,
  isClusterPending,
  sharedCategoryId,
  useCategoryCounters,
  useCategoryOptions,
  useCategoryPickerOptions,
  useCategorySections,
  useCategoryStore,
  type CategorySection,
} from "@/lib/store/category-store";
import {
  CATEGORY_PAGE_SIZE_DEFAULT,
  useCategoryView,
  useCategoryViewStore,
  type ChangeFilter,
} from "@/lib/store/category-view-store";
import { notify } from "@/lib/store/toast-store";
import type { CategoryCluster, Product } from "@/lib/types";
import { useSidebarCollapsed } from "@/lib/use-sidebar-collapsed";
import { openWorkspaceMode } from "@/lib/workspace-mode";
import { useExtensionImport } from "@/lib/store/extension-import-store";


function withFilteredClusters(
  section: CategorySection,
  clusters: CategoryCluster[],
  products: Map<number, Product>,
): CategorySection {
  return {
    ...section,
    clusters,
    groupCount: clusters.length,
    productCount: clusters.reduce(
      (sum, cluster) => sum + cluster.productIds.length,
      0,
    ),
    changedCount: clusters.filter((cluster) =>
      isClusterChanged(cluster, products),
    ).length,
    mixedCount: clusters.filter(
      (cluster) => clusterCategories(cluster, products).length > 1,
    ).length,
  };
}

/** Запрос для групп секции: пустой, если под него подошла сама категория. */
function sectionQuery(section: CategorySection, query: string): string {
  return section.title.toLowerCase().includes(query) ||
    section.id.toLowerCase().includes(query)
    ? ""
    : query;
}

/** Группы секции, подходящие под поиск и выбранные цвета. */
function searchSectionClusters(
  section: CategorySection,
  query: string,
  colors: ReadonlySet<string>,
  products: Map<number, Product>,
): CategoryCluster[] {
  const groupQuery = sectionQuery(section, query);
  if (!groupQuery && colors.size === 0) return section.clusters;
  return section.clusters.filter((cluster) =>
    matchesClusterFilter(cluster, groupQuery, colors, products),
  );
}

function filterByChange(
  clusters: CategoryCluster[],
  filter: ChangeFilter,
  products: Map<number, Product>,
): CategoryCluster[] {
  if (filter === "all") return clusters;
  if (filter === "reviewed") return clusters.filter((item) => item.reviewed);
  const matches = filter === "changed" ? isClusterChanged : isClusterPending;
  return clusters.filter((cluster) => matches(cluster, products));
}


/** Экран разнесения товаров по категориям. */
export function CategoryApp() {
  const init = useCategoryStore((state) => state.init);
  const datasets = useCategoryStore((state) => state.datasets);
  const activeDatasetId = useCategoryStore((state) => state.activeDatasetId);
  const products = useCategoryStore((state) => state.products);
  const clusters = useCategoryStore((state) => state.clusters);
  const cardSize = useCategoryStore((state) => state.cardSize);
  const setCardSize = useCategoryStore((state) => state.setCardSize);
  const selectedClusterIds = useCategoryStore((state) => state.selectedClusterIds);
  const toggleClusterSelection = useCategoryStore(
    (state) => state.toggleClusterSelection,
  );
  const addClusterSelection = useCategoryStore(
    (state) => state.addClusterSelection,
  );
  const removeClusterSelection = useCategoryStore(
    (state) => state.removeClusterSelection,
  );
  const clearClusterSelection = useCategoryStore(
    (state) => state.clearClusterSelection,
  );
  const setClusterTarget = useCategoryStore((state) => state.setClusterTarget);
  const moveClustersToCategory = useCategoryStore(
    (state) => state.moveClustersToCategory,
  );
  const setClustersReviewed = useCategoryStore(
    (state) => state.setClustersReviewed,
  );
  const splitClusterByCategory = useCategoryStore(
    (state) => state.splitClusterByCategory,
  );
  const detachProducts = useCategoryStore((state) => state.detachProducts);
  const mergeClusters = useCategoryStore((state) => state.mergeClusters);
  const mergeClusterSets = useCategoryStore(
    (state) => state.mergeClusterSets,
  );
  const undo = useCategoryStore((state) => state.undo);
  const canUndo = useCategoryStore((state) => state.undoStack.length > 0);
  const transitionToGrouping = useCategoryStore(
    (state) => state.transitionToGrouping,
  );
  const unlockCategories = useCategoryStore((state) => state.unlockCategories);
  // Файл уже передан в группировку: категории только для просмотра.
  const locked = useCategoryStore((state) => state.linkedGroupingId !== null);
  const isLoading = useCategoryStore((state) => state.isLoading);
  const dictionary = useCategoryStore((state) => state.dictionary);
  const clearUserCategories = useCategoryStore(
    (state) => state.clearUserCategories,
  );

  const sections = useCategorySections();
  const counters = useCategoryCounters();
  const categories = useCategoryOptions();
  const pickerCategories = useCategoryPickerOptions();
  const categoryFilterOptions = useMemo(
    () =>
      sections
        .filter((section) => !section.isAttention)
        .map((section) => ({
          id: section.id,
          title: section.title,
          count: section.groupCount,
        })),
    [sections],
  );
  const modelLinks = useMemo(
    () => buildModelLinks(clusters.values(), products),
    [clusters, products],
  );

  const mergeSets = useMemo(
    () => (locked ? [] : buildMergeSets(clusters.values(), products)),
    [locked, clusters, products],
  );
  const [mergeSetsOpen, setMergeSetsOpen] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, toggleSidebarCollapsed] = useSidebarCollapsed();
  const [importOpen, setImportOpen] = useState(false);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [groupingImportOpen, setGroupingImportOpen] = useState(false);
  // ID из расширения, пришедшие, пока был виден этот экран.
  const extensionRequest = useExtensionImport((s) => s.request);
  const extensionImport =
    extensionRequest?.target === "categories" ? extensionRequest : null;
  const clearExtensionImport = useExtensionImport((s) => s.clear);
  /** Итог загрузки для группировки: переключаемся, когда окно закроется. */
  const groupingImportRef = useRef({ imported: false, suggestions: false });
  const [addCategoryOpen, setAddCategoryOpen] = useState(false);
  const [bulkProductsOpen, setBulkProductsOpen] = useState(false);
  const [bulkColorOpen, setBulkColorOpen] = useState(false);
  const selectionBarRef = useBottomBarOffset();
  const [transitionOpen, setTransitionOpen] = useState(false);
  const [clearUserCategoriesOpen, setClearUserCategoriesOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isUndoing, setIsUndoing] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [openedCluster, setOpenedCluster] = useState<{
    datasetId: number | null;
    id: number | null;
  }>({ datasetId: null, id: null });
  const [bulkTargetId, setBulkTargetId] = useState("");
  const mainRef = useRef<HTMLElement>(null);
  const scrollSaveRef = useRef<number | null>(null);
  const lastScrollTopRef = useRef(0);
  const restoredDatasetRef = useRef<string | null>(null);

  const viewKey = String(activeDatasetId ?? "none");
  const view = useCategoryView(activeDatasetId);
  const updateView = useCategoryViewStore((state) => state.updateView);
  const search = view.search;
  const categoryFilter = view.categoryFilter;
  const changeFilter = view.changeFilter;
  const colorFilter = useMemo(
    () => new Set(view.colorFilter),
    [view.colorFilter],
  );
  const groupPages = view.groupPages ?? {};
  const groupPageSizes = view.groupPageSizes ?? {};
  const page = view.page ?? 1;
  const pageSize = view.pageSize ?? CATEGORY_PAGE_SIZE_DEFAULT;
  const collapsedSections = useMemo(
    () => new Set(view.collapsedSections),
    [view.collapsedSections],
  );

  const openedClusterId =
    openedCluster.datasetId === activeDatasetId ? openedCluster.id : null;
  // Хранится в состоянии экрана файла, чтобы пережить перезагрузку.
  const openedCategoryPageId = view.openedCategoryId;
  const setOpenedClusterId = useCallback(
    (id: number | null) => {
      setOpenedCluster({ datasetId: activeDatasetId, id });
    },
    [activeDatasetId],
  );
  const setOpenedCategoryPageId = useCallback(
    (id: string | null) => {
      updateView(viewKey, { openedCategoryId: id });
    },
    [updateView, viewKey],
  );

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (activeDatasetId === null) return;
    const key = String(activeDatasetId);
    if (restoredDatasetRef.current === key) return;
    restoredDatasetRef.current = key;
    const saved =
      useCategoryViewStore.getState().views[key]?.scrollTop ?? 0;
    requestAnimationFrame(() => {
      mainRef.current?.scrollTo({ top: saved });
    });
  }, [activeDatasetId]);

  useEffect(() => {
    return () => {
      if (scrollSaveRef.current) window.clearTimeout(scrollSaveRef.current);
    };
  }, []);

  const setSearch = useCallback(
    (value: string) => updateView(viewKey, { search: value, page: 1, groupPages: {} }),
    [updateView, viewKey],
  );
  const setCategoryFilter = useCallback(
    (value: string | null) => {
      updateView(viewKey, { categoryFilter: value, page: 1, groupPages: {} });
      if (value) {
        const current =
          useCategoryViewStore.getState().views[viewKey]?.collapsedSections ??
          [];
        updateView(viewKey, {
          collapsedSections: current.filter((id) => id !== value),
        });
      }
    },
    [updateView, viewKey],
  );
  const setChangeFilter = useCallback(
    (value: ChangeFilter) =>
      updateView(viewKey, { changeFilter: value, page: 1, groupPages: {} }),
    [updateView, viewKey],
  );
  const setColorFilter = useCallback(
    (value: string[]) =>
      updateView(viewKey, { colorFilter: value, page: 1, groupPages: {} }),
    [updateView, viewKey],
  );
  const resetColorFilter = useCallback(() => setColorFilter([]), [
    setColorFilter,
  ]);
    const resetFilters = useCallback(
    () =>
      updateView(viewKey, {
        search: "",
        categoryFilter: null,
        changeFilter: "all",
        colorFilter: [],
        page: 1,
        groupPages: {},
      }),
    [updateView, viewKey],
  );
  const toggleSection = useCallback(
    (sectionId: string) => {
      const current =
        useCategoryViewStore.getState().views[viewKey]?.collapsedSections ?? [];
      const next = current.includes(sectionId)
        ? current.filter((id) => id !== sectionId)
        : [...current, sectionId];
      updateView(viewKey, { collapsedSections: next });
    },
    [updateView, viewKey],
  );
  const collapseAll = useCallback(() => {
    updateView(viewKey, {
      collapsedSections: sections.map((section) => section.id),
    });
  }, [sections, updateView, viewKey]);
  const expandAll = useCallback(() => {
    updateView(viewKey, { collapsedSections: [] });
  }, [updateView, viewKey]);
  const setGroupPage = useCallback(
    (sectionId: string, page: number) => {
      const current =
        useCategoryViewStore.getState().views[viewKey]?.groupPages ?? {};
      updateView(viewKey, {
        groupPages: { ...current, [sectionId]: page },
      });
    },
    [updateView, viewKey],
  );
  const setGroupPageSize = useCallback(
    (sectionId: string, pageSize: PageSize) => {
      const currentPages =
        useCategoryViewStore.getState().views[viewKey]?.groupPages ?? {};
      const currentSizes =
        useCategoryViewStore.getState().views[viewKey]?.groupPageSizes ?? {};
      updateView(viewKey, {
        groupPages: { ...currentPages, [sectionId]: 1 },
        groupPageSizes: { ...currentSizes, [sectionId]: pageSize },
      });
    },
    [updateView, viewKey],
  );
  const setCategoryPage = useCallback(
    (value: number) => {
      updateView(viewKey, { page: value });
      mainRef.current?.scrollTo({ top: 0 });
    },
    [updateView, viewKey],
  );
  const setCategoryPageSize = useCallback(
    (value: PageSize) => {
      updateView(viewKey, { pageSize: value, page: 1 });
      mainRef.current?.scrollTo({ top: 0 });
    },
    [updateView, viewKey],
  );
  const handleScroll = useCallback(
    (event: React.UIEvent<HTMLElement>) => {
      lastScrollTopRef.current = event.currentTarget.scrollTop;
      if (scrollSaveRef.current) return;
      scrollSaveRef.current = window.setTimeout(() => {
        scrollSaveRef.current = null;
        updateView(viewKey, { scrollTop: lastScrollTopRef.current });
      }, 250);
    },
    [updateView, viewKey],
  );

  const activeDataset = datasets.find((item) => item.id === activeDatasetId) ?? null;
  const query = search.trim().toLowerCase();

  const userCategories = dictionary.filter((item) => item.source === "user");

  const filteredSections = useMemo(() => {
    const base = categoryFilter
      ? sections.filter((section) => section.id === categoryFilter)
      : sections;
    if (!query && colorFilter.size === 0 && changeFilter === "all") return base;
    return base.flatMap((section) => {
      const matched = filterByChange(
        searchSectionClusters(section, query, colorFilter, products),
        changeFilter,
        products,
      );
      // Под фильтром пустые категории только мешают. Пустая остаётся,
      // только если искали именно её.
      const searchedByName =
        Boolean(query) &&
        !sectionQuery(section, query) &&
        colorFilter.size === 0 &&
        changeFilter === "all";
      if (matched.length === 0 && !searchedByName) return [];
      return [withFilteredClusters(section, matched, products)];
    });
  }, [sections, query, products, categoryFilter, changeFilter, colorFilter]);

  /**
   * Страница категории: секция остаётся, даже если фильтр ничего не
   * оставил, а счётчики фильтра считаются по найденным поиском группам.
   */
  const openedPage = useMemo(() => {
    if (openedCategoryPageId === null) return null;
    const section = sections.find((item) => item.id === openedCategoryPageId);
    if (!section) return null;
    const searched = searchSectionClusters(
      section,
      query,
      colorFilter,
      products,
    );
    const countBy = (filter: ChangeFilter) =>
      filterByChange(searched, filter, products).length;
    return {
      section: withFilteredClusters(
        section,
        filterByChange(searched, changeFilter, products),
        products,
      ),
      counts: {
        all: searched.length,
        pending: countBy("pending"),
        changed: countBy("changed"),
        reviewed: countBy("reviewed"),
      } satisfies Record<ChangeFilter, number>,
    };
  }, [
    openedCategoryPageId,
    sections,
    query,
    products,
    changeFilter,
    colorFilter,
  ]);

  /**
   * Цвета среди найденного поиском и фильтром состояния — в открытой или
   * выбранной категории.
   */
  const colors = useMemo(() => {
    const scopeId = openedCategoryPageId ?? categoryFilter;
    const scope =
      scopeId === null
        ? sections
        : sections.filter((section) => section.id === scopeId);
    return colorOptions(
      scope.flatMap((section) => {
        const groupQuery = sectionQuery(section, query);
        // Только цвета групп, оставшихся под фильтром состояния.
        return filterByChange(section.clusters, changeFilter, products).map(
          (cluster) => ({ cluster, query: groupQuery }),
        );
      }),
      products,
    );
  }, [
    openedCategoryPageId,
    categoryFilter,
    sections,
    query,
    products,
    changeFilter,
  ]);

  /**
   * Цвет больше не встречается в группах под фильтром состояния (например,
   * последнюю обработали) — сбрасываем фильтр цвета. Поиск не учитываем,
   * чтобы цвет не слетал, пока печатают запрос.
   */
  const hasColorFilter = colorFilter.size > 0;
  const colorFilterEmpty = useMemo(() => {
    if (!hasColorFilter || isLoading || products.size === 0) return false;
    const scopeId = openedCategoryPageId ?? categoryFilter;
    const scope =
      scopeId === null
        ? sections
        : sections.filter((section) => section.id === scopeId);
    return !scope.some((section) =>
      filterByChange(section.clusters, changeFilter, products).some(
        (cluster) => matchesClusterFilter(cluster, "", colorFilter, products),
      ),
    );
  }, [
    hasColorFilter,
    isLoading,
    openedCategoryPageId,
    categoryFilter,
    sections,
    changeFilter,
    colorFilter,
    products,
  ]);
  useEffect(() => {
    if (colorFilterEmpty) setColorFilter([]);
  }, [colorFilterEmpty, setColorFilter]);

  const categoryPage = useMemo(
    () => paginate(filteredSections, page, pageSize),
    [filteredSections, page, pageSize],
  );
  const openedPageSection = openedPage?.section ?? null;

  const selectedClusterIdList = useMemo(
    () => [...selectedClusterIds],
    [selectedClusterIds],
  );
  const selectedClusters = useMemo(
    () =>
      [...selectedClusterIds]
        .map((id) => clusters.get(id))
        .filter((cluster): cluster is CategoryCluster => cluster !== undefined),
    [selectedClusterIds, clusters],
  );
  const selectedProductCount = selectedClusters.reduce(
    (sum, cluster) => sum + cluster.productIds.length,
    0,
  );
  const selectedCategoryCount = new Set(
    selectedClusters.map((cluster) => {
      if (cluster.targetCategoryId) return cluster.targetCategoryId;
      const categories = clusterCategories(cluster, products);
      return categories.length > 1
        ? ATTENTION_SECTION_ID
        : categories[0]?.id ?? "";
    }),
  ).size;
  const selectedMixed = selectedClusters.filter(
    (cluster) => clusterCategories(cluster, products).length > 1,
  ).length;
  const allSelectedReviewed =
    selectedClusters.length > 0 &&
    selectedClusters.every((cluster) => cluster.reviewed);
  const openedClusterData =
    openedClusterId === null ? null : clusters.get(openedClusterId) ?? null;

  const isSectionExpanded = (section: CategorySection) =>
    Boolean(query) || colorFilter.size > 0 || !collapsedSections.has(section.id);

  const handleUndo = async () => {
    if (isUndoing) return;
    setIsUndoing(true);
    try {
      const ok = await undo();
      notify(
        ok ? "Останню дію скасовано" : "Більше немає що скасовувати",
        ok ? "success" : "error",
      );
    } finally {
      setIsUndoing(false);
    }
  };

  const openCategoryPage = useCallback(
    (sectionId: string) => {
      setCategoryFilter(null);
      setOpenedCategoryPageId(sectionId);
      mainRef.current?.scrollTo({ top: 0 });
    },
    [setCategoryFilter, setOpenedCategoryPageId],
  );

  const handleExport = async () => {
    if (!activeDataset) return;
    setIsExporting(true);
    try {
      const count = await exportUnifiedXlsx(
        [...products.values()],
        activeDataset.name,
        { flow: "categories", clusters: [...clusters.values()] },
      );
      if (count === 0) notify("Немає змінених категорій для експорту", "error");
      else notify(`Експортовано змінених товарів: ${count}`, "success");
    } catch {
      notify("Не вдалося сформувати XLSX", "error");
    } finally {
      setIsExporting(false);
    }
  };

  const runTransition = async () => {
    if (isTransitioning) return;
    setIsTransitioning(true);
    try {
      const wasLocked = locked;
      const datasetId = await transitionToGrouping();
      if (datasetId === null) {
        notify("Не вдалося перейти до групування", "error");
        return;
      }
      if (!wasLocked) {
        notify("Категорії застосовано. Переходимо до групування.", "success");
      }
      openWorkspaceMode("grouping");
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "Не вдалося перейти до групування",
        "error",
      );
    } finally {
      setIsTransitioning(false);
    }
  };

  const handleTransition = () => {
    if (!activeDataset) return;
    if (!locked && counters.attention > 0) {
      setTransitionOpen(true);
      return;
    }
    void runTransition();
  };


  const handleUnlock = async () => {
    const ok = await unlockCategories();
    notify(
      ok
        ? "Категорії розблоковано, групування видалено"
        : "Не вдалося розблокувати категорії",
      ok ? "success" : "error",
    );
  };

  const handleClearUserCategories = async () => {
    const count = await clearUserCategories();
    setClearUserCategoriesOpen(false);
    if (count > 0) {
      notify(`Видалено доданих вами категорій: ${count}`, "success");
    } else {
      notify("Немає доданих вами категорій для очищення", "default");
    }
  };

  const handleBulkMove = async () => {
    if (!bulkTargetId || selectedClusterIds.size === 0) return;
    // Ищем в списке для выбора: туда входит и общий справочник, поэтому
    // перенос работает и в категорию, которой нет в этом файле.
    const category = pickerCategories.find((item) => item.id === bulkTargetId);
    if (!category) {
      notify("Категорію не знайдено в довіднику", "error");
      return;
    }
    const count = await moveClustersToCategory(
      [...selectedClusterIds],
      category.id,
      category.title,
    );
    if (count === 0) {
      notify("Не вдалося перенести групи", "error");
      return;
    }
    notify(
      `${groupsLabel(count)} перенесено в «${category.title}»`,
      "success",
    );
    setBulkTargetId("");
  };

  const handleSetReviewed = useCallback(
    async (clusterIds: number[], reviewed: boolean) => {
      try {
        return await setClustersReviewed(clusterIds, reviewed);
      } catch {
        notify("Не вдалося зберегти позначку", "error");
        return 0;
      }
    },
    [setClustersReviewed],
  );
  // Без уведомления: отметка видна на карточке, а ставят их подряд.
  const handleCardReviewed = useCallback(
    (clusterId: number, reviewed: boolean) => {
      void handleSetReviewed([clusterId], reviewed);
    },
    [handleSetReviewed],
  );

  const handleBulkReviewed = async () => {
    const reviewed = !allSelectedReviewed;
    const count = await handleSetReviewed([...selectedClusterIds], reviewed);
    if (count === 0) return;
    notify(
      reviewed
        ? `Позначено перевіреними: ${groupsLabel(count)}`
        : `Позначку знято: ${groupsLabel(count)}`,
      "success",
    );
  };

  const handleBulkMerge = async () => {
    if (sharedCategoryId(selectedClusters, products) === null) {
      notify(
        "Групи в різних категоріях — спочатку перенесіть їх в одну",
        "error",
      );
      return;
    }
    const size = selectedClusterIds.size;
    const count = await mergeClusterSets([[...selectedClusterIds]]);
    if (count > 0) notify(`${groupsLabel(size)} об’єднано в одну`, "success");
    else notify("Не вдалося об’єднати групи", "error");
  };

  const handleSplit = async (clusterId: number) => {
    const ok = await splitClusterByCategory(clusterId);
    if (!ok) {
      notify("У групі лише одна категорія", "error");
      return;
    }
    notify("Групу розділено за категоріями", "success");
    setOpenedClusterId(null);
  };

  const handleDetach = async (clusterId: number, productIds: number[]) => {
    const ok = await detachProducts(clusterId, productIds);
    if (ok) notify("Товари відокремлено", "success");
    else notify("Виберіть частину товарів групи, а не всі", "error");
    if (ok) setOpenedClusterId(null);
  };

  const handleMerge = async (firstId: number, secondId: number) => {
    const first = clusters.get(firstId);
    const second = clusters.get(secondId);
    const targetId =
      first && second
        ? first.number <= second.number
          ? first.id
          : second.id
        : firstId;

    const ok = await mergeClusters(firstId, secondId);
    if (!ok) {
      notify("Не вдалося об’єднати групи", "error");
      return;
    }
    notify("Групи об’єднано", "success");
    setOpenedClusterId(targetId);
  };

  const handleSetTarget = async (
    clusterId: number,
    categoryId: string,
    categoryTitle: string,
  ) => {
    const ok = await setClusterTarget(clusterId, categoryId, categoryTitle);
    if (ok) notify(`Групу перенесено в «${categoryTitle}»`, "success");
    else notify("Не вдалося змінити категорію", "error");
  };

  return (
    <div className="ambient flex h-dvh overflow-hidden text-foreground lg:gap-2 lg:p-2">
      <WorkspaceSidebar
        mode="categories"
        open={sidebarOpen}
        collapsed={sidebarCollapsed}
        onClose={() => setSidebarOpen(false)}
        onImport={() => setChooserOpen(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader
          title={activeDataset?.name ?? "Категорії"}
          meta={
            activeDataset ? (
              <CategoryHeaderMeta
                categories={categories.length}
                clusters={counters.clusters}
                products={counters.products}
                attention={counters.attention}
              />
            ) : (
              "Крок 1 — перевірка категорій перед групуванням"
            )
          }
          onOpenSidebar={() => setSidebarOpen(true)}
          onToggleSidebar={toggleSidebarCollapsed}
          sidebarCollapsed={sidebarCollapsed}
          steps={
            activeDataset ? (
              <FlowSteps
                current="categories"
                groupingReady={locked}
                onOpenGrouping={handleTransition}
              />
            ) : undefined
          }
          actions={
            <CategoryHeaderActions
              hasDataset={Boolean(activeDataset)}
              onImport={() => setChooserOpen(true)}
              onAddCategory={() => setAddCategoryOpen(true)}
              onExport={() => void handleExport()}
              canExport={
                Boolean(activeDataset) && counters.changedProducts > 0
              }
              isExporting={isExporting}
              onTransition={handleTransition}
              isTransitioning={isTransitioning}
              locked={locked}
              onUndo={() => void handleUndo()}
              canUndo={canUndo}
              isUndoing={isUndoing}
              onClearUserCategories={() => setClearUserCategoriesOpen(true)}
              canClearUserCategories={userCategories.length > 0}
            />
          }
          toolbar={
            activeDataset ? (
              <CategoryViewToolbar
                search={search}
                onSearchChange={setSearch}
                cardSize={cardSize}
                onCardSizeChange={setCardSize}
                categories={categoryFilterOptions}
                categoryFilter={categoryFilter}
                onCategoryFilterChange={setCategoryFilter}
                colors={colors}
                colorFilter={view.colorFilter}
                onColorFilterChange={setColorFilter}
                changeFilter={changeFilter}
                onChangeFilterChange={setChangeFilter}
                changeCounts={
                  openedPage
                    ? openedPage.counts
                    : {
                        all: counters.clusters,
                        pending: counters.pendingClusters,
                        changed: counters.changedClusters,
                        reviewed: counters.reviewedClusters,
                      }
                }
                onExpandAll={expandAll}
                onCollapseAll={collapseAll}
                showSectionControls={openedCategoryPageId === null}
              />
            ) : undefined
          }
        />

        <main
          ref={mainRef}
          onScroll={handleScroll}
          className="min-h-0 flex-1 overflow-y-auto bg-background lg:rounded-2xl lg:shadow-e2 lg:ring-1 lg:ring-hairline"
        >
          <div
            className={`mx-auto w-full max-w-[1440px] px-4 py-4 ${
              selectedClusterIds.size > 0 ? "pb-32" : ""
            }`}
          >
            {activeDataset && locked ? (
              <LockedBanner
                onUnlock={() => void handleUnlock()}
                isBusy={isTransitioning || isLoading}
              />
            ) : null}
            {activeDataset && mergeSets.length > 0 ? (
              <div className="mb-2 flex flex-wrap items-center gap-3 rounded-2xl bg-card py-2 pr-2 pl-4 shadow-e1 ring-1 ring-hairline">
                <p className="min-w-0 flex-1 text-sm">
                  <span className="font-medium">
                    Можливо, одна модель: {setsLabel(mergeSets.length)} груп
                  </span>
                  <span className="text-muted-foreground">
                    {" "}
                    · спільний артикул або код у назві
                  </span>
                </p>
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={() => setMergeSetsOpen(true)}
                >
                  <HugeiconsIcon icon={GitMergeIcon} data-icon="inline-start" />
                  Переглянути й об’єднати
                </Button>
              </div>
            ) : null}
            {!activeDataset ? (
              <Empty className="bg-card py-12 shadow-e2 ring-1 ring-hairline">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <HugeiconsIcon icon={FileImportIcon} />
                  </EmptyMedia>
                  <EmptyTitle>Файл не завантажено</EmptyTitle>
                  <EmptyDescription>
                    Завантажте CSV — товари згрупуються за фото без урахування
                    категорій, щоб було видно однакові моделі в різних
                    категоріях.
                  </EmptyDescription>
                </EmptyHeader>
                <Button onClick={() => setChooserOpen(true)}>
                  <HugeiconsIcon icon={FileImportIcon} data-icon="inline-start" />
                  Завантажити CSV
                </Button>
              </Empty>
            ) : openedCategoryPageId !== null ? (
              <>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setOpenedCategoryPageId(null)}
                  >
                    <HugeiconsIcon
                      icon={ArrowLeft01Icon}
                      data-icon="inline-start"
                    />
                    До категорій
                  </Button>
                </div>

                {openedPageSection ? (
                  <CategorySectionBlock
                    section={openedPageSection}
                    expanded
                    pageMode
                    emptyLabel={
                      changeFilter !== "all" || query || colorFilter.size > 0
                        ? "Немає груп за цим фільтром."
                        : undefined
                    }
                    groupPage={
                      groupPages[openedPageSection.id] ?? 1
                    }
                    groupPageSize={
                      groupPageSizes[openedPageSection.id] ?? 25
                    }
                    products={products}
                    selectedClusterIds={selectedClusterIds}
                    modelLinks={modelLinks}
                    cardSize={cardSize}
                    colorFilter={colorFilter}
                    onToggleSection={toggleSection}
                    onToggleSelect={toggleClusterSelection}
                    onOpen={setOpenedClusterId}
                    onSetReviewed={locked ? undefined : handleCardReviewed}
                    onAddSelection={addClusterSelection}
                    onRemoveSelection={removeClusterSelection}
                    onGroupPageChange={setGroupPage}
                    onGroupPageSizeChange={setGroupPageSize}
                  />
                ) : (
                  <Empty className="bg-card py-12 shadow-e2 ring-1 ring-hairline">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <HugeiconsIcon icon={FileImportIcon} />
                      </EmptyMedia>
                      <EmptyTitle>Категорію не знайдено</EmptyTitle>
                      <EmptyDescription>
                        Поверніться до списку категорій.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                )}
              </>
            ) : filteredSections.length === 0 &&
              (changeFilter !== "all" || query || colorFilter.size > 0) ? (
              <Empty className="bg-card py-12 shadow-e2 ring-1 ring-hairline">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <HugeiconsIcon icon={CheckmarkCircle01Icon} />
                  </EmptyMedia>
                  <EmptyTitle>
                    {changeFilter === "pending" &&
                    !query &&
                    !categoryFilter &&
                    colorFilter.size === 0
                      ? "Усі групи оброблено"
                      : "Немає груп за цим фільтром"}
                  </EmptyTitle>
                </EmptyHeader>
                <Button variant="outline" onClick={resetFilters}>
                  Показати всі групи
                </Button>
              </Empty>
            ) : (
              <>
                <GroupPagination
                  page={categoryPage.page}
                  totalPages={categoryPage.totalPages}
                  start={categoryPage.start}
                  end={categoryPage.end}
                  totalItems={categoryPage.totalItems}
                  pageSize={pageSize}
                  itemsLabel="Категорії"
                  onPageChange={setCategoryPage}
                  onPageSizeChange={setCategoryPageSize}
                />

                <div className="mt-3 flex flex-col gap-2">
                  {categoryPage.items.map((section) => (
                    <CategorySectionBlock
                      key={section.id}
                      section={section}
                      expanded={isSectionExpanded(section)}
                      groupPage={groupPages[section.id] ?? 1}
                      groupPageSize={groupPageSizes[section.id] ?? 25}
                      products={products}
                      selectedClusterIds={selectedClusterIds}
                      modelLinks={modelLinks}
                      cardSize={cardSize}
                      colorFilter={colorFilter}
                      onToggleSection={toggleSection}
                      onToggleSelect={toggleClusterSelection}
                      onOpen={setOpenedClusterId}
                      onSetReviewed={locked ? undefined : handleCardReviewed}
                      onOpenPage={openCategoryPage}
                      onAddSelection={addClusterSelection}
                      onRemoveSelection={removeClusterSelection}
                      onGroupPageChange={setGroupPage}
                      onGroupPageSizeChange={setGroupPageSize}
                    />
                  ))}
                </div>

                <GroupPagination
                  page={categoryPage.page}
                  totalPages={categoryPage.totalPages}
                  start={categoryPage.start}
                  end={categoryPage.end}
                  totalItems={categoryPage.totalItems}
                  pageSize={pageSize}
                  showPageSize={false}
                  hideWhenSinglePage
                  itemsLabel="Категорії"
                  onPageChange={setCategoryPage}
                  onPageSizeChange={setCategoryPageSize}
                />
              </>
            )}
          </div>
        </main>
      </div>

      {selectedClusterIds.size > 0 && !locked ? (
        <div
          ref={selectionBarRef}
          className={`pointer-events-none fixed right-0 bottom-4 left-0 z-20 px-4 ${
            // Свёрнутый сайдбар на lg скрыт целиком — отступ под него не нужен.
            sidebarCollapsed ? "" : "lg:left-[18.5rem]"
          }`}
        >
          <div className="pointer-events-auto mx-auto flex w-full max-w-5xl animate-in flex-wrap items-center gap-2 rounded-2xl bg-popover/85 px-3 py-2.5 shadow-e4 ring-1 ring-hairline backdrop-blur-xl backdrop-saturate-150 duration-300 ease-spring fade-in-0 slide-in-from-bottom-4">
            <span className="min-w-0 basis-full text-sm">
              <span className="font-medium">
                Вибрано {groupsLabel(selectedClusterIds.size)}
              </span>
              <span className="text-muted-foreground">
                {" "}
                · {productsLabel(selectedProductCount)} ·{" "}
                {categoriesLabel(selectedCategoryCount)}
              </span>
              {selectedMixed > 0 ? (
                <span className="block text-xs text-destructive">
                  Серед вибраних є {selectedMixed} змішаних груп — вони будуть
                  повністю перенесені в одну категорію.
                </span>
              ) : null}
            </span>
            <CategoryPicker
              categories={pickerCategories}
              value={bulkTargetId}
              onChange={setBulkTargetId}
              placeholder="— Перенести в категорію —"
              ariaLabel="Категорія для перенесення"
              className="min-w-44 flex-1 basis-44"
            />
            <Button
              onClick={() => void handleBulkMove()}
              disabled={!bulkTargetId}
            >
              Перенести
            </Button>
            {selectedClusterIds.size > 1 ? (
              <Button
                variant="outline"
                onClick={() => void handleBulkMerge()}
                title="Зробити з вибраних груп одну"
              >
                <HugeiconsIcon icon={GitMergeIcon} data-icon="inline-start" />
                Об’єднати
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={() => void handleBulkReviewed()}
            >
              <HugeiconsIcon
                icon={CheckmarkCircle01Icon}
                data-icon="inline-start"
              />
              {allSelectedReviewed ? "Зняти «Перевірено»" : "Перевірено"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setBulkTargetId("");
                clearClusterSelection();
              }}
            >
              Очистити
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setBulkTargetId("");
                setBulkProductsOpen(true);
              }}
            >
              <HugeiconsIcon icon={Search01Icon} data-icon="inline-start" />
              Назви й колір
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setBulkTargetId("");
                setBulkColorOpen(true);
              }}
            >
              <HugeiconsIcon icon={PaintBoardIcon} data-icon="inline-start" />
              Змінити кольори
            </Button>
          </div>
        </div>
      ) : null}

      <MergeSetsDialog
        open={mergeSetsOpen}
        onOpenChange={setMergeSetsOpen}
        sets={mergeSets}
        categories={pickerCategories}
      />
      <BulkColorDialog
        open={bulkColorOpen}
        onOpenChange={setBulkColorOpen}
        clusterIds={[...selectedClusterIds]}
        // Цвета поменяли — прежний фильтр по цвету уже не о том.
        onSaved={resetColorFilter}
      />
      <BulkProductsDialog
        open={bulkProductsOpen}
        onOpenChange={setBulkProductsOpen}
        clusterIds={selectedClusterIdList}
        // Цвета поменяли — прежний фильтр по цвету уже не о том.
        onSaved={resetColorFilter}
      />

      <CategoryGroupDialog
        key={
          openedClusterData
            ? `${openedClusterData.id}-${openedClusterData.productIds.length}`
            : "none"
        }
        cluster={openedClusterData}
        products={products}
        categories={pickerCategories}
        links={
          openedClusterData
            ? modelLinks.get(openedClusterData.id) ?? []
            : []
        }
        cardSize={cardSize}
        readOnly={locked}
        open={openedClusterData !== null}
        onOpenChange={(open) => {
          if (!open) setOpenedClusterId(null);
        }}
        onSetTarget={(categoryId, categoryTitle) => {
          if (openedClusterData) {
            void handleSetTarget(
              openedClusterData.id,
              categoryId,
              categoryTitle,
            );
          }
        }}
        onSplit={() => {
          if (openedClusterData) void handleSplit(openedClusterData.id);
        }}
        onDetach={(productIds) => {
          if (openedClusterData) {
            void handleDetach(openedClusterData.id, productIds);
          }
        }}
        onSetReviewed={(reviewed) => {
          if (!openedClusterData) return;
          const { id } = openedClusterData;
          void handleSetReviewed([id], reviewed).then((count) => {
            // С группой закончили — окно больше не нужно.
            if (count > 0 && reviewed) setOpenedClusterId(null);
          });
        }}
        onMerge={(otherId) => {
          if (openedClusterData) {
            void handleMerge(openedClusterData.id, otherId);
          }
        }}
      />

      <ImportChooser
        open={chooserOpen}
        onOpenChange={setChooserOpen}
        onChoose={(mode) => {
          setChooserOpen(false);
          // Файл выбирается на этом экране, а режим переключается только
          // после успешной загрузки, как и в обратную сторону.
          if (mode === "categories") setImportOpen(true);
          else setGroupingImportOpen(true);
        }}
      />
      <ImportDialog
        open={groupingImportOpen || extensionImport !== null}
        onOpenChange={(open) => {
          if (!open && extensionImport) clearExtensionImport();
          setGroupingImportOpen(open);
        }}
        prefill={extensionImport ?? undefined}
        onImported={() => {
          groupingImportRef.current.imported = true;
        }}
        onShowSuggestions={() => {
          groupingImportRef.current.suggestions = true;
        }}
        onCloseComplete={() => {
          const { imported, suggestions } = groupingImportRef.current;
          groupingImportRef.current = { imported: false, suggestions: false };
          if (!imported) return;
          if (suggestions) usePendingSuggestions.getState().request();
          openWorkspaceMode("grouping");
        }}
      />
      <CategoryImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
      />
      <AddCategoryDialog
        open={addCategoryOpen}
        onOpenChange={setAddCategoryOpen}
      />


      <AlertDialog open={transitionOpen} onOpenChange={setTransitionOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Є нерозв’язані групи</AlertDialogTitle>
            <AlertDialogDescription>
              {counters.attention} груп містять товари з різних категорій і ще
              не мають однієї цільової категорії. Можна перейти далі — тоді
              товари залишаться у своїх поточних категоріях, але краще
              розв’язати ці групи.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Повернутися</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setTransitionOpen(false);
                void runTransition();
              }}
            >
              Перейти все одно
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={clearUserCategoriesOpen}
        onOpenChange={setClearUserCategoriesOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Очистити додані категорії?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogDescription>
            Будуть видалені лише категорії, які ви додали вручну (разом:
            {userCategories.length}). Категорії з загального справочника
            сервісу не зачіпаються. Дію не можна скасувати.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Скасувати</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleClearUserCategories}>
              Очистити
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {isLoading || isTransitioning ? (
        <div className="pointer-events-none fixed right-4 bottom-4 rounded-2xl bg-popover/85 px-3.5 py-2 text-sm text-muted-foreground shadow-e4 ring-1 ring-hairline backdrop-blur-xl">
          Обробка…
        </div>
      ) : null}

      <Toaster />
    </div>
  );
}
