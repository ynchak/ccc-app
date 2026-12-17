"use client";

import { useMemo, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  CheckmarkCircle01Icon,
  Link01Icon,
  Scissor01Icon,
  SquareLock02Icon,
} from "@hugeicons/core-free-icons";

import { CategoryPicker } from "@/components/categories/category-picker";
import {
  ProductsTable,
  ReplaceBar,
} from "@/components/categories/cluster-products-editor";
import {
  DiscardChangesDialog,
  ProductsEditorFooter,
} from "@/components/categories/products-editor-footer";
import { useProductsEditor } from "@/components/categories/use-products-editor";
import { ProductCard } from "@/components/groups/product-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cardGridStyle, type CardWidth } from "@/lib/card-size";
import type { ModelLink } from "@/lib/category/links";
import { productsLabel } from "@/lib/plural";
import {
  clusterCategories,
  isCategoryChanged,
  sharedCategoryId,
  targetCategoryFor,
  useCategoryStore,
} from "@/lib/store/category-store";
import type { CategoryCluster, CategoryRef, Product } from "@/lib/types";

/** Превью другой группы, с которой предлагается объединение. */
function ModelLinkCard({
  link,
  products,
  currentCount,
  cardSize,
  onMerge,
  sameCategory,
  disabled = false,
}: {
  link: ModelLink;
  products: Map<number, Product>;
  currentCount: number;
  cardSize: CardWidth;
  onMerge: () => void;
  /** Группы разных категорий не объединяются. */
  sameCategory: boolean;
  disabled?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const targetProducts = link.productIds
    .map((productId) => products.get(productId))
    .filter((product): product is Product => product !== undefined)
    .sort((a, b) => a.order - b.order);
  const previewProducts = showAll ? targetProducts : targetProducts.slice(0, 2);
  const kindLabel =
    link.kind === "article"
      ? "спільний артикул"
      : link.kind === "mdg"
        ? "спільна модель"
        : "код у назві";

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-card p-3 shadow-e1 ring-1 ring-hairline">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">
            #{link.number} · {link.title}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {link.categoryTitle} · {productsLabel(link.productCount)} ·{" "}
            {kindLabel}: {link.key}
          </p>
          {sameCategory ? (
            <p className="text-xs text-muted-foreground">
              Після об’єднання:{" "}
              {productsLabel(currentCount + link.productCount)}
            </p>
          ) : (
            <p className="text-xs text-destructive">
              Різні категорії — спочатку перенесіть групи в одну
            </p>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onMerge}
          disabled={disabled || !sameCategory}
          title={disabled ? "Спочатку збережіть або скасуйте зміни" : undefined}
        >
          Об’єднати
        </Button>
      </div>

      <div
        className={`grid gap-2 ${showAll ? "max-h-[36rem] overflow-y-auto pr-1" : ""}`}
        style={cardGridStyle(cardSize)}
      >
        {previewProducts.map((product) => (
          <ProductCard key={product.id} product={product} mode="preview" />
        ))}
      </div>

      {targetProducts.length > 2 ? (
        <Button
          variant="ghost"
          size="xs"
          className="self-start"
          onClick={() => setShowAll((value) => !value)}
        >
          {showAll
            ? "Згорнути товари"
            : `Показати всі ${productsLabel(targetProducts.length)}`}
        </Button>
      ) : null}
    </div>
  );
}

/** Модальное окно группы: категория, правка названий и цветов, связи. */
export function CategoryGroupDialog({
  cluster,
  products,
  categories,
  links,
  cardSize,
  open,
  onOpenChange,
  onSetTarget,
  onSplit,
  onDetach,
  onMerge,
  onSetReviewed,
  readOnly = false,
}: {
  cluster: CategoryCluster | null;
  products: Map<number, Product>;
  categories: CategoryRef[];
  links: ModelLink[];
  cardSize: CardWidth;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSetTarget: (categoryId: string, categoryTitle: string) => void;
  onSplit: () => void;
  onDetach: (productIds: number[]) => void;
  onMerge: (otherClusterId: number) => void;
  onSetReviewed: (reviewed: boolean) => void;
  /** Категории зафиксированы: группу можно только смотреть. */
  readOnly?: boolean;
}) {
  const members = useMemo(
    () =>
      cluster
        ? cluster.productIds
            .map((id) => products.get(id))
            .filter((product): product is Product => product !== undefined)
            .sort((a, b) => a.order - b.order)
        : [],
    [cluster, products],
  );
  const categoryCounts = useMemo(
    () => (cluster ? clusterCategories(cluster, products) : []),
    [cluster, products],
  );
  const clusters = useCategoryStore((state) => state.clusters);
  const editProducts = useCategoryStore((state) => state.editProducts);
  const editor = useProductsEditor(members, (edits) =>
    cluster ? editProducts([cluster.id], edits) : Promise.resolve(0),
  );
  const { selectedIds, isDirty, isSaving } = editor;

  const fallbackTarget =
    cluster?.targetCategoryId ??
    (categoryCounts.length === 1 ? categoryCounts[0].id : "");
  const [draftCategoryId, setDraftCategoryId] = useState(fallbackTarget);
  const [confirmClose, setConfirmClose] = useState(false);

  if (!cluster) return null;

  const first = members[0];
  const mixed = categoryCounts.length > 1;
  const selectedCount = selectedIds.size;
  const canDetach = selectedCount > 0 && selectedCount < members.length;
  const target = first ? targetCategoryFor(cluster, first) : null;
  const currentCategoryId =
    categoryCounts.length === 1 ? categoryCounts[0].id : "";
  const canMove =
    Boolean(draftCategoryId) &&
    (cluster.targetCategoryId
      ? draftCategoryId !== cluster.targetCategoryId
      : mixed || draftCategoryId !== currentCategoryId);

  const handleMove = () => {
    if (!draftCategoryId) return;
    const category = categories.find((item) => item.id === draftCategoryId);
    // Окно не закрывается: после переноса обычно нужно поправить названия.
    onSetTarget(draftCategoryId, category?.title ?? draftCategoryId);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && isDirty) {
      setConfirmClose(true);
      return;
    }
    onOpenChange(next);
  };

  const dirtyHint = isDirty
    ? "Спочатку збережіть або скасуйте зміни"
    : undefined;

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          className="flex max-h-[calc(100dvh-2rem)] flex-col gap-3 overflow-hidden sm:max-w-7xl"
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              if (isDirty) void editor.save();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="pr-8">{cluster.title}</DialogTitle>
            <DialogDescription>
              Група #{cluster.number} · {productsLabel(members.length)}
              {first?.goodsArticle ? ` · арт. ${first.goodsArticle}` : ""}
            </DialogDescription>
          </DialogHeader>

          {/*
            Прокручивает обычный div: fieldset в Chrome не работает как
            контейнер прокрутки. fieldset disabled отключает все поля разом.
          */}
          <div className="-mr-2 min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pr-2">
            <fieldset
              disabled={readOnly}
              className="flex min-w-0 flex-col gap-3"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {categoryCounts.map((category) => (
                  <Badge
                    key={category.id || "no-category"}
                    variant={mixed ? "destructive" : "outline"}
                    title={category.id}
                  >
                    {category.title}
                    {mixed ? ` · ${category.count}` : ""}
                  </Badge>
                ))}
                {target &&
                members.some((product) =>
                  isCategoryChanged(cluster, product),
                ) ? (
                  <Badge variant="secondary">→ {target.title}</Badge>
                ) : null}
              </div>

              <div className="flex flex-wrap items-end gap-2 rounded-xl bg-well p-3">
                <div className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-muted-foreground">
                  <span>Категорія для всієї групи</span>
                  <CategoryPicker
                    categories={categories}
                    value={draftCategoryId}
                    onChange={setDraftCategoryId}
                    placeholder="Оберіть категорію"
                    ariaLabel="Категорія для всієї групи"
                  />
                </div>
                <Button onClick={handleMove} disabled={!canMove}>
                  Перенести групу
                </Button>
                {mixed ? (
                  <Button
                    variant="outline"
                    onClick={onSplit}
                    disabled={isDirty}
                    title={dirtyHint}
                  >
                    Розділити за категоріями
                  </Button>
                ) : null}
                {canDetach ? (
                  <Button
                    variant="outline"
                    onClick={() => onDetach([...selectedIds])}
                    disabled={isDirty}
                    title={dirtyHint}
                  >
                    <HugeiconsIcon
                      icon={Scissor01Icon}
                      data-icon="inline-start"
                    />
                    Відокремити вибрані ({selectedCount})
                  </Button>
                ) : null}
              </div>

              <ReplaceBar {...editor.replaceBarProps} />

              <ProductsTable {...editor.tableProps} />

              {links.length > 0 ? (
                <div className="flex flex-col gap-2 rounded-xl bg-well p-3">
                  <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                    <HugeiconsIcon icon={Link01Icon} className="size-3.5" />
                    Можливо, одна модель — перевірте, що саме об’єднаєте
                  </span>
                  {links.map((link) => (
                    <ModelLinkCard
                      key={`${link.clusterId}-${link.kind}-${link.key}`}
                      link={link}
                      products={products}
                      currentCount={members.length}
                      cardSize={cardSize}
                      onMerge={() => onMerge(link.clusterId)}
                      sameCategory={
                        sharedCategoryId(
                          [cluster, clusters.get(link.clusterId) ?? cluster],
                          products,
                        ) !== null
                      }
                      disabled={isDirty}
                    />
                  ))}
                </div>
              ) : null}
            </fieldset>
          </div>

          {readOnly ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3 text-sm text-muted-foreground">
              <HugeiconsIcon icon={SquareLock02Icon} className="size-4" />
              Категорії зафіксовано — файл уже передано в групування.
            </div>
          ) : (
            <ProductsEditorFooter editor={editor}>
              <Button
                variant="outline"
                aria-pressed={Boolean(cluster.reviewed)}
                onClick={() => onSetReviewed(!cluster.reviewed)}
                disabled={isDirty || isSaving}
                title={dirtyHint}
              >
                <HugeiconsIcon
                  icon={CheckmarkCircle01Icon}
                  data-icon="inline-start"
                />
                {cluster.reviewed ? "Зняти «Перевірено»" : "Перевірено"}
              </Button>
            </ProductsEditorFooter>
          )}
        </DialogContent>
      </Dialog>

      <DiscardChangesDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        dirtyCount={editor.dirtyCount}
        onDiscard={() => {
          setConfirmClose(false);
          editor.discard();
          onOpenChange(false);
        }}
      />
    </>
  );
}
