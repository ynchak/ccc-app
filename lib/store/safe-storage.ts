import { createJSONStorage } from "zustand/middleware";

/**
 * JSON-хранилище для zustand persist поверх localStorage. На сервере
 * (SSR) localStorage нет — подставляется пустая заглушка.
 */
export function safeLocalStorage<T>() {
  return createJSONStorage<T>(() =>
    typeof window !== "undefined"
      ? window.localStorage
      : {
          getItem: () => null,
          setItem: () => undefined,
          removeItem: () => undefined,
        },
  );
}
