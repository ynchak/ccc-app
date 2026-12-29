/**
 * Удаление цвета, размера и роста из названий групп.
 *
 * Модель размечает каждый токен. Применение и защита бренда/артикула
 * выполняются кодом.
 */

import {
  colorIdsForWord,
  findColorIndexes,
  hintColorWords,
  isColorModifier,
  normalizeColorWord,
} from "@/lib/grouping/color-lexicon";
import {
  capitalizeTitle,
  unescapeTitle,
} from "@/lib/grouping/title-text";

export interface CleanTitleInput {
  id: string;
  title: string;
  brand?: string;
  article?: string;
  size?: string;
  color?: string;
  height?: string;
  category?: string;
}

export type TitleLabel =
  | "color"
  | "size"
  | "height"
  | "article"
  | "brand"
  | "model"
  | "other";

export interface ModelTitleResult {
  id: string;
  labels: string[];
  confidence: number;
}

export interface CleanTitleResult {
  id: string;
  title: string;
  originalTitle: string;
  removed: string[];
  /** Нормализованный цвет, найденный в исходном названии. */
  color?: string;
  confidence: number;
}

/**
 * Версия очистки. Меняется и при правке промпта, и при правке кода
 * применения разметки: кэш хранит готовое название, а не разметку.
 * v6: слово-цвет как модель («Merlini Бордо»), «50 (L)», «сірий з бежевим».
 */
export const CLEANUP_PROMPT_VERSION = "clean-color-size-height-v6";

/**
 * Старые версии, кэш которых можно переиспользовать.
 *
 * Пусто: v4/v5 могли удалить слово-цвет из названия модели («Бордо»),
 * а дочистка кэша вернуть его не может, поэтому они пересчитываются.
 */
export const LEGACY_CLEANUP_PROMPT_VERSIONS: string[] = [];

const REMOVABLE_LABELS = new Set<TitleLabel>(["color", "size", "height"]);

/** Разбивает название на слова, сохраняя порядок. */
export function tokenizeTitle(title: string): string[] {
  return title.trim().split(/\s+/).filter(Boolean);
}

const SIZE_LABEL_RE =
  /^(?:размер(?:ы|ов|ам|ами|ах|ом|е)?|розмір(?:и|ів|ам|ами|ах|ом|і)?|sizes?)$/u;

const COLOR_LABEL_RE =
  /^(?:цвет|цвета|цвету|цветом|цвете|колір|кольору|кольором|кольорі|кольори|кольорів|colou?rs?)$/u;

/** Служебная подпись перед значением: «размер», «колір», «цвет:» и т.п. */
function isServiceLabel(token: string): boolean {
  const normalized = normalizeToken(token);
  return SIZE_LABEL_RE.test(normalized) || COLOR_LABEL_RE.test(normalized);
}

/**
 * Убирает служебные подписи размера и цвета перед отправкой в LLM.
 *
 * Удаляется только отдельное слово: «розмір», «розмір:», «(розмір)»,
 * «size», «колір:», «цвет», но не «розмірний» и не «кольоровий».
 *
 * После запятой без пробела добавляется пробел: «низом,XXXL» — иначе это
 * один токен, и размер нельзя удалить отдельно от слова. Запятая между
 * цифрами («40,5») не трогается.
 */
