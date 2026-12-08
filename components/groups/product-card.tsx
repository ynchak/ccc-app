"use client";

import { memo, useMemo, useState, type DragEvent, type MouseEvent } from "react";
import { cn } from "cn";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CheckmarkCircle01Icon,
  GripVerticalIcon,
  ImageNotFound01Icon,
  InformationCircleIcon,
  Link01Icon,
  MoveHorizontalIcon,
  MoreHorizontalIcon,
  UnfoldMoreIcon,
} from "@hugeicons/core-free-icons";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ProductImageLightbox } from "@/components/groups/product-image-lightbox";
import { PRODUCT_DRAG_TYPE, setDragIds } from "@/lib/dnd";
import { cardImageUrl } from "@/lib/product-images";
import {
  gomerGroupLinks,
  gomerProductUrl,
  rozetkaProductUrl,
  type GomerSourceLink,
} from "@/lib/product-links";
import { formatPriceUah } from "@/lib/price";
import { productsLabel } from "@/lib/plural";
import { useAppStore } from "@/lib/store/app-store";
import type { Product } from "@/lib/types";
import { productCategoryTitle } from "@/lib/product";

/** Режим отображения карточки. */
export type ProductCardMode = "product" | "group" | "embedded" | "preview";

/**
 * Карточка товара: слайдер фото, название и таблица характеристик.
 *
 * В режиме `group` карточка представляет группу в потоке категорий:
 * выбор относится к группе, а клик открывает её товары.
 */
