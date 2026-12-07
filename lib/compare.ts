/** Сравнение строк по правилам украинского языка. */
export function compareUk(a: string, b: string): number {
  return a.localeCompare(b, "uk");
}

/**
 * Порядок «категория, затем название» — по нему нумеруются и
 * сортируются группы.
 */
export function compareByCategoryAndTitle(
  a: { categoryTitle?: string; title?: string },
  b: { categoryTitle?: string; title?: string },
): number {
  return (
    compareUk(a.categoryTitle || "", b.categoryTitle || "") ||
    compareUk(a.title || "", b.title || "")
  );
}
