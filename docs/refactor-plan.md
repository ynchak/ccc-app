# План рефакторинга (ревью от 2026-12-07)

Отмечать `[x]` по мере выполнения. После каждого этапа: `npm run typecheck && npm run lint && npm test`.

## Этап 1 — баги и lint (высший приоритет)

- [x] **Хуки после раннего `return`** — `components/categories/category-group-dialog.tsx`: `if (!cluster) return null;` (~стр. 258) стоит до трёх `useCallback` (~339, 373, 390). Перенести хуки выше return (или вынести тело в дочерний компонент, который рендерится только при `cluster`). Иначе падение «Rendered fewer hooks» при merge/undo с открытым диалогом.
- [x] **Счётчик «змінено» расходится при поиске** — `withFilteredClusters` в `components/categories/category-app.tsx:104` считает только смену категории, а `makeSection` в `useCategorySections` (`lib/store/category-store.ts`) — через `isClusterChanged` (категория + названия). Использовать `isClusterChanged` в обоих местах.
- [x] **Потеря стоимости ИИ** — `cleanTitlesWithLlm` в `lib/store/app-store.ts`: при ранних `return` (переключили файл / skipped) накопленный `costUsd` не пишется через `updateDatasetAiCost`. Записывать стоимость в `finally` / перед каждым ранним выходом.
- [x] **`return {skipped}` внутри воркера** очистки (цикл `runBatch` в `cleanTitlesWithLlm`) останавливает только этот воркер. Ввести общий флаг `aborted`, который проверяют все воркеры.
- [x] **Неатомарные обновления датасета** — `lib/db/idb.ts`: `updateDatasetCounts`, `updateDatasetClusterCount`, `updateDatasetCleanupRuns`, `updateDatasetAiCost`, `renameDataset` делают get+put в разных транзакциях. Заменить на `patchDataset(id, fn)` с одной readwrite-транзакцией. Также `commit()` в app-store пишет `putGroups`+`deleteGroups` двумя транзакциями — объединить.
- [x] **`await response.json()` без catch** — `app/api/clean-titles/route.ts` (ответ OpenRouter). Добавить `.catch(() => null)` → 502.
- [x] Lint: неиспользуемый импорт `DropdownMenuSeparator` в `category-group-dialog.tsx`; `setState` в `useEffect` в `components/categories/bulk-rename-dialog.tsx:58` — считать `regexError` через `useMemo`.
- [x] **Найдено при правке: цвет по блокам** — `handleSaveColor` в `category-group-dialog.tsx` перебирает цветовые блоки, но вызывает `updateClusterColor(cluster.id, color)` для всего кластера, поэтому последний блок перезаписывает цвет у всех товаров. Нужен метод стора, который меняет цвет конкретных товаров (`productIds` блока).

## Этап 2 — мёртвый код ✅

- [x] `lib/store/category-store.ts`: удалены `search`, `quickFilter`, `categoryFilter`, `page`, `pageSize` + сеттеры, `orderedClusterIds`, выбор товаров (`selectedProductIds`, `toggleProductSelection`, `clearProductSelection`), `useVisibleCategoryClusters`, тип `CategoryQuickFilter`. Вид живёт в `category-view-store.ts`.
  - Поправка к ревью: выбор кластеров (`toggle/add/remove/clearClusterSelection`, `selectedClusterIds`) и `splitClusterByCategory` **используются** — оставлены.
- [x] `category-view-store.ts`: поле `visibleLimits`.
- [x] `app-store.ts`: `moveProduct`, `createGroupFromProduct` (тесты переведены на `moveProducts`).
- [x] `idb.ts`: `putGroup`, `deleteGroup`, `deleteGroups`; дублированный комментарий в `saveDataset`.
- [x] Найдено сканированием экспортов: удалены неиспользуемые файлы `lib/export/xlsx.ts`, `lib/export/final-xlsx.ts`, `lib/export/category-xlsx.ts` (заменены `unified-xlsx.ts`), `lib/grouping/title-provider.ts`; `buildRenamePreview` + `ProductRenamePreview` в `lib/title-rename.ts`; тип `ParsedRow` в `lib/types.ts`.

## Этап 3 — дублирование ✅

