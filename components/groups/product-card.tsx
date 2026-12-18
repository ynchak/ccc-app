"use client";

import { memo, useMemo, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";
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
import { Button } from "@/components/ui/button";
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
import {
  MISSING_COLOR_LABEL,
  splitProductsByColor,
} from "@/lib/category/color-blocks";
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

/** Небольшая кнопка-«таблетка» поверх фото. */
const PILL =
  "inline-flex h-6 items-center gap-1 rounded-full px-2 text-xs font-medium transition-[background-color,scale] outline-none hover:bg-background/90 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/40 active:scale-95";

/** Скрываем второстепенные контролы до наведения (только там, где есть hover). */
const REVEAL =
  "transition-opacity duration-200 [@media(hover:hover)]:opacity-0 group-hover/product:opacity-100 group-focus-within/product:opacity-100 group-has-[[aria-expanded=true]]/product:opacity-100";

/** Режим отображения карточки. */
/**
 * Строка значений через «·». Точка рисуется перед каждым значением и
 * уходит за левый край контейнера, если значение начинает новую строку —
 * так перенос не оставляет «висящих» точек.
 */
function DotList({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0 overflow-hidden text-xs", className)}>
      <div className="-ml-3 flex flex-wrap items-center gap-y-0.5">
        {children}
      </div>
    </div>
  );
}

function DotItem({
  title,
  className,
  children,
}: {
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "relative flex min-w-0 max-w-full items-center gap-1 pl-3 before:absolute before:left-1 before:text-muted-foreground/50 before:content-['·']",
        className,
      )}
      title={title}
    >
      {children}
    </span>
  );
}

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
  groupReviewed = false,
  onToggleReviewed,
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
  /** Группа отмечена проверенной. */
  groupReviewed?: boolean;
  onToggleReviewed?: () => void;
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
  // Цвета группы: если их несколько, у цвета карточки пометка «+N».
  const groupColors = useMemo(
    () =>
      groupProducts && groupProducts.length > 1
        ? splitProductsByColor([...groupProducts])
        : [],
    [groupProducts],
  );
  const otherColors = Math.max(0, groupColors.length - 1);
  const colorLabel = product.color || (otherColors > 0 ? MISSING_COLOR_LABEL : "");
  const colorTitle =
    otherColors > 0
      ? `Кольори групи:\n${groupColors
          .map((block) => `${block.label} — ${block.products.length}`)
          .join("\n")}`
      : product.colorSource === "suggested"
        ? `Колір: ${product.color} (запропоновано)`
        : `Колір: ${product.color}`;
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

            {isGroup && (onToggleReviewed || groupReviewed) ? (
              <button
                type="button"
                onClick={onToggleReviewed}
                disabled={!onToggleReviewed}
                aria-pressed={groupReviewed}
                aria-label={`Перевірено: ${product.goodsTitle}`}
                title={
                  !onToggleReviewed
                    ? "Перевірено"
                    : groupReviewed
                      ? "Перевірено — натисніть, щоб зняти позначку"
                      : "Позначити перевіреною"
                }
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-lg transition-[color,scale] outline-none focus-visible:ring-3 focus-visible:ring-ring/40 enabled:active:scale-95",
                  GLASS,
                  groupReviewed
                    ? "text-emerald-700 dark:text-emerald-300"
                    : cn("text-muted-foreground hover:text-foreground", REVEAL),
                )}
              >
                <HugeiconsIcon icon={CheckmarkCircle01Icon} className="size-4" />
              </button>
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
                "pointer-events-none absolute right-2 bottom-2 z-10 rounded-full px-2 py-0.5 text-xs text-muted-foreground tabular-nums",
                GLASS,
              )}
            >
              {safeIndex + 1} / {images.length}
            </span>
          </>
        ) : null}

        {/*
          Действия лежат на фото стеклянными «таблетками» и появляются при
          наведении: так в карточке на ряд меньше, а размытие работает.
        */}
        <div
          className={cn(
            "absolute bottom-2 left-2 z-10 flex items-center gap-1",
            REVEAL,
          )}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {onDetails ? (
            <button
              type="button"
              onClick={() => onDetails(product)}
              className={cn(PILL, "w-6 justify-center px-0", GLASS)}
              aria-label="Деталі товару"
              title="Деталі товару"
            >
              <HugeiconsIcon icon={InformationCircleIcon} className="size-3.5" />
            </button>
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
                PILL,
                GLASS,
                "text-orange-700 dark:text-orange-300",
              )}
              title={gomerTitle}
            >
              Gomer
              {gomerLinks.length > 1 ? ` ×${gomerLinks.length}` : ""}
            </a>
          ) : null}

          {rozetkaUrl ? (
            <a
              href={rozetkaUrl}
              target="_blank"
              rel="noreferrer"
              className={cn(
                PILL,
                GLASS,
                "text-emerald-700 dark:text-emerald-300",
              )}
              title="Відкрити товар на Rozetka"
            >
              RZ
            </a>
          ) : null}
        </div>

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

      <div className="flex flex-1 flex-col gap-2 p-3">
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

        {/* Признаки варианта одной строкой: «S · 170 · Белый». */}
        {product.size || product.height || colorLabel ? (
          <DotList className="text-foreground">
            {product.size ? (
              <DotItem title={`Розмір: ${product.size}`}>
                <span className="truncate">{product.size}</span>
              </DotItem>
            ) : null}
            {product.height ? (
              <DotItem title={`Зріст: ${product.height}`}>
                <span className="truncate">{product.height}</span>
              </DotItem>
            ) : null}
            {colorLabel ? (
              <DotItem title={colorTitle}>
                <span
                  className={cn(
                    "truncate",
                    !product.color && "text-muted-foreground italic",
                  )}
                >
                  {colorLabel}
                </span>
                {product.colorSource === "suggested" ? (
                  <Badge
                    variant="secondary"
                    className="h-4 shrink-0 bg-primary/10 px-1.5 text-[11px] font-semibold text-primary"
                    title="Колір запропоновано сервісом"
                  >
                    ШІ
                  </Badge>
                ) : null}
                {otherColors > 0 ? (
                  <Badge
                    variant="secondary"
                    className="h-4 shrink-0 px-1.5 text-[11px] font-semibold tabular-nums"
                  >
                    +{otherColors}
                  </Badge>
                ) : null}
              </DotItem>
            ) : null}
          </DotList>
        ) : null}

        {price ? (
          <p
            className="text-sm font-semibold tabular-nums text-foreground"
            title={`Ціна: ${product.goodsPrice}`}
          >
            {price}
          </p>
        ) : null}

        {/* Служебные данные одной приглушённой строкой. */}
        {product.goodsId ||
        product.producersTitle ||
        product.sellerTitle ||
        product.goodsArticle ||
        isEmbedded ? (
          <DotList className="text-muted-foreground">
            {product.goodsId ? (
              <DotItem title={`goods_id: ${product.goodsId}`}>
                <span className="truncate tabular-nums">{product.goodsId}</span>
              </DotItem>
            ) : null}
            {product.producersTitle ? (
              <DotItem title={`Бренд: ${product.producersTitle}`}>
                <span className="truncate">{product.producersTitle}</span>
              </DotItem>
            ) : null}
            {product.sellerTitle &&
            product.sellerTitle !== product.producersTitle ? (
              <DotItem title={`Продавець: ${product.sellerTitle}`}>
                <span className="truncate">{product.sellerTitle}</span>
              </DotItem>
            ) : null}
            {product.goodsArticle ? (
              <DotItem title={`Артикул: ${product.goodsArticle}`}>
                <span className="truncate">{product.goodsArticle}</span>
              </DotItem>
            ) : null}
            {isEmbedded ? (
              <DotItem>
                <Badge variant="secondary" className="max-w-full truncate">
                  {productCategoryTitle(product)}
                </Badge>
              </DotItem>
            ) : null}
          </DotList>
        ) : null}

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