export function normalizeTitleBeforeLlm(title: string): string {
  return unescapeTitle(title)
    .replace(/(?<=\p{L}),(?=[\p{L}\d])|(?<=\d),(?=\p{L})/gu, ", ")
    .split(/\s+/)
    .filter(Boolean)
    .filter((token) => !isServiceLabel(token))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeToken(token: string): string {
  return token
    .toLowerCase()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function brandProtected(token: string, brand?: string): boolean {
  const clean = normalizeToken(token);
  if (!clean || !brand) return false;
  return tokenizeTitle(brand)
    .map(normalizeToken)
    .some((brandWord) => brandWord === clean);
}

/** Артикул защищаем только при точном совпадении с полем article. */
function articleProtected(token: string, article?: string): boolean {
  const clean = normalizeToken(token);
  const normalizedArticle = article ? normalizeToken(article) : "";
  return Boolean(clean && normalizedArticle && clean === normalizedArticle);
}

export function isTitleLabel(value: string): value is TitleLabel {
  return (
    value === "color" ||
    value === "size" ||
    value === "height" ||
    value === "article" ||
    value === "brand" ||
    value === "model" ||
    value === "other"
  );
}

function isNumericToken(token: string): boolean {
  return /^\d+(?:[.,]\d+)?$/.test(normalizeToken(token));
}

function sizeIsNumeric(size: string): boolean {
  return /^\d+(?:[.,]\d+)?$/.test(normalizeToken(size));
}

/** Буквенный размер в скобках: «(L)», «(XL)», «(2XL)». */
function isBracketedLetterSize(token: string): boolean {
  return /^\(\d?X{0,4}[SML]\)$/i.test(token);
}

/** Индекс последнего токена, точно совпадающего с размером из данных. */
function findSizeAnchor(tokens: string[], size?: string): number | null {
  if (!size?.trim()) return null;
  const normalized = normalizeToken(size);
  if (!normalized) return null;
  for (let index = tokens.length - 1; index >= 0; index--) {
    if (normalizeToken(tokens[index]) === normalized) return index;
  }
  return null;
}

/** Совпадает ли слово с цветом из поля цвета товара. */
function matchesColorHint(token: string, colorHint?: string): boolean {
  const hintWords = hintColorWords(colorHint);
  if (hintWords.length === 0) return false;
  if (hintWords.includes(normalizeColorWord(token))) return true;
  const hintIds = new Set(hintWords.flatMap((word) => colorIdsForWord(word)));
  return colorIdsForWord(token).some((id) => hintIds.has(id));
}

const MODEL_LABELS = new Set(["model", "brand", "article"]);

/** Связки внутри составного цвета: «сірий з бежевим». */
const COLOR_CONNECTORS = new Set(
  ["з", "із", "зі", "с", "со", "і", "й", "та", "и", "and", "with"],
);

/**
 * Слово из словаря цветов, которое в этом названии, скорее всего, часть
 * модели: «Бордо» в «Merlini Бордо 100001025 фіолетовий» при цвете
 * «Фиолетовый». Работает только при заполненном поле цвета и только для
 * слов, не совпадающих с ним:
 * - цвет товара уже есть в названии другим словом — слово остаётся, даже
 *   если LLM пометила его цветом (при сомнении оставляем);
 * - иначе слово остаётся, если LLM пометила его моделью/брендом/артикулом.
 */
function colorWordIsModel(
  index: number,
  tokens: string[],
  colorHint: string | undefined,
  labels: readonly string[] | null,
): boolean {
  if (hintColorWords(colorHint).length === 0) return false;
  if (colorIdsForWord(tokens[index]).length === 0) return false;
  if (matchesColorHint(tokens[index], colorHint)) return false;
  const hintInTitle = tokens.some(
    (token, other) => other !== index && matchesColorHint(token, colorHint),
  );
  if (hintInTitle) return true;
  const label = labels?.[index];
  return Boolean(label && MODEL_LABELS.has(label));
}

/**
 * Индексы цвета и соседних модификаторов.
 *
 * Цвет определяется словарём, а не только разметкой модели. Бренд и артикул
 * остаются защищёнными: «Black» в бренде Black Label не удаляется. Слово из
 * словаря, которое по полю цвета и разметке выглядит частью модели, тоже
 * остаётся (см. `colorWordIsModel`).
 */
function collectColorIndexes(
  tokens: string[],
  input: Pick<CleanTitleInput, "brand" | "article" | "color">,
  labels: readonly string[] | null = null,
): Set<number> {
  const detected = findColorIndexes(tokens, input.color);
  const indexes = new Set<number>();

  const add = (index: number) => {
    const token = tokens[index];
    if (brandProtected(token, input.brand)) return;
    if (articleProtected(token, input.article)) return;
    indexes.add(index);
  };

  for (const index of detected) {
    if (colorWordIsModel(index, tokens, input.color, labels)) {
      continue;
    }
    add(index);

    let left = index - 1;
    while (left >= 0 && isColorModifier(tokens[left])) {
      add(left);
      left--;
    }

    let right = index + 1;
    while (right < tokens.length && isColorModifier(tokens[right])) {
      add(right);
      right++;
    }
  }

  // «сірий з бежевим», «black and white»: связка между двумя цветами —
  // часть составного цвета.
  for (let index = 1; index < tokens.length - 1; index++) {
    if (
      COLOR_CONNECTORS.has(normalizeToken(tokens[index])) &&
      indexes.has(index - 1) &&
      indexes.has(index + 1)
    ) {
      indexes.add(index);
    }
  }

  return indexes;
}

/** Названия цветов для результата очистки, без повторов одного цвета. */
function collectColorNames(
  tokens: string[],
  indexes: Set<number>,
): string | undefined {
  const names: string[] = [];
  const seenIds = new Set<string>();
  const seenWords = new Set<string>();

  for (const index of [...indexes].sort((a, b) => a - b)) {
    const token = tokens[index];
    const normalized = normalizeToken(token);
    if (!normalized) continue;

    const ids = colorIdsForWord(token);
    if (ids.length > 0) {
      if (ids.some((id) => seenIds.has(id))) continue;
      for (const id of ids) seenIds.add(id);
    } else {
      if (seenWords.has(normalized)) continue;
      seenWords.add(normalized);
    }

    names.push(normalized);
  }

  return names.length > 0 ? names.join(" ") : undefined;
}

/** Результат дочистки готового названия. */
export interface FinalizeCleanTitleResult {
  title: string;
  removed: string[];
  color?: string;
}

/**
 * Дочищает готовое название от цветов.
 *
 * Используется для результатов из кэша: они могли быть получены старой
 * версией промпта, когда цвет остался в названии.
 */
export function finalizeCleanTitle(
  title: string,
  input: Pick<CleanTitleInput, "brand" | "article" | "color">,
): FinalizeCleanTitleResult {
  const tokens = tokenizeTitle(title);
  const colorIndexes = collectColorIndexes(tokens, input);
  if (colorIndexes.size === 0) return { title, removed: [] };

  const removedTokens = tokens.filter((_, index) => colorIndexes.has(index));
  const cleaned = normalizeTitleAfterLlm(
    tokens
      .filter((_, index) => !colorIndexes.has(index))
      .join(" "),
  );
  const safeCleaned =
    cleaned.length >= 2 && /[\p{L}\p{N}]/u.test(cleaned)
      ? cleaned
      : title;

  if (safeCleaned === title) return { title, removed: [] };

  return {
    title: safeCleaned,
    removed: removedTokens,
    color: collectColorNames(tokens, colorIndexes),
  };
}

const OPEN_BRACKETS = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
]);
const CLOSE_BRACKETS = new Map([
  [")", "("],
  ["]", "["],
  ["}", "{"],
]);