- [x] `DatasetSidebar` + `useInlineRename` (`components/dataset-sidebar.tsx`); `AppSidebar` и `CategorySidebar` — тонкие обёртки. Диалог удаления файла внутри общего сайдбара. ⚠️ Проверить вручную в браузере: переименование (фокус после меню, Enter/Esc/blur) и удаление в обоих режимах.
- [x] `saveGroupedDataset` (`lib/grouping/persist.ts`) для импорта и перехода из Категорий. `saveDataset` связывает группы с товарами по `memberIndexes` в той же транзакции — без второй записи групп. Попутно: после импорта в список Группировки попадали файлы Категорий — исправлено (`loadGroupingDatasets`).
- [x] `matchesGroupQuery` / `matchesProductQuery` в `lib/product.ts`: поиск в `filterVisibleGroups` и в category-app (третья копия ушла с мёртвым кодом).
- [x] `isProductChanged` / `isCategoryChanged` в category-store: общий предикат для `isClusterChanged`, `changedProductsCount`, карточки и диалога группы.
- [x] `emptyCleanupResult(total, overrides)` вместо 7 литералов в `cleanTitlesWithLlm`.
- [x] `runPool` / `chunkArray` в `lib/pool.ts` вместо двух ручных пулов (с тестами).
- [x] `addNewGroup` в app-store вместо дублей объекта группы и maxOrder/maxNumber (`ensureOwnGroup`, `createGroupFromProducts`).
- [x] `absorbDuplicates` для `renameGroup` и `resetGroupTitle` (добавлен тест на сброс названия).
- [x] `requestJson` (`lib/api-client.ts`) для клиентов LLM и Jev (с тестами).
- [x] `lib/server/openrouter.ts`: `requireAuth`, `callOpenRouter` (таймаут, 429/502/504), `jsonError` для обоих роутов; добавлены тесты роутов.
- [x] Мелкие утилиты (`lib/compare.ts`, `lib/product.ts`, `lib/set.ts`, `lib/store/safe-storage.ts`): `sortProductIds` (в обоих сторах), `toggleInSet` (6 мест), SSR-safe localStorage (app-store + category-view-store), сортировка кластеров по `order` (5 раз), `productCategoryId(p)` вместо `originalCategoryId ?? categoryId` (12), константа `UNCATEGORIZED = "Без категорії"` (11), `compareUk` (22 `localeCompare(…, "uk")`).
- [x] Ключи настроек в `lib/settings-keys.ts`; `renameDataset` в обоих сторах через атомарный `dbRenameDataset` (`putDataset` удалён).

- [x] **Экспорт:** `unified-xlsx.ts` выбирает формат по `flow`: поток Категорий (режим Категории и Группировка после них) — два файла `-categories`/`-changes`, как раньше; обычная Группировка — один файл `id / Название / Категория / Группа`. Строки собираются чистыми функциями `lib/export/rows.ts` и `lib/export/change-rows.ts` (покрыты тестами); `category-rows.ts`, `final-rows.ts` удалены.

## Этап 4 — архитектура и производительность

- [x] Очистка ИИ разбита на этапы в `lib/cleanup/`: `titles.ts` (кэш + LLM), `apply.ts` (новые названия, слияние совпавших), `jev.ts` (пары, повторный проход, отмена). В сторе осталась оркестрация (~170 строк вместо ~500). Тесты на каждый этап. Селекторы в отдельный файл не выносили — выигрыш мал.
- [x] Undo категорий хранит только прежние версии затронутых кластеров/товаров и id созданных кластеров; отмена переписывает в базе только их (с тестом на цепочку из 4 операций, включая сверку с IndexedDB).
- [x] Статистика кластера (`clusterCategories`, `isClusterChanged`, `changedProductsCount`) кэшируется через WeakMap по ссылкам на кластер и Map товаров — все хуки и карточки используют один расчёт (с тестом на сброс кэша).
- [x] Кэш LLM: `getLlmCacheMany` / `putLlmCacheMany` — одна транзакция на чтение и одна на запись батча (с тестом: повторный запуск не ходит в LLM).
- [x] `ensureOwnGroup`: `Math.max(...arr)` убран (`addNewGroup`, этап 3.2). Оставшееся O(k·n) на практике незаметно — не трогаем.
- [x] Импорт в Категории: `saveDataset` пишет датасет, товары и кластеры одной транзакцией.
- [x] Нумерация групп: повторное использование номера удалённой группы с максимальным номером допустимо (решение 2026-12-07). Исправлен вводящий в заблуждение комментарий в `lib/grouping/numbering.ts`.
- [x] `proxy.ts`: сообщения на украинском. Промпт LLM, словарь цветов и заголовки XLSX — данные, оставлены как есть.

## Решения и проверки

- Экспорт обычной Группировки — без колонки «Цвет». Цвет понадобится только для режима «Топ продавець» при загрузке; эта логика ещё не реализована и ведётся в отдельном плане.
- Сайдбар после этапа 3.3 (переименование, удаление в обоих режимах) проверен вручную — работает.
