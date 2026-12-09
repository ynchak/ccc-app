"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  ImageNotFound01Icon,
  Refresh01Icon,
  ZoomInAreaIcon,
  ZoomOutIcon,
} from "@hugeicons/core-free-icons";

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.5;
/** Сдвиг стрелками клавиатуры при увеличении, px. */
const KEY_PAN_STEP = 80;

type Point = { x: number; y: number };

/**
 * Полноэкранный просмотр фото с зумом.
 *
 * Клик увеличивает в точке клика, кнопки «−»/«+» меняют масштаб от центра,
 * Ctrl/⌘ + колесо — плавный зум к курсору. Увеличенное фото двигается
 * перетаскиванием, колесом/тачпадом и стрелками; сдвиг ограничен краями.
 * Компонент рендерится только когда просмотр открыт, поэтому состояние
 * всегда начинается со 100%.
 */
export function ProductImageLightbox({
  images,
  title,
  initialIndex,
  onClose,
}: {
  images: string[];
  title: string;
  initialIndex: number;
  onClose: () => void;
}) {
  const [imageIndex, setImageIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(images.length - 1, 0)),
  );
  const [view, setView] = useState<{ zoom: number; pan: Point }>({
    zoom: 1,
    pan: { x: 0, y: 0 },
  });
  const [isDragging, setIsDragging] = useState(false);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origin: Point;
  } | null>(null);
  const dragMovedRef = useRef(false);

  const { zoom, pan } = view;
  const currentImage = images[imageIndex];
  const imageFailed = currentImage ? failedImages.has(currentImage) : false;

  /** Не даём увести фото за край: сдвиг не больше «лишнего» размера. */
  const clampPan = useCallback((next: Point, nextZoom: number): Point => {
    const stage = stageRef.current;
    if (!stage || nextZoom <= 1) return { x: 0, y: 0 };
    const maxX = (stage.clientWidth * (nextZoom - 1)) / 2;
    const maxY = (stage.clientHeight * (nextZoom - 1)) / 2;
    return {
      x: Math.min(maxX, Math.max(-maxX, next.x)),
      y: Math.min(maxY, Math.max(-maxY, next.y)),
    };
  }, []);

  /**
   * Меняет масштаб так, чтобы точка `anchor` (координаты от центра сцены)
   * осталась под курсором. Без anchor — зум от центра.
   */
  const zoomTo = useCallback(
    (nextZoom: number, anchor: Point = { x: 0, y: 0 }) => {
      setView((current) => {
        const value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
        const ratio = value / current.zoom;
        const pan = {
          x: anchor.x - ratio * (anchor.x - current.pan.x),
          y: anchor.y - ratio * (anchor.y - current.pan.y),
        };
        return { zoom: value, pan: clampPan(pan, value) };
      });
    },
    [clampPan],
  );

  const panBy = useCallback(
    (dx: number, dy: number) => {
      setView((current) => ({
        ...current,
        pan: clampPan(
          { x: current.pan.x + dx, y: current.pan.y + dy },
          current.zoom,
        ),
      }));
    },
    [clampPan],
  );

  const resetZoom = useCallback(() => {
    setView({ zoom: 1, pan: { x: 0, y: 0 } });
  }, []);

  const showPrev = useCallback(() => {
    if (images.length < 2) return;
    setImageIndex((index) => (index - 1 + images.length) % images.length);
    resetZoom();
  }, [images.length, resetZoom]);

  const showNext = useCallback(() => {
    if (images.length < 2) return;
    setImageIndex((index) => (index + 1) % images.length);
    resetZoom();
  }, [images.length, resetZoom]);

  const handleError = () => {
    if (!currentImage) return;
    setFailedImages((current) => {
      const next = new Set(current);
      next.add(currentImage);
      return next;
    });
  };

  /** Координаты события относительно центра сцены. */
  const pointFromEvent = (clientX: number, clientY: number): Point => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clientX - rect.left - rect.width / 2,
      y: clientY - rect.top - rect.height / 2,
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragMovedRef.current = false;
    if (zoom <= 1 || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: pan,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMovedRef.current = true;
    setView((current) => ({
      ...current,
      pan: clampPan(
        { x: drag.origin.x + dx, y: drag.origin.y + dy },
        current.zoom,
      ),
    }));
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (dragMovedRef.current) {
      dragMovedRef.current = false;
      return;
    }
    if (zoom >= MAX_ZOOM) return;
    zoomTo(zoom + ZOOM_STEP, pointFromEvent(event.clientX, event.clientY));
  };

  // Колесо/тачпад: Ctrl/⌘ (и щипок на тачпаде) — зум к курсору, иначе —
  // сдвиг увеличенного фото. Нужен не-пассивный слушатель, чтобы гасить
  // прокрутку страницы, поэтому вешаем его вручную.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const scale =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
      const dx = event.deltaX * scale;
      const dy = event.deltaY * scale;
      if (event.ctrlKey || event.metaKey) {
        const rect = stage.getBoundingClientRect();
        const anchor = {
          x: event.clientX - rect.left - rect.width / 2,
          y: event.clientY - rect.top - rect.height / 2,
        };
        setView((current) => {
          const value = Math.min(
            MAX_ZOOM,
            Math.max(MIN_ZOOM, current.zoom * Math.exp(-dy * 0.01)),
          );
          const ratio = value / current.zoom;
          return {
            zoom: value,
            pan: clampPan(
              {
                x: anchor.x - ratio * (anchor.x - current.pan.x),
                y: anchor.y - ratio * (anchor.y - current.pan.y),
              },
              value,
            ),
          };
        });
        return;
      }
      // Обычное колесо мыши крутит только по вертикали: Shift — по горизонтали.
      if (event.shiftKey && dx === 0) panBy(-dy, 0);
      else panBy(-dx, -dy);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [clampPan, panBy]);

  // При изменении размера окна возвращаем сдвиг в допустимые границы.
  useEffect(() => {
    const onResize = () =>
      setView((current) => ({
        ...current,
        pan: clampPan(current.pan, current.zoom),
      }));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clampPan]);

  // Слушаем в фазе захвата и гасим событие, чтобы Escape закрывал только
  // просмотр, а не диалог товара под ним.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const zoomed = view.zoom > 1;
      let handled = true;
      switch (event.key) {
        case "Escape":
          onClose();
          break;
        case "ArrowLeft":
          if (zoomed) panBy(KEY_PAN_STEP, 0);
          else showPrev();
          break;
        case "ArrowRight":
          if (zoomed) panBy(-KEY_PAN_STEP, 0);
          else showNext();
          break;
        case "ArrowUp":
          if (zoomed) panBy(0, KEY_PAN_STEP);
          else handled = false;
          break;
        case "ArrowDown":
          if (zoomed) panBy(0, -KEY_PAN_STEP);
          else handled = false;
          break;
        case "+":
        case "=":
          zoomTo(view.zoom + ZOOM_STEP);
          break;
        case "-":
          zoomTo(view.zoom - ZOOM_STEP);
          break;
        case "0":
          resetZoom();
          break;
        default:
          handled = false;
      }
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose, panBy, resetZoom, showNext, showPrev, view.zoom, zoomTo]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label="Перегляд фото"
      data-lightbox=""
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute top-4 right-4 z-20 flex size-9 items-center justify-center rounded-full bg-white/12 text-white ring-1 ring-white/10 backdrop-blur-md transition-[background-color,scale] hover:bg-white/20 active:scale-95"
        aria-label="Закрити перегляд"
      >
        <HugeiconsIcon icon={Cancel01Icon} className="size-5" />
      </button>

      <div
        ref={stageRef}
        className={`relative h-[90vh] w-[90vw] touch-none overflow-hidden select-none ${
          zoom > 1
            ? isDragging
              ? "cursor-grabbing"
              : "cursor-grab"
            : "cursor-zoom-in"
        }`}
        onClick={handleStageClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {currentImage && !imageFailed ? (
          <div
            className={`relative h-full w-full will-change-transform ${
              isDragging ? "" : "transition-transform duration-150 ease-out"
            }`}
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            }}
          >
            <Image
              src={currentImage}
              alt={title}
              fill
              sizes="90vw"
              className="pointer-events-none object-contain select-none"
              unoptimized
              draggable={false}
              onError={handleError}
            />
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-white/70">
            <HugeiconsIcon icon={ImageNotFound01Icon} className="size-8" />
            Фото не завантажилося
          </div>
        )}
      </div>

      {images.length > 1 ? (
        <>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              showPrev();
            }}
            className="absolute top-1/2 left-4 z-20 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/12 text-white ring-1 ring-white/10 backdrop-blur-md transition-[background-color,scale] hover:bg-white/20 active:scale-95"
            aria-label="Попереднє фото"
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} className="size-5" />
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              showNext();
            }}
            className="absolute top-1/2 right-4 z-20 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/12 text-white ring-1 ring-white/10 backdrop-blur-md transition-[background-color,scale] hover:bg-white/20 active:scale-95"
            aria-label="Наступне фото"
          >
            <HugeiconsIcon icon={ArrowRight01Icon} className="size-5" />
          </button>
          <span className="pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-full bg-white/10 px-2.5 py-1 text-xs text-white">
            {imageIndex + 1} / {images.length}
          </span>
        </>
      ) : null}

      <div
        className="absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full bg-white/12 p-1 text-white ring-1 ring-white/10 backdrop-blur-md"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => zoomTo(zoom - ZOOM_STEP)}
          disabled={zoom <= MIN_ZOOM}
          className="flex size-8 items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:opacity-40"
          aria-label="Зменшити"
        >
          <HugeiconsIcon icon={ZoomOutIcon} className="size-4" />
        </button>
        <span className="min-w-12 text-center text-xs tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => zoomTo(zoom + ZOOM_STEP)}
          disabled={zoom >= MAX_ZOOM}
          className="flex size-8 items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:opacity-40"
          aria-label="Збільшити"
        >
          <HugeiconsIcon icon={ZoomInAreaIcon} className="size-4" />
        </button>
        <span className="hidden px-1 text-xs text-white/60 sm:inline">
          {zoom > 1 ? "тягніть або гортайте, щоб рухати" : "клік — збільшити"}
        </span>
        <button
          type="button"
          onClick={resetZoom}
          disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
          className="flex size-8 items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:opacity-40"
          aria-label="Скинути масштаб"
        >
          <HugeiconsIcon icon={Refresh01Icon} className="size-4" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