/**
 * Убирает одиночные открывающие/закрывающие скобки и лишние тире.
 *
 * Парные скобки сохраняются, например артикул в `(HDSYR_839)`.
 * Тире-разделители остаются от удалённых слов: «CL1064089 - S - Синій» →
 * «CL1064089 - -». Отдельные тире по краям убираются, подряд идущие
 * заменяются одним. Тире внутри слова («abc-12») не трогается.
 */
export function normalizeTitleAfterLlm(value: string): string {
  const text = unescapeTitle(value);
  const stack: Array<{ close: string; index: number }> = [];
  const remove = new Set<number>();

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    const close = OPEN_BRACKETS.get(char);
    if (close) {
      stack.push({ close, index });
      continue;
    }

    const open = CLOSE_BRACKETS.get(char);
    if (!open) continue;

    const last = stack[stack.length - 1];
    if (last && last.close === char) {
      stack.pop();
    } else {
      remove.add(index);
    }
  }

  for (const item of stack) remove.add(item.index);

  let result = "";
  for (let index = 0; index < text.length; index++) {
    if (!remove.has(index)) result += text[index];
  }

  return capitalizeTitle(
    result
      .replace(/[([{]\s*[)\]}]/g, "")
      .replace(/\s+/g, " ")
      .replace(/\s+([,.;:!?])/g, "$1")
      .replace(/(?<=^|\s)([-–—])(?:\s+[-–—])+(?=\s|$)/g, "$1")
      .replace(/^(?:[\s,;:]|[-–—](?=\s|$))+|(?:[\s,;:]|(?<=\s)[-–—])+$/g, "")
      .trim(),
  );
}