export const ProductCard = memo(function ProductCard({
  product,
  onMove,
  onDetails,
  mode = "product",
  selected: selectedProp,
  onSelectionChange,
  onOpenGroup,
  groupCount,
  groupCategories,
  groupMixed = false,
  groupLinkedCount = 0,
  groupChanges,
  groupProducts,
}: {
  product: Product;
  onMove?: (product: Product) => void;
  onDetails?: (product: Product) => void;
  mode?: ProductCardMode;
  selected?: boolean;
  onSelectionChange?: () => void;
  onOpenGroup?: () => void;
  groupCount?: number;
  groupCategories?: readonly { id: string; title: string; count: number }[];
  groupMixed?: boolean;
  groupLinkedCount?: number;
  /** Подписи изменений группы относительно файла; пусто — группа не менялась. */
  groupChanges?: readonly string[];
  /** Все товары группы: кнопка Gomer открывает их, а не только первый. */
  groupProducts?: readonly Product[];
}) {
  const appSelected = useAppStore((s) =>
    s.selectedProductIds.has(product.id),
  );
  const selected = selectedProp ?? appSelected;
  const toggleProductSelection = useAppStore((s) => s.toggleProductSelection);
  const removeProductFromGroup = useAppStore((s) => s.removeProductFromGroup);
  const isGroup = mode === "group";
  const groupChanged = isGroup && (groupChanges?.length ?? 0) > 0;
  const isEmbedded = mode === "embedded";
  const isPreview = mode === "preview";
  const toggleSelection = () => {
    if (onSelectionChange) onSelectionChange();
    else toggleProductSelection(product.id);
  };

  const [imageIndex, setImageIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [variantFailedImages, setVariantFailedImages] = useState<Set<string>>(
    new Set(),
  );
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const images = product.imageUrls;
  const safeIndex = images.length > 0 ? imageIndex % images.length : 0;
  const currentImage = images[safeIndex];
  const imageFailed = currentImage ? failedImages.has(currentImage) : false;
  // Для карточки берём уменьшенный вариант с CDN; оригинал остаётся
  // в лайтбоксе и в деталях товара.
  const cardSrc = currentImage
    ? variantFailedImages.has(currentImage)
      ? currentImage
      : cardImageUrl(currentImage)
    : "";
  const gomerLinks: GomerSourceLink[] = useMemo(() => {
    if (groupProducts) return gomerGroupLinks(groupProducts);
    const url = gomerProductUrl(product);
    return url
      ? [{ sourceId: product.gomerSyncSourceId.trim(), url, count: 1 }]
      : [];
  }, [groupProducts, product]);
  const gomerUrl = gomerLinks[0]?.url ?? null;
  const gomerCount = gomerLinks.reduce((sum, link) => sum + link.count, 0);
  const gomerTitle = !groupProducts
    ? "Відкрити товар у Gomer"
    : gomerLinks.length > 1
      ? `Відкрити в Gomer ${productsLabel(gomerCount)} з ${gomerLinks.length} джерел — кожне в окремій вкладці`
      : `Відкрити в Gomer ${productsLabel(gomerCount)} групи`;
  const rozetkaUrl = rozetkaProductUrl(product.goodsId);
  const price = product.goodsPrice?.trim()
    ? formatPriceUah(product.goodsPrice)
    : "";

  const handleDragStart = (event: DragEvent<HTMLButtonElement>) => {
    if (isGroup || isEmbedded || isPreview) {
      event.preventDefault();
      return;
    }
    const state = useAppStore.getState();
    const ids =
      selected && state.selectedProductIds.size > 1
        ? [...state.selectedProductIds]
        : [product.id];
    setDragIds(event, PRODUCT_DRAG_TYPE, ids);
  };

  const handlePrevImage = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (images.length < 2) return;
    setImageIndex((index) => (index - 1 + images.length) % images.length);
  };

  const handleNextImage = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (images.length < 2) return;
    setImageIndex((index) => (index + 1) % images.length);
  };

  const handleImageError = () => {
    if (!currentImage) return;

    // Уменьшенного варианта могло не оказаться — один раз пробуем оригинал.
    if (cardSrc !== currentImage) {
      setVariantFailedImages((current) => {
        const next = new Set(current);
        next.add(currentImage);
        return next;
      });
      return;
    }

    setFailedImages((current) => {
      const next = new Set(current);
      next.add(currentImage);
      return next;
    });
  };

  return (
    <div
      role={isGroup || isEmbedded ? "button" : undefined}
      tabIndex={isGroup || isEmbedded ? 0 : undefined}
      onClick={
        isGroup
          ? onOpenGroup
          : isEmbedded
            ? toggleSelection
            : undefined
      }
      onKeyDown={(event) => {
        if (!isGroup && !isEmbedded) return;
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (isGroup) onOpenGroup?.();
        else toggleSelection();
      }}
      className={`relative isolate flex flex-col overflow-hidden rounded-xl border bg-card text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
        isGroup || isEmbedded ? "cursor-pointer" : ""
      } ${
        selected
          ? "border-foreground/30 ring-2 ring-foreground/10"
          : groupChanged
            ? "border-primary/50 hover:border-primary/80"
            : "border-border hover:border-foreground/20"
      }`}
      style={{
        containIntrinsicSize: "320px 520px",
        contentVisibility: "auto",
      }}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-muted">
        <button
          type="button"
          className="absolute inset-0 flex cursor-zoom-in items-center justify-center p-0 disabled:cursor-default"
          onClick={(event) => {
            event.stopPropagation();
            if (isGroup && onOpenGroup) {
              onOpenGroup();
              return;
            }
            setLightboxOpen(true);
          }}
          disabled={!currentImage || imageFailed}
          aria-label={isGroup ? "Відкрити групу" : "Збільшити фото"}
          title={isGroup ? "Відкрити групу" : "Натисніть, щоб збільшити"}
        >
          {currentImage && !imageFailed ? (
            <span className="relative block h-full w-full">
              <Image
                src={cardSrc}
                alt={product.goodsTitle}
                fill
                sizes="(max-width: 640px) 100vw, 320px"
                className="object-contain"
                unoptimized
                decoding="async"
                draggable={false}
                loading="lazy"
                onError={handleImageError}
              />
            </span>
          ) : (
            <div className="flex flex-col items-center gap-1 text-xs text-muted-foreground">
              <HugeiconsIcon icon={ImageNotFound01Icon} className="size-6" />
              {images.length === 0 ? "Немає фото" : "Фото не завантажилося"}
            </div>
          )}
        </button>

        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between p-2">
          {!isPreview ? (
            <div
              className="pointer-events-auto rounded-md bg-background/95 p-1"
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
            >
              <Checkbox
                checked={selected}
                onCheckedChange={toggleSelection}
                aria-label={
                  isGroup
                    ? `Вибрати групу ${product.goodsTitle}`
                    : `Вибрати товар ${product.goodsTitle}`
                }
              />
            </div>
          ) : (
            <span />
          )}

          <div
            className="pointer-events-auto flex items-center gap-1"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {mode === "product" ? (
              <>
                <button
                  type="button"
                  className="flex size-7 shrink-0 cursor-grab items-center justify-center rounded-md bg-background/95 text-muted-foreground hover:text-foreground active:cursor-grabbing"
                  draggable
                  onDragStart={handleDragStart}
                  aria-label="Перетягнути товар"
                  title="Перетягніть товар до іншої групи"
                >
                  <HugeiconsIcon icon={GripVerticalIcon} className="size-4" />
                </button>

                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="secondary"
                        size="icon-sm"
                        className="bg-background/95"
                        aria-label="Дії з товаром"
                      />
                    }
                  >
                    <HugeiconsIcon icon={MoreHorizontalIcon} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuGroup>
                      <DropdownMenuItem onClick={() => onDetails?.(product)}>
                        <HugeiconsIcon
                          icon={InformationCircleIcon}
                          data-icon="inline-start"
                        />
                        Деталі
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => onMove?.(product)}>
                        <HugeiconsIcon
                          icon={MoveHorizontalIcon}
                          data-icon="inline-start"
                        />
                        Перемістити до групи…
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => void removeProductFromGroup(product.id)}
                      >
                        <HugeiconsIcon
                          icon={UnfoldMoreIcon}
                          data-icon="inline-start"
                        />
                        Винести в окрему групу
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={toggleSelection}>
                      <HugeiconsIcon
                        icon={CheckmarkCircle01Icon}
                        data-icon="inline-start"
                      />
                      {selected ? "Зняти вибір" : "Вибрати товар"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : null}

            {isGroup && groupCount ? (
              <span className="rounded-md bg-background/95 px-1.5 py-1 text-[10px] font-medium">
                {groupCount} тов.
              </span>
            ) : null}
            {isGroup && groupLinkedCount > 0 ? (
              <span
                className="flex items-center gap-0.5 rounded-md bg-background/95 px-1.5 py-1 text-[10px] text-muted-foreground"
                title="Є схожа група в іншій категорії"
              >
                <HugeiconsIcon icon={Link01Icon} className="size-3" />
                {groupLinkedCount}
              </span>
            ) : null}
          </div>
        </div>

        {images.length > 1 ? (
          <>
            <button
              type="button"
              onClick={handlePrevImage}
              className="absolute top-1/2 left-2 z-10 flex size-7 shrink-0 -translate-y-1/2 items-center justify-center rounded-full border border-border/60 bg-background/95 text-foreground opacity-80 transition-opacity hover:opacity-100 focus-visible:opacity-100"
              aria-label="Попереднє фото"
            >
              <HugeiconsIcon icon={ArrowLeft01Icon} className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={handleNextImage}
              className="absolute top-1/2 right-2 z-10 flex size-7 shrink-0 -translate-y-1/2 items-center justify-center rounded-full border border-border/60 bg-background/95 text-foreground opacity-80 transition-opacity hover:opacity-100 focus-visible:opacity-100"
              aria-label="Наступне фото"
            >
              <HugeiconsIcon icon={ArrowRight01Icon} className="size-3.5" />
            </button>

            <span className="pointer-events-none absolute bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full border border-border/60 bg-background/95 px-2 py-0.5 text-[11px] text-muted-foreground">
              {safeIndex + 1} / {images.length}
            </span>
          </>
        ) : null}

        {images.length === 0 ? (
          <span className="absolute right-2 bottom-2 z-10 rounded bg-primary/90 px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground">
            немає фото
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <p
          className="text-xs leading-snug font-medium break-words"
          title={product.goodsTitle}
        >
          {product.goodsTitle}
        </p>

        {isGroup && groupCategories && groupCategories.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1">
            {groupCategories.map((category) => (
              <Badge
                key={category.id || "no-category"}
                variant={groupMixed ? "destructive" : "outline"}
                className="max-w-full truncate text-[10px]"
                title={category.id}
              >
                {category.title}
                {groupMixed ? ` · ${category.count}` : ""}
              </Badge>
            ))}
          </div>
        ) : null}

        {groupChanged && groupChanges ? (
          <div
            className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground"
            title={`Змінено: ${groupChanges.join(", ")}`}
          >
            <Badge
              variant="outline"
              className="border-primary/30 bg-primary/10 text-[10px] text-foreground"
            >
              Змінено
            </Badge>
            <span className="min-w-0 truncate">{groupChanges.join(" · ")}</span>
          </div>
        ) : null}

        {product.goodsId || isEmbedded ? (
          <div className="flex flex-wrap items-center gap-1">
            {product.goodsId ? (
              <Badge
                variant="outline"
                className="font-mono text-[10px] text-muted-foreground"
                title="goods_id"
              >
                ID {product.goodsId}
              </Badge>
            ) : null}
            {isEmbedded ? (
              <Badge
                variant="outline"
                className="max-w-full truncate text-[10px] text-muted-foreground"
              >
                {productCategoryTitle(product)}
              </Badge>
            ) : null}
          </div>
        ) : null}

        {price ? (
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs text-muted-foreground">Ціна</span>
            <span
              className="text-sm font-semibold tabular-nums text-foreground"
              title={product.goodsPrice}
            >
              {price}
            </span>
          </div>
        ) : null}

        {product.producersTitle || product.sellerTitle ? (
          <div className="flex flex-wrap gap-1">
            {product.producersTitle ? (
              <Badge
                variant="secondary"
                className="max-w-full text-[11px]"
                title={`Бренд: ${product.producersTitle}`}
              >
                {product.producersTitle}
              </Badge>
            ) : null}
            {product.sellerTitle ? (
              <Badge
                variant="outline"
                className="max-w-full text-[11px] text-muted-foreground"
                title={`Продавець: ${product.sellerTitle}`}
              >
                {product.sellerTitle}
              </Badge>
            ) : null}
          </div>
        ) : null}

        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md border bg-muted/30 px-2.5 py-2 text-xs">
          {product.size ? (
            <>
              <dt className="text-muted-foreground">Розмір</dt>
              <dd className="truncate text-foreground" title={product.size}>
                {product.size}
              </dd>
            </>
          ) : null}

          {product.height ? (
            <>
              <dt className="text-muted-foreground">Зріст</dt>
              <dd
                className="truncate text-foreground"
                title={product.height}
              >
                {product.height}
              </dd>
            </>
          ) : null}

          {product.color ? (
            <>
              <dt className="text-muted-foreground">Колір</dt>
              <dd
                className="flex min-w-0 items-center gap-1 text-foreground"
                title={
                  product.colorSource === "suggested"
                    ? `${product.color} (запропоновано)`
                    : product.color
                }
              >
                <span className="truncate">{product.color}</span>
                {product.colorSource === "suggested" ? (
                  <Badge
                    variant="outline"
                    className="h-4 shrink-0 border-primary/30 bg-primary/10 px-1 text-[9px] text-foreground"
                    title="Колір запропоновано сервісом"
                  >
                    ШІ
                  </Badge>
                ) : null}
              </dd>
            </>
          ) : null}
        </dl>

        {product.goodsArticle ? (
          <p
            className="truncate text-[11px] text-muted-foreground/70"
            title={product.goodsArticle}
          >
            {product.goodsArticle}
          </p>
        ) : null}

        <div
          className="mt-auto flex flex-wrap items-center gap-1.5 pt-1"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {isGroup && onOpenGroup ? (
            <Button
              variant="outline"
              size="xs"
              onClick={() => onOpenGroup()}
              className="text-muted-foreground hover:text-foreground"
            >
              <HugeiconsIcon icon={UnfoldMoreIcon} data-icon="inline-start" />
              Відкрити групу
            </Button>
          ) : null}

          {onDetails ? (
            <Button
              variant="outline"
              size="xs"
              onClick={() => onDetails(product)}
              className="text-muted-foreground hover:text-foreground"
            >
              <HugeiconsIcon
                icon={InformationCircleIcon}
                data-icon="inline-start"
              />
              Деталі
            </Button>
          ) : null}

          {gomerUrl ? (
            <a
              href={gomerUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => {
                if (gomerLinks.length < 2) return;
                // Несколько источников — по вкладке на каждый. Браузер может
                // спросить разрешение на всплывающие окна для сайта.
                event.preventDefault();
                for (const link of gomerLinks) {
                  window.open(link.url, "_blank", "noreferrer");
                }
              }}
              className={cn(
                buttonVariants({ variant: "outline", size: "xs" }),
                "border-orange-500/30 bg-orange-500/15 text-orange-950 hover:bg-orange-500/25 hover:text-orange-950 dark:border-orange-400/30 dark:bg-orange-400/15 dark:text-orange-50 dark:hover:bg-orange-400/25",
              )}
              title={gomerTitle}
            >
              Gomer
              {gomerLinks.length > 1 ? ` ×${gomerLinks.length}` : ""}
            </a>
          ) : (
            <span
              className={cn(
                buttonVariants({ variant: "outline", size: "xs" }),
                "cursor-default border-orange-500/20 bg-orange-500/10 text-orange-950/50 dark:border-orange-400/20 dark:bg-orange-400/10 dark:text-orange-50/50",
              )}
              title="Немає gomer_sync_source_id"
            >
              Gomer
            </span>
          )}

          {rozetkaUrl ? (
            <a
              href={rozetkaUrl}
              target="_blank"
              rel="noreferrer"
              className={cn(
                buttonVariants({ variant: "outline", size: "xs" }),
                "border-emerald-500/30 bg-emerald-500/15 text-emerald-950 hover:bg-emerald-500/25 hover:text-emerald-950 dark:border-emerald-400/30 dark:bg-emerald-400/15 dark:text-emerald-50 dark:hover:bg-emerald-400/25",
              )}
              title="Відкрити товар на Rozetka"
            >
              RZ
            </a>
          ) : null}
        </div>
      </div>

      {lightboxOpen && images.length > 0 ? (
        <ProductImageLightbox
          images={images}
          title={product.goodsTitle}
          initialIndex={safeIndex}
          onClose={() => setLightboxOpen(false)}
        />
      ) : null}
    </div>
  );
});
