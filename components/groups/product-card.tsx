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

/** Полупрозрачный «материал» для контролов поверх фото. */
const GLASS =
  "bg-background/75 text-foreground shadow-e1 ring-1 ring-hairline backdrop-blur-md backdrop-saturate-150";

/** Скрываем второстепенные контролы до наведения (только там, где есть hover). */
const REVEAL =
  "transition-opacity duration-200 [@media(hover:hover)]:opacity-0 group-hover/product:opacity-100 group-focus-within/product:opacity-100 group-has-[[aria-expanded=true]]/product:opacity-100";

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
      className={cn(
        "group/product relative isolate flex flex-col overflow-hidden rounded-xl bg-card text-left shadow-e1 transition-[box-shadow] duration-200 outline-none hover:shadow-e3 focus-visible:ring-3! focus-visible:ring-ring/50!",
        (isGroup || isEmbedded) && "cursor-pointer",
        selected
          ? "ring-2 ring-primary/80"
          : groupChanged
            ? "ring-[1.5px] ring-primary/45"
            : "ring-1 ring-hairline",
      )}
      style={{
        containIntrinsicSize: "320px 520px",
        contentVisibility: "auto",
      }}
    >
      <div className="relative aspect-square w-full overflow-hidden bg-white dark:bg-muted">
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
              className={cn(
                "pointer-events-auto flex rounded-lg p-[5px]",
                GLASS,
                !selected && REVEAL,
              )}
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
            className="pointer-events-auto flex items-center gap-1.5"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            {mode === "product" ? (
              <>
                <button
                  type="button"
                  className={cn(
                    "flex size-7 shrink-0 cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:text-foreground active:cursor-grabbing",
                    GLASS,
                    REVEAL,
                  )}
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
                        variant="ghost"
                        size="icon-xs"
                        className={cn("rounded-lg", GLASS, REVEAL)}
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
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
                  GLASS,
                )}
              >
                {groupCount} тов.
              </span>
            ) : null}
            {isGroup && groupLinkedCount > 0 ? (
              <span
                className={cn(
                  "flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-muted-foreground tabular-nums",
                  GLASS,
                )}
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
              className={cn(
                "absolute top-1/2 left-2 z-10 flex size-8 shrink-0 -translate-y-1/2 items-center justify-center rounded-full focus-visible:opacity-100",
                GLASS,
                REVEAL,
              )}
              aria-label="Попереднє фото"
            >
              <HugeiconsIcon icon={ArrowLeft01Icon} className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={handleNextImage}
              className={cn(
                "absolute top-1/2 right-2 z-10 flex size-8 shrink-0 -translate-y-1/2 items-center justify-center rounded-full focus-visible:opacity-100",
                GLASS,
                REVEAL,
              )}
              aria-label="Наступне фото"
            >
              <HugeiconsIcon icon={ArrowRight01Icon} className="size-3.5" />
            </button>

            <span
              className={cn(
                "pointer-events-none absolute bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full px-2 py-0.5 text-xs text-muted-foreground tabular-nums",
                GLASS,
              )}
            >
              {safeIndex + 1} / {images.length}
            </span>
          </>
        ) : null}

        {images.length === 0 ? (
          <span
            className={cn(
              "absolute right-2 bottom-2 z-10 rounded-full px-2 py-0.5 text-xs font-medium text-muted-foreground",
              GLASS,
            )}
          >
            немає фото
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <p
          className="line-clamp-3 text-[0.8125rem] leading-snug font-medium break-words"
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
                className="max-w-full truncate"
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
            className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
            title={`Змінено: ${groupChanges.join(", ")}`}
          >
            <Badge
              variant="secondary"
              className="bg-primary/10 text-primary"
            >
              <span className="size-1.5 rounded-full bg-primary" />
              Змінено
            </Badge>
            <span className="min-w-0 truncate">{groupChanges.join(" · ")}</span>
          </div>
        ) : null}

        {product.goodsId || isEmbedded ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
            {product.goodsId ? (
              <span className="tabular-nums" title="goods_id">
                ID {product.goodsId}
              </span>
            ) : null}
            {isEmbedded ? (
              <Badge variant="secondary" className="max-w-full truncate">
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
          <p className="flex min-w-0 items-center gap-1.5 text-xs">
            {product.producersTitle ? (
              <span
                className="truncate font-medium text-foreground"
                title={`Бренд: ${product.producersTitle}`}
              >
                {product.producersTitle}
              </span>
            ) : null}
            {product.sellerTitle &&
            product.sellerTitle !== product.producersTitle ? (
              <>
                {product.producersTitle ? (
                  <span className="text-muted-foreground/60">·</span>
                ) : null}
                <span
                  className="truncate text-muted-foreground"
                  title={`Продавець: ${product.sellerTitle}`}
                >
                  {product.sellerTitle}
                </span>
              </>
            ) : null}
          </p>
        ) : null}

        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-muted/80 px-2.5 py-2 text-xs empty:hidden">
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
                    variant="secondary"
                    className="h-4 shrink-0 bg-primary/10 px-1.5 text-[11px] font-semibold text-primary"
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
            className="truncate text-xs text-muted-foreground/80"
            title={product.goodsArticle}
          >
            {product.goodsArticle}
          </p>
        ) : null}

        <div
          className="mt-auto flex flex-wrap items-center gap-1.5 pt-0.5"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {isGroup && onOpenGroup ? (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => onOpenGroup()}
            >
              <HugeiconsIcon icon={UnfoldMoreIcon} data-icon="inline-start" />
              Відкрити групу
            </Button>
          ) : null}

          {onDetails ? (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => onDetails(product)}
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
                buttonVariants({ variant: "secondary", size: "xs" }),
                "bg-orange-400/10 text-orange-800/80 hover:bg-orange-400/18 dark:bg-orange-300/10 dark:text-orange-200/85 dark:hover:bg-orange-300/18",
              )}
              title={gomerTitle}
            >
              Gomer
              {gomerLinks.length > 1 ? ` ×${gomerLinks.length}` : ""}
            </a>
          ) : (
            <span
              className={cn(
                buttonVariants({ variant: "secondary", size: "xs" }),
                "cursor-default bg-orange-400/6 text-orange-800/40 hover:bg-orange-400/6 dark:bg-orange-300/6 dark:text-orange-200/40",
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
                buttonVariants({ variant: "secondary", size: "xs" }),
                "bg-emerald-400/10 text-emerald-800/80 hover:bg-emerald-400/18 dark:bg-emerald-300/10 dark:text-emerald-200/85 dark:hover:bg-emerald-300/18",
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