/** Применяет разметку модели: labels -> очищенное название. */
export function applyModelResults(
  inputs: CleanTitleInput[],
  results: ModelTitleResult[],
): CleanTitleResult[] {
  const resultById = new Map(results.map((result) => [result.id, result]));

  return inputs.map((input) => {
    const tokens = tokenizeTitle(input.title);
    const modelResult = resultById.get(input.id);
    const labels =
      modelResult &&
      modelResult.confidence >= 0.5 &&
      modelResult.labels.length === tokens.length
        ? modelResult.labels
        : null;
    const sizeAnchor = findSizeAnchor(tokens, input.size);
    const remove = new Set<number>();
    const colorIndexes = new Set<number>();

    if (labels) {
      labels.forEach((rawLabel, index) => {
        if (!isTitleLabel(rawLabel) || !REMOVABLE_LABELS.has(rawLabel)) {
          return;
        }

        const token = tokens[index];
        if (brandProtected(token, input.brand)) return;
        if (articleProtected(token, input.article)) return;
        if (
          rawLabel === "color" &&
          colorWordIsModel(index, tokens, input.color, labels)
        ) {
          return;
        }
        if (rawLabel === "color") colorIndexes.add(index);

        // Числа до найденного размера — это, скорее всего, номер модели.
        // Для буквенного размера разрешаем одно число непосредственно перед ним.
        if (
          rawLabel === "size" &&
          sizeAnchor !== null &&
          index < sizeAnchor &&
          isNumericToken(token) &&
          (sizeIsNumeric(input.size ?? "") || index !== sizeAnchor - 1)
        ) {
          return;
        }

        remove.add(index);
      });
    }

    // Цвет удаляем детерминированно, как размер: модель может ошибиться и
    // посчитать «Black» частью названия модели рядом со словом Vintage.
    for (const index of collectColorIndexes(tokens, input, labels)) {
      colorIndexes.add(index);
      remove.add(index);
    }

    // Если в данных есть размер, удаляем его даже при неполной разметке модели.
    if (sizeAnchor !== null) {
      remove.add(sizeAnchor);
      // «50 (L)», «42 (XL)»: буквенный размер в скобках дублирует числовой
      // перед ним. Число сразу перед таким размером — тоже размер.
      const before = sizeAnchor - 1;
      if (
        before >= 0 &&
        isBracketedLetterSize(tokens[sizeAnchor]) &&
        isNumericToken(tokens[before]) &&
        !articleProtected(tokens[before], input.article)
      ) {
        remove.add(before);
      }
    }

    // «см» — служебная единица размера. Если рядом удалили число,
    // убираем и её, чтобы не оставалось «327 см».
    for (let index = 0; index < tokens.length; index++) {
      if (normalizeToken(tokens[index]) !== "см") continue;
      if (remove.has(index - 1) || remove.has(index + 1)) remove.add(index);
    }

    const removedTokens = tokens.filter((_, index) => remove.has(index));
    const cleaned = normalizeTitleAfterLlm(
      tokens
        .filter((_, index) => !remove.has(index))
        .join(" "),
    );

    const safeCleaned =
      cleaned.length >= 2 && /[\p{L}\p{N}]/u.test(cleaned)
        ? cleaned
        : input.title;

    return {
      id: input.id,
      title: safeCleaned,
      originalTitle: input.title,
      removed: safeCleaned === input.title ? [] : removedTokens,
      color: collectColorNames(tokens, colorIndexes),
      confidence: modelResult?.confidence ?? 0,
    };
  });
}

