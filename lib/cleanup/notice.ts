import { suggestionsLabel } from "@/lib/plural";
import type { CleanupRunResult } from "@/lib/store/app-store";

/**
 * Короткий итог обработки для уведомления. Пользователю не важно, как
 * устроена обработка (чистка, артикулы, Jev, стоимость), — только есть ли
 * предложения и не сломалось ли что-то.
 */
export function cleanupNotice(result: CleanupRunResult): {
  /** « Є 3 пропозиції об’єднання.» или пустая строка. */
  suggestions: string;
  /** Описание проблемы или пустая строка. */
  problem: string;
} {
  const jevIncomplete =
    !result.jevSkipped &&
    result.jevPairs !== undefined &&
    result.jevAnswered !== undefined &&
    result.jevAnswered < result.jevPairs;
  return {
    suggestions:
      result.suggestions.length > 0
        ? ` Є ${suggestionsLabel(result.suggestions.length)} об’єднання.`
        : "",
    problem:
      result.failed > 0
        ? " Частину назв не вдалося підготувати."
        : result.jevFailed || jevIncomplete
          ? " Не всі групи вдалося перевірити."
          : "",
  };
}
