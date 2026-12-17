"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowExpand01Icon,
  GitMergeIcon,
  ImageNotFound01Icon,
} from "@hugeicons/core-free-icons";

import { CategoryPicker } from "@/components/categories/category-picker";
import { GroupPagination } from "@/components/groups/group-pagination";
import { ProductImageLightbox } from "@/components/groups/product-image-lightbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { splitProductsByColor } from "@/lib/category/color-blocks";
import {
  clusterCategoryLabel,
  type MergeSet,
  type MergeSetKind,
} from "@/lib/category/links";
import { paginate, type PageSize } from "@/lib/pagination";
import { groupsLabel, productsLabel, setsLabel } from "@/lib/plural";
import { cardImageUrl } from "@/lib/product-images";
import { toggleInSet } from "@/lib/set";
import {
  clusterCategories,
  sharedCategoryId,
  useCategoryStore,
} from "@/lib/store/category-store";
import { notify } from "@/lib/store/toast-store";
import type { CategoryCluster, CategoryRef, Product } from "@/lib/types";

const KIND_HINT: Record<MergeSetKind, string> = {
  article: "У цих груп спільний артикул або модель — найчастіше це один товар у різних кольорах.",
  title: "У назвах однаковий код. Він буває і в різних товарів, тому дивіться на фото.",
};

