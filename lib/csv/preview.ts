import type { ClusteredGroup } from "@/lib/grouping/cluster";
import type { ParsedProduct } from "@/lib/types";

/** Почему товар не сгруппируется по фото. Одиночная группа — не проблема. */
export type PreviewIssueReason = "no-photo" | "invalid-url";

export interface PreviewIssue {
  goodsId: string;
  title: string;
  reason: PreviewIssueReason;
  imageCount: number;
}

export interface ImportPreviewSummary {
  totalProducts: number;
  totalGroups: number;
  productsWithoutPhotos: number;
  productsWithInvalidUrls: number;
  invalidPhotoUrls: number;
  groupsWithoutPhotos: number;
  singletonGroups: number;
  noPhotoPercent: number;
  issues: PreviewIssue[];
}

function isValidPhotoUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Проверяет ссылки и собирает данные для предпросмотра импорта. */
export function buildImportPreview(
  products: ParsedProduct[],
  groups: ClusteredGroup[],
): ImportPreviewSummary {
  let productsWithoutPhotos = 0;
  let productsWithInvalidUrls = 0;
  let invalidPhotoUrls = 0;
  let groupsWithoutPhotos = 0;

  groups.forEach((group) => {
    const hasPhoto = group.memberIndexes.some((index) =>
      products[index]?.imageUrls.some(isValidPhotoUrl),
    );
    if (!hasPhoto) groupsWithoutPhotos++;
  });

  const issues: PreviewIssue[] = [];
  products.forEach((product) => {
    const invalidCount = product.imageUrls.filter(
      (url) => !isValidPhotoUrl(url),
    ).length;
    const hasInvalid = invalidCount > 0;
    const hasUsablePhoto = product.imageUrls.some(isValidPhotoUrl);
    const hasNoPhoto = !hasUsablePhoto;
    if (hasNoPhoto) productsWithoutPhotos++;
    if (hasInvalid) {
      productsWithInvalidUrls++;
      invalidPhotoUrls += invalidCount;
    }

    const reason: PreviewIssueReason | null = hasInvalid
      ? "invalid-url"
      : hasNoPhoto
        ? "no-photo"
        : null;

    if (reason && issues.length < 10) {
      issues.push({
        goodsId: product.goodsId,
        title: product.goodsTitle,
        reason,
        imageCount: product.imageUrls.length,
      });
    }
  });

  const noPhotoPercent =
    products.length > 0
      ? (productsWithoutPhotos / products.length) * 100
      : 0;

  return {
    totalProducts: products.length,
    totalGroups: groups.length,
    productsWithoutPhotos,
    productsWithInvalidUrls,
    invalidPhotoUrls,
    groupsWithoutPhotos,
    singletonGroups: groups.filter(
      (group) => group.memberIndexes.length === 1,
    ).length,
    noPhotoPercent,
    issues,
  };
}
