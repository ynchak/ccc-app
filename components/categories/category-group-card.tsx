"use client";

import { memo, useCallback, useMemo } from "react";

import { ProductCard } from "@/components/groups/product-card";
import { productColorKey } from "@/lib/category/color-blocks";
import {
  CLUSTER_CHANGE_LABELS,
  clusterCategories,
  clusterChanges,
} from "@/lib/store/category-store";
import type { CategoryCluster, Product } from "@/lib/types";

/**
 * Карточка группы в потоке категорий.
 *
 * Использует тот же ProductCard, что и обычная группировка, но в режиме
 * группы: выбор относится к группе, а клик открывает её товары.
 */
export const CategoryGroupCard = memo(function CategoryGroupCard({
  cluster,
  products,
  colorFilter,
  selected,
  linkedCount,
  onToggleSelect,
  onOpen,
  onSetReviewed,
}: {
  cluster: CategoryCluster;
  products: Map<number, Product>;
  colorFilter: ReadonlySet<string>;
  selected: boolean;
  linkedCount: number;
  onToggleSelect: (clusterId: number) => void;
  onOpen: (clusterId: number) => void;
  /** Нет — отметку можно только видеть (категории зафиксированы). */
  onSetReviewed?: (clusterId: number, reviewed: boolean) => void;
}) {
  const members = useMemo(
    () =>
      cluster.productIds
        .map((id) => products.get(id))
        .filter((product): product is Product => product !== undefined)
        .sort((a, b) => a.order - b.order),
    [cluster.productIds, products],
  );
  const categories = useMemo(
    () => clusterCategories(cluster, products),
    [cluster, products],
  );
  const changes = useMemo(
    () =>
      clusterChanges(cluster, products).map(
        (kind) => CLUSTER_CHANGE_LABELS[kind],
      ),
    [cluster, products],
  );
  // С фильтром по цвету на карточке товар этого цвета, а не первый в группе.
  const first =
    members.find((product) => colorFilter.has(productColorKey(product))) ??
    members[0];
  const handleSelect = useCallback(
    () => onToggleSelect(cluster.id),
    [onToggleSelect, cluster.id],
  );
  const handleOpen = useCallback(
    () => onOpen(cluster.id),
    [onOpen, cluster.id],
  );

  const reviewed = Boolean(cluster.reviewed);
  const handleReviewed = useCallback(
    () => onSetReviewed?.(cluster.id, !reviewed),
    [onSetReviewed, cluster.id, reviewed],
  );

  if (!first) return null;

  return (
    <ProductCard
      product={first}
      mode="group"
      selected={selected}
      onSelectionChange={handleSelect}
      onOpenGroup={handleOpen}
      groupCount={members.length}
      groupCategories={categories}
      groupMixed={categories.length > 1}
      groupLinkedCount={linkedCount}
      groupChanges={changes}
      groupProducts={members}
      groupReviewed={reviewed}
      onToggleReviewed={onSetReviewed ? handleReviewed : undefined}
    />
  );
});