/** Группа в наборе: клик отмечает её для объединения. */
function ClusterTile({
  cluster,
  products,
  picked,
  onToggle,
}: {
  cluster: CategoryCluster;
  products: Map<number, Product>;
  picked: boolean;
  onToggle: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const members = cluster.productIds.flatMap((id) => products.get(id) ?? []);
  const cover = members.find((product) => product.imageUrls.length > 0);
  const url = cover?.imageUrls[0];
  const colors = splitProductsByColor(members).map((block) => block.label);
  const category = clusterCategoryLabel(cluster, products);

  return (
    <div
      className={`relative flex flex-col overflow-hidden rounded-xl bg-card shadow-e1 ${
        picked ? "ring-2 ring-primary/80" : "ring-1 ring-hairline"
      }`}
    >
      <label className="flex flex-1 cursor-pointer flex-col">
        <span className="relative block aspect-square w-full bg-white dark:bg-muted">
          {url && !failed ? (
            <Image
              src={cardImageUrl(url)}
              alt=""
              fill
              sizes="200px"
              className="object-contain"
              unoptimized
              loading="lazy"
              onError={() => setFailed(true)}
            />
          ) : (
            <span className="flex size-full items-center justify-center text-muted-foreground">
              <HugeiconsIcon icon={ImageNotFound01Icon} className="size-6" />
            </span>
          )}
          <span className="absolute top-2 left-2 flex rounded-lg bg-background/75 p-[5px] shadow-e1 ring-1 ring-hairline">
            <Checkbox
              checked={picked}
              onCheckedChange={onToggle}
              aria-label={`Вибрати групу ${cluster.title}`}
            />
          </span>
        </span>
        <span className="flex flex-col gap-1.5 p-2.5">
          <span
            className="line-clamp-3 text-xs leading-snug font-medium break-words"
            title={cluster.title}
          >
            {cluster.title}
          </span>
          <Badge
            variant="outline"
            className="max-w-full justify-start truncate"
            title={category}
          >
            {category}
          </Badge>
          <span
            className="truncate text-xs text-muted-foreground"
            title={colors.join(", ")}
          >
            {productsLabel(members.length)} · {colors.join(", ")}
          </span>
        </span>
      </label>
      {cover && !failed ? (
        <button
          type="button"
          onClick={() => setZoomed(true)}
          className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-lg bg-background/75 text-muted-foreground shadow-e1 ring-1 ring-hairline outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40"
          aria-label="Збільшити фото"
          title="Збільшити фото"
        >
          <HugeiconsIcon icon={ArrowExpand01Icon} className="size-3.5" />
        </button>
      ) : null}
      {zoomed && cover ? (
        <ProductImageLightbox
          images={cover.imageUrls}
          title={cluster.title}
          initialIndex={0}
          onClose={() => setZoomed(false)}
        />
      ) : null}
    </div>
  );
}

/** Категория, в которой больше всего товаров отмеченных групп. */
function mainCategoryId(
  clusters: CategoryCluster[],
  products: Map<number, Product>,
): string {
  const counts = new Map<string, number>();
  for (const cluster of clusters) {
    const categories = cluster.targetCategoryId
      ? [{ id: cluster.targetCategoryId, count: cluster.productIds.length }]
      : clusterCategories(cluster, products);
    for (const { id, count } of categories) {
      counts.set(id, (counts.get(id) ?? 0) + count);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

/** Отмеченные группы в разных категориях: сначала перенос в одну. */
function MoveToOneCategory({
  suggestedId,
  categories,
  disabled,
  onMove,
}: {
  suggestedId: string;
  categories: CategoryRef[];
  disabled: boolean;
  onMove: (category: CategoryRef) => void;
}) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const category = categories.find(
    (item) => item.id === (chosenId ?? suggestedId),
  );
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-destructive/5 p-2">
      <span className="min-w-0 flex-1 text-xs text-destructive">
        Позначені групи в різних категоріях. Щоб об’єднати, спочатку перенесіть
        їх в одну.
      </span>
      <CategoryPicker
        categories={categories}
        value={category?.id ?? ""}
        onChange={setChosenId}
        ariaLabel="Категорія для позначених груп"
        className="w-72"
      />
      <Button
        variant="outline"
        onClick={() => category && onMove(category)}
        // Без id категорию выбрать нельзя: это товары без категории.
        disabled={!category?.id || disabled}
      >
        Перенести
      </Button>
    </div>
  );
}

/**
 * Похожие группы наборами: отметить те, что на самом деле одна модель, и
 * объединить сразу во всех наборах. Заранее ничего не отмечено — общий код
 * бывает и у разных товаров.
 */
export function MergeSetsDialog({
  open,
  onOpenChange,
  sets,
  categories,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sets: MergeSet[];
  /** Категории, в которые можно перенести группы. */
  categories: CategoryRef[];
}) {
  const clusters = useCategoryStore((state) => state.clusters);
  const products = useCategoryStore((state) => state.products);
  const mergeClusterSets = useCategoryStore((state) => state.mergeClusterSets);
  const moveClustersToCategory = useCategoryStore(
    (state) => state.moveClustersToCategory,
  );
  const markNotSame = useCategoryStore((state) => state.markNotSame);

  const [chosenKind, setChosenKind] = useState<MergeSetKind>("article");
  const [pickedIds, setPickedIds] = useState<Set<number>>(new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(25);
  const [isSaving, setIsSaving] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const byKind = {
    article: sets.filter((set) => set.kind === "article"),
    title: sets.filter((set) => set.kind === "title"),
  };
  const otherKind = chosenKind === "article" ? "title" : "article";
  const kind =
    byKind[chosenKind].length === 0 && byKind[otherKind].length > 0
      ? otherKind
      : chosenKind;
  const sheet = paginate(byKind[kind], page, pageSize);

  const pickedOf = (set: MergeSet) =>
    set.clusterIds.filter((id) => pickedIds.has(id));
  const clustersOf = (ids: number[]) =>
    ids.flatMap((id) => clusters.get(id) ?? []);
  const isSameCategory = (ids: number[]) =>
    sharedCategoryId(clustersOf(ids), products) !== null;
  const pickedSets = byKind[kind]
    .map(pickedOf)
    .filter((picked) => picked.length > 1);
  const readySets = pickedSets.filter(isSameCategory);
  const blockedCount = pickedSets.length - readySets.length;

  const pageIds = sheet.items.flatMap((set) => set.clusterIds);
  const pagePicked =
    pageIds.length > 0 && pageIds.every((id) => pickedIds.has(id));

  const setPicked = (ids: number[], picked: boolean) =>
    setPickedIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (picked) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const goTo = (value: number) => {
    setPage(value);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const run = async (action: () => Promise<void>) => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await action();
    } catch {
      notify("Не вдалося зберегти зміни", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const merge = (idSets: number[][]) =>
    run(async () => {
      const size = idSets.reduce((sum, ids) => sum + ids.length, 0);
      const count = await mergeClusterSets(idSets);
      if (count === 0) return;
      setPicked(idSets.flat(), false);
      notify(`Об’єднано ${groupsLabel(size)} → ${count}`, "success");
    });

  const move = (ids: number[], category: CategoryRef) =>
    run(async () => {
      const count = await moveClustersToCategory(
        ids,
        category.id,
        category.title,
      );
      if (count > 0) {
        notify(
          `${groupsLabel(count)} перенесено в «${category.title}»`,
          "success",
        );
      }
    });

  const dismiss = (set: MergeSet) =>
    run(async () => {
      await markNotSame(set.clusterIds);
      setPicked(set.clusterIds, false);
    });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(next) => {
        if (next) return;
        setPickedIds(new Set());
        setPage(1);
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-3 overflow-hidden sm:max-w-7xl">
        <DialogHeader>
          <DialogTitle className="pr-8">Можливо, одна модель</DialogTitle>
          <DialogDescription>
            Позначте групи, які треба об’єднати, — можна одразу в кількох
            наборах. {sets.length > 0 ? KIND_HINT[kind] : ""}
          </DialogDescription>
        </DialogHeader>

        {sets.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            Схожих груп більше немає.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                size="sm"
                label="За чим схожі"
                value={kind}
                onChange={(value) => {
                  setChosenKind(value);
                  setPickedIds(new Set());
                  goTo(1);
                }}
                options={[
                  {
                    value: "article",
                    label: "Спільний артикул",
                    count: byKind.article.length,
                  },
                  {
                    value: "title",
                    label: "Код у назві",
                    count: byKind.title.length,
                  },
                ]}
              />
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={() => setPicked(pageIds, !pagePicked)}
              >
                {pagePicked ? "Зняти вибір" : "Вибрати всі на сторінці"}
              </Button>
            </div>

            <div
              ref={scrollRef}
              className="-mr-2 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-px pr-2"
            >
              {sheet.items.map((set) => {
                const picked = pickedOf(set);
                const blocked = picked.length > 1 && !isSameCategory(picked);
                const allPicked = picked.length === set.clusterIds.length;
                return (
                  <section
                    key={set.clusterIds[0]}
                    className="flex flex-col gap-2 rounded-xl bg-well p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 flex-1 truncate text-sm">
                        <span className="font-medium">
                          {set.keys.slice(0, 3).join(", ")}
                          {set.keys.length > 3 ? "…" : ""}
                        </span>
                        <span className="text-muted-foreground">
                          {" "}
                          · {groupsLabel(set.clusterIds.length)}
                        </span>
                      </p>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void dismiss(set)}
                        disabled={isSaving}
                        title="Більше не пропонувати об’єднати ці групи"
                      >
                        Різні товари
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setPicked(set.clusterIds, !allPicked)}
                      >
                        {allPicked ? "Зняти вибір" : "Вибрати всі"}
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void merge([picked])}
                        disabled={picked.length < 2 || blocked || isSaving}
                      >
                        Об’єднати
                        {picked.length > 1 ? ` ${picked.length}` : ""}
                      </Button>
                    </div>
                    {blocked ? (
                      <MoveToOneCategory
                        suggestedId={mainCategoryId(
                          clustersOf(picked),
                          products,
                        )}
                        categories={categories}
                        disabled={isSaving}
                        onMove={(category) => void move(picked, category)}
                      />
                    ) : null}
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2">
                      {set.clusterIds.map((id) => {
                        const cluster = clusters.get(id);
                        return cluster ? (
                          <ClusterTile
                            key={id}
                            cluster={cluster}
                            products={products}
                            picked={pickedIds.has(id)}
                            onToggle={() =>
                              setPickedIds((current) => toggleInSet(current, id))
                            }
                          />
                        ) : null;
                      })}
                    </div>
                  </section>
                );
              })}
            </div>

            {sheet.totalPages > 1 ? (
              <GroupPagination
                page={sheet.page}
                totalPages={sheet.totalPages}
                start={sheet.start}
                end={sheet.end}
                totalItems={sheet.totalItems}
                pageSize={pageSize}
                itemsLabel="Набори"
                onPageChange={goTo}
                onPageSizeChange={(value) => {
                  setPageSize(value);
                  goTo(1);
                }}
              />
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
              <span className="text-sm text-muted-foreground">
                {readySets.length > 0
                  ? `Буде об’єднано: ${setsLabel(readySets.length)}`
                  : blockedCount === 0
                    ? "Позначте хоча б дві групи в наборі"
                    : ""}
                {blockedCount > 0 ? (
                  <span className="text-destructive">
                    {readySets.length > 0 ? " · " : ""}
                    {setsLabel(blockedCount)} у різних категоріях — спочатку
                    перенесіть
                  </span>
                ) : null}
              </span>
              <Button
                className="ml-auto"
                onClick={() => void merge(readySets)}
                disabled={readySets.length === 0 || isSaving}
              >
                <HugeiconsIcon icon={GitMergeIcon} data-icon="inline-start" />
                {isSaving ? "Об’єдную…" : "Об’єднати позначені"}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
