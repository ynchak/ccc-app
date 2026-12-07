import assert from "node:assert/strict";
import { test } from "node:test";

import { chunkArray, runPool } from "@/lib/pool";

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

test("chunkArray: делит на батчи с хвостом", () => {
  assert.deepEqual(chunkArray([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunkArray([], 3), []);
});

test("runPool: обрабатывает все элементы, не больше concurrency одновременно", async () => {
  let active = 0;
  let peak = 0;
  const done: number[] = [];
  await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
    active++;
    peak = Math.max(peak, active);
    await tick();
    done.push(item);
    active--;
  });
  assert.equal(peak, 3);
  assert.deepEqual(done.sort(), [1, 2, 3, 4, 5, 6, 7]);
});

test("runPool: shouldStop останавливает все потоки", async () => {
  let stop = false;
  const started: number[] = [];
  await runPool(
    [1, 2, 3, 4, 5, 6, 7, 8],
    2,
    async (item) => {
      started.push(item);
      // Элемент 2 ставит флаг, пока элемент 1 ещё выполняется.
      await new Promise((resolve) => setTimeout(resolve, item === 1 ? 20 : 1));
      if (item === 2) stop = true;
    },
    () => stop,
  );
  // Уже начатые элементы (1, 2) завершаются, новые не берутся.
  assert.deepEqual(started.sort(), [1, 2]);
});

test("runPool: ошибка воркера пробрасывается", async () => {
  await assert.rejects(
    runPool([1, 2, 3], 2, async (item) => {
      if (item === 2) throw new Error("boom");
    }),
    /boom/,
  );
});
