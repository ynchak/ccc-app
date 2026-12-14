"use client";

import { useState } from "react";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import { ImageNotFound01Icon } from "@hugeicons/core-free-icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { productsLabel } from "@/lib/plural";
import { cardImageUrl } from "@/lib/product-images";
import type { Group, Product } from "@/lib/types";

/** Фото первого товара группы; если не загрузилось — значок-заглушка. */
function GroupThumb({ product }: { product: Product | undefined }) {
  const url = product?.imageUrls[0];
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-white ring-1 ring-hairline dark:bg-muted">
      {url && !failed ? (
        <Image
          src={cardImageUrl(url)}
          alt={product?.goodsTitle ?? ""}
          fill
          sizes="56px"
          className="object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="flex size-full items-center justify-center text-muted-foreground">
          <HugeiconsIcon icon={ImageNotFound01Icon} className="size-5" />
        </div>
      )}
    </div>
  );
}

/**
 * Группы с одинаковым названием в разных категориях — карточками,
 * по одному блоку на название. «Показати» ищет это название в списке.
 */
export function CrossCategoryGroups({
  sets,
  products,
  onShow,
}: {
  sets: Group[][];
  products: Map<number, Product>;
  onShow: (title: string) => void;
}) {
  return (
    <div className="flex max-h-[50vh] flex-col gap-3 overflow-y-auto pr-1">
      {sets.map((set) => (
        <div
          key={set.map((group) => group.id).join("-")}
          className="flex flex-col gap-2 rounded-xl bg-card p-3 shadow-e1 ring-1 ring-hairline"
        >
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate text-sm font-medium">
              {set[0].title}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onShow(set[0].title)}
            >
              Показати
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {set.map((group) => (
              <div
                key={group.id}
                className="flex min-w-0 items-center gap-2.5 rounded-lg bg-muted/40 p-2"
              >
                <GroupThumb product={products.get(group.productIds[0])} />
                <div className="flex min-w-0 flex-col gap-1">
                  <Badge
                    variant="secondary"
                    className="max-w-full justify-start truncate"
                    title={group.categoryTitle || group.categoryId}
                  >
                    {group.categoryTitle || group.categoryId}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    №{group.number} · {productsLabel(group.productIds.length)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
