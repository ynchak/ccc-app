"use client";

import { useMemo, useRef, useState } from "react";

import {
  ProductsTable,
  ReplaceBar,
} from "@/components/categories/cluster-products-editor";
import {
  DiscardChangesDialog,
  ProductsEditorFooter,
} from "@/components/categories/products-editor-footer";
import { useProductsEditor } from "@/components/categories/use-products-editor";
import { GroupPagination } from "@/components/groups/group-pagination";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DEFAULT_PAGE_SIZE,
  paginate,
  type PageSize,
} from "@/lib/pagination";
import { groupsLabel, productsLabel } from "@/lib/plural";
import { sortProductIds } from "@/lib/product";
import { useCategoryStore } from "@/lib/store/category-store";
import type { Product } from "@/lib/types";

/**
 * Названия и цвета товаров сразу нескольких групп — та же таблица, что и
 * в окне одной группы. Замена и цвет блока действуют на все товары, а
 * строки показываются постранично: групп могут выбрать сотни.
 */
export function BulkProductsDialog({
  open,
  onOpenChange,
  clusterIds,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clusterIds: number[];
  /** После закрытия окна, если правки сохранили. */
  onSaved?: () => void;
}) {
  const clusters = useCategoryStore((state) => state.clusters);
  const products = useCategoryStore((state) => state.products);
  const editProducts = useCategoryStore((state) => state.editProducts);
  const clearClusterSelection = useCategoryStore(
    (state) => state.clearClusterSelection,
  );
  /** Идёт анимация закрытия: таблица ещё видна и не должна опустеть. */
  const [closing, setClosing] = useState(false);
  const savedRef = useRef(false);
  const active = open || closing;

  // Товары одной группы идут подряд.
  const members = useMemo<Product[]>(
    () =>
      active
        ? clusterIds.flatMap((clusterId) =>
            sortProductIds(
              clusters.get(clusterId)?.productIds ?? [],
              products,
            ).flatMap((id) => products.get(id) ?? []),
          )
        : [],
    [active, clusterIds, clusters, products],
  );
  const editor = useProductsEditor(members, async (edits) => {
    const count = await editProducts(clusterIds, edits);
    if (count > 0) savedRef.current = true;
    return count;
  });

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(DEFAULT_PAGE_SIZE);
  const [confirmClose, setConfirmClose] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(
    () =>
      paginate(
        editor.blocks.flatMap((block) => block.products),
        page,
        pageSize,
      ),
    [editor.blocks, page, pageSize],
  );
  const visibleIds = useMemo(
    () => new Set(rows.items.map((product) => product.id)),
    [rows],
  );

  const close = () => {
    setConfirmClose(false);
    setClosing(true);
    onOpenChange(false);
  };

  const handleClosed = () => {
    setClosing(false);
    editor.reset();
    setPage(1);
    // Правки сохранены — с этими группами закончили. Пока окно открыто,
    // выбор нужен: в нём продолжают править те же товары.
    if (savedRef.current) {
      clearClusterSelection();
      onSaved?.();
    }
    savedRef.current = false;
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (next) onOpenChange(true);
          else if (editor.isDirty) setConfirmClose(true);
          else close();
        }}
        onOpenChangeComplete={(next) => {
          if (!next) handleClosed();
        }}
      >
        <DialogContent
          className="flex max-h-[calc(100dvh-2rem)] flex-col gap-3 overflow-hidden sm:max-w-7xl"
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              if (editor.isDirty) void editor.save();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="pr-8">Назви й колір</DialogTitle>
            <DialogDescription>
              Вибрано {groupsLabel(clusterIds.length)} ·{" "}
              {productsLabel(members.length)}. Заміна й колір блоку діють на
              всі товари, а не лише на цю сторінку.
            </DialogDescription>
          </DialogHeader>

          <ReplaceBar {...editor.replaceBarProps} />

          <div
            ref={scrollRef}
            className="-mr-2 min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pr-2"
          >
            <ProductsTable
              {...editor.tableProps}
              visibleIds={visibleIds}
              repeatSourceId={editor.lastEditedId}
            />
          </div>

          {rows.totalPages > 1 ? (
            <GroupPagination
              page={rows.page}
              totalPages={rows.totalPages}
              start={rows.start}
              end={rows.end}
              totalItems={rows.totalItems}
              pageSize={pageSize}
              itemsLabel="Товари"
              onPageChange={(value) => {
                setPage(value);
                scrollRef.current?.scrollTo({ top: 0 });
              }}
              onPageSizeChange={(value) => {
                setPageSize(value);
                setPage(1);
              }}
            />
          ) : null}

          <ProductsEditorFooter editor={editor} />
        </DialogContent>
      </Dialog>

      <DiscardChangesDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        dirtyCount={editor.dirtyCount}
        onDiscard={close}
      />
    </>
  );
}
