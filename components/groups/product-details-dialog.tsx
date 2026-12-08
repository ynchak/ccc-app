"use client";

import { useState } from "react";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ImageNotFound01Icon,
  ZoomInAreaIcon,
} from "@hugeicons/core-free-icons";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ProductImageLightbox } from "@/components/groups/product-image-lightbox";
import { formatPriceUah } from "@/lib/price";
import type { Product } from "@/lib/types";

/** Одна строка заполненного атрибута. */
function Field({
  label,
  value,
  suggested = false,
}: {
  label: string;
  value: string;
  suggested?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-hairline py-2 text-sm last:border-b-0">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1 text-right break-words">
        {value}
        {suggested ? (
          <Badge
            variant="secondary"
            className="h-4 shrink-0 bg-primary/10 px-1.5 text-[11px] text-primary"
            title="Колір запропоновано сервісом"
          >
            ШІ
          </Badge>
        ) : null}
      </span>
    </div>
  );
}

/** Слайдер фотографий; полноэкранный просмотр с зумом — ProductImageLightbox. */
function ProductGallery({ images, title }: { images: string[]; title: string }) {
  const [imageIndex, setImageIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [isZoomed, setIsZoomed] = useState(false);

  const safeIndex = images.length > 0 ? imageIndex % images.length : 0;
  const currentImage = images[safeIndex];
  const imageFailed = currentImage ? failedImages.has(currentImage) : false;

  const showPrev = () => {
    if (images.length < 2) return;
    setImageIndex((index) => (index - 1 + images.length) % images.length);
  };

  const showNext = () => {
    if (images.length < 2) return;
    setImageIndex((index) => (index + 1) % images.length);
  };

  const handleError = () => {
    if (!currentImage) return;
    setFailedImages((current) => {
      const next = new Set(current);
      next.add(currentImage);
      return next;
    });
  };

  return (
    <div className="relative h-72 w-full overflow-hidden rounded-xl bg-white ring-1 ring-hairline sm:h-full sm:min-h-80 dark:bg-muted">
      {currentImage && !imageFailed ? (
        <button
          type="button"
          onClick={() => setIsZoomed(true)}
          className="absolute inset-0 flex cursor-zoom-in items-center justify-center p-2"
          aria-label="Збільшити фото"
          title="Натисніть, щоб збільшити"
        >
          <span className="relative block h-full w-full">
            <Image
              src={currentImage}
              alt={title}
              fill
              sizes="(max-width: 640px) 100vw, 640px"
              className="object-contain"
              unoptimized
              draggable={false}
              onError={handleError}
            />
          </span>
        </button>
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
          <HugeiconsIcon icon={ImageNotFound01Icon} className="size-8" />
          {images.length === 0 ? "Немає фото" : "Фото не завантажилося"}
        </div>
      )}

      {currentImage && !imageFailed ? (
        <button
          type="button"
          onClick={() => setIsZoomed(true)}
          className="absolute top-3 right-3 z-10 flex size-8 items-center justify-center rounded-full bg-background/75 shadow-e2 ring-1 ring-hairline backdrop-blur-md text-muted-foreground transition-colors hover:text-foreground"
          aria-label="Збільшити фото"
          title="Збільшити фото"
        >
          <HugeiconsIcon icon={ZoomInAreaIcon} className="size-4" />
        </button>
      ) : null}

      {images.length > 1 ? (
        <>
          <button
            type="button"
            onClick={showPrev}
            className="absolute top-1/2 left-3 flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-background/75 shadow-e2 ring-1 ring-hairline backdrop-blur-md text-foreground transition-[background-color,scale] hover:bg-background/90 active:scale-95"
            aria-label="Попереднє фото"
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} className="size-4" />
          </button>
          <button
            type="button"
            onClick={showNext}
            className="absolute top-1/2 right-3 flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-background/75 shadow-e2 ring-1 ring-hairline backdrop-blur-md text-foreground transition-[background-color,scale] hover:bg-background/90 active:scale-95"
            aria-label="Наступне фото"
          >
            <HugeiconsIcon icon={ArrowRight01Icon} className="size-4" />
          </button>
          <span className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background/75 shadow-e2 ring-1 ring-hairline backdrop-blur-md px-2.5 py-0.5 text-xs text-muted-foreground tabular-nums">
            {safeIndex + 1} / {images.length}
          </span>
        </>
      ) : null}

      {isZoomed && currentImage && !imageFailed ? (
        <ProductImageLightbox
          images={images}
          title={title}
          initialIndex={safeIndex}
          onClose={() => setIsZoomed(false)}
        />
      ) : null}
    </div>
  );
}

/**
 * Диалог с фотографиями, характеристиками и описанием товара.
 */
export function ProductDetailsDialog({
  product,
  open,
  onOpenChange,
}: {
  product: Product | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const fields = product
    ? [
        { label: "Артикул", value: product.goodsArticle },
        {
          label: "Ціна",
          value: product.goodsPrice
            ? formatPriceUah(product.goodsPrice)
            : undefined,
        },
        { label: "Бренд", value: product.producersTitle },
        { label: "Продавець", value: product.sellerTitle },
        { label: "Категорія", value: product.categoryTitle },
        { label: "Розмір", value: product.size },
        {
          label: "Колір",
          value: product.color,
          suggested: product.colorSource === "suggested",
        },
        { label: "Зріст", value: product.height },
        { label: "EAN", value: product.ean },
        { label: "МДГ", value: product.mdg },
      ].filter(
        (
          field,
        ): field is { label: string; value: string; suggested?: boolean } =>
          typeof field.value === "string" && field.value.trim().length > 0,
      )
    : [];
  const description = product?.description?.trim() ?? "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Деталі товару</DialogTitle>
          <DialogDescription>{product?.goodsTitle ?? ""}</DialogDescription>
        </DialogHeader>

        {product ? (
          <div className="grid gap-5 sm:grid-cols-2">
            <ProductGallery
              key={product.id}
              images={product.imageUrls}
              title={product.goodsTitle}
            />

            <div className="flex min-w-0 flex-col gap-4">
              {fields.length > 0 ? (
                <div className="flex flex-col rounded-xl bg-well px-3.5 py-1">
                  {fields.map((field) => (
                    <Field
                      key={field.label}
                      label={field.label}
                      value={field.value}
                    />
                  ))}
                </div>
              ) : null}

              {description ? (
                <>
                  <Separator />
                  <div className="flex flex-col gap-1 pb-2">
                    <span className="text-sm text-muted-foreground">
                      Опис
                    </span>
                    <p className="text-sm leading-relaxed whitespace-pre-line">
                      {description}
                    </p>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        ) : null}

        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Закрити
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