/** Сообщения для LLM. */
export function buildCleanupMessages(inputs: CleanTitleInput[]) {
  return [
    {
      role: "system" as const,
      content:
        "Ты размечаешь токены в названиях групп товаров. Тебе дают JSON-массив групп: id, title, tokens, а также brand, article, size, color, height, category. Поля-подсказки могут быть пустыми — это нормально.\n\n" +
        "Верни для каждой группы массив labels строго той же длины, что и tokens, в том же порядке. Каждый элемент — одна метка: color, size, height, article, brand, model или other.\n\n" +
        "color — слово или словосочетание, обозначающее цвет: простой, составной через дефис, составной через пробел, с модификаторами вроде «светло», «тёмно», «очень тёмный». Удаляется. Английские названия цветов (black, white, beige, grey/gray, brown, red, pink, purple, blue, green, yellow, orange, navy, khaki, burgundy, mint, olive, cream и подобные) — тоже color, даже если рядом стоят слова модели: Vintage, Lace, Pro, Classic, Retro. Например, в «Кеды женские Converse Chuck Taylor LO Pro Lacey Lace Black Vintage черные 41 (A20655C)» слово Black — color, а Vintage — model/other. Поле color может быть на другом языке: если color = «Черный», а в title есть Black, это color. Удаляй все найденные в title цвета, даже если они не совпадают с полем color.\n\n" +
        "size — любое обозначение размера: XS, S, M, L, XL, XXL, 2XL, 3XL, 4XL, 5XL, XXXL, числовые размеры, размеры в скобках, несколько токенов размера подряд. Удаляется.\n\n" +
        "height — число или диапазон, обозначающий рост: 98, 102, 110-112, 110–112, 108 см. Это не номер модели и не размер одежды. Удаляется.\n\n" +
        "article — артикул или код варианта. Он не обязан быть в скобках, может быть числовым, буквенным или смешанным, может содержать дефисы. Не удаляется.\n\n" +
        "brand — бренд или производитель. Может отсутствовать. model — номер или название модели; может отсутствовать. article, brand и model не удаляются.\n\n" +
        "other — всё остальное. Если сомневаешься между размером и кодом модели/артикулом — ставь other, а не size. Если сомневаешься между цветом и обычным прилагательным — ставь other. Не придумывай отсутствующие поля. Не переписывай title.",
    },
    {
      role: "user" as const,
      content: JSON.stringify(
        inputs.map((input) => ({
          id: input.id,
          title: input.title,
          tokens: tokenizeTitle(input.title),
          brand: input.brand ?? "",
          article: input.article ?? "",
          size: input.size ?? "",
          color: input.color ?? "",
          height: input.height ?? "",
          category: input.category ?? "",
        })),
      ),
    },
  ];
}

/** JSON-схема ответа для structured output. */
export const CLEANUP_RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["results"],
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "labels", "confidence"],
        properties: {
          id: { type: "string" },
          labels: {
            type: "array",
            items: {
              type: "string",
              enum: [
                "color",
                "size",
                "height",
                "article",
                "brand",
                "model",
                "other",
              ],
            },
          },
          confidence: { type: "number" },
        },
      },
    },
  },
} as const;
