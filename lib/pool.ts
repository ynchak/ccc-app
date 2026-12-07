/** Делит массив на батчи. */
export function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/**
 * Обрабатывает элементы не более чем в `concurrency` параллельных потоках.
 * `shouldStop` проверяется перед каждым следующим элементом: если вернул
 * true, все потоки заканчивают работу. Ошибка из `worker` прерывает пул.
 */
export async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  shouldStop: () => boolean = () => false,
): Promise<void> {
  let next = 0;
  const run = async () => {
    while (!shouldStop() && next < items.length) {
      const item = items[next];
      next++;
      await worker(item);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, run),
  );
}
