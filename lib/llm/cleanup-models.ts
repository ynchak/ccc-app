/**
 * Модели для очистки названий и их настройки.
 *
 * Настройки зависят от модели и проверяются на наборе `eval/`: Haiku без
 * рассуждения начинает удалять лишнее, а Inkling с рассуждением ломает JSON.
 * Поэтому они живут здесь, рядом с кодом, а переменная окружения
 * `AI_GATEWAY_MODEL` только выбирает модель. Новую модель сначала
 * прогоняем через `eval/run-cleanup.ts`, потом добавляем сюда.
 */

export interface CleanupModelPreset {
  /** Включено ли рассуждение. */
  reasoning: boolean;
}

export const DEFAULT_CLEANUP_MODEL = "thinkingmachines/inkling-2-mini";

export const CLEANUP_MODELS: Record<string, CleanupModelPreset> = {
  // 145–147/150, лишних удалений 0, ~2 с на батч.
  "thinkingmachines/inkling-2-mini": { reasoning: false },
  // 147–148/150, лишних удалений 0, ~9 с на батч, в ~4 раза дороже.
  "anthropic/claude-haiku-5.5": { reasoning: true },
};

/**
 * Дополнительные поля запроса для модели. Для модели не из таблицы —
 * ничего: шлюз использует настройки провайдера по умолчанию.
 */
export function cleanupRequestOptions(model: string): Record<string, unknown> {
  const preset = CLEANUP_MODELS[model];
  if (!preset || preset.reasoning) return {};
  return { reasoning: { enabled: false } };
}
