import { normalizeTitle } from "@/lib/grouping/cluster";
import { unescapeTitle } from "@/lib/grouping/title-text";
import { normalizeTitleAfterLlm, tokenizeTitle } from "@/lib/llm/title-cleanup";
import type { Group, Product } from "@/lib/types";

/**
 * Общая часть артикулов в названии группы.
 *
 * Название группы строится по первому товару, поэтому в нём остаётся код
 * конкретного варианта: «… like20672 (like40223-206741352)». Здесь код
 * сравнивается с названиями всех товаров группы, и остаётся только общее:
 * «… like20672», «nenka3903-c01 (nenka3797-S)» → «nenka3903 (nenka3797)».
 *
 * Меняются только коды. Обычные слова и размеры не трогаем: у продавцов
 * они могут различаться и внутри одной модели.
 */

interface Token {
  /** Скобки и знаки до и после самого слова. */
  before: string;
  core: string;
  after: string;
  bracketed: boolean;
}

function parseToken(raw: string): Token {
  const match = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(raw);
  const [, before = "", core = "", after = ""] = match ?? [];
  return {
    before,
    core,
    after,
    bracketed: /[([{]/.test(before) || /[)\]}]/.test(after),
  };
}

/** Размер, рост, их пары и диапазоны: XL, 4XL/5XL, 42(XL), 110-116, 170см. */
const SIZE_PART_RE = /^(?:\d{1,3}(?:[.,]\d+)?(?:см|cm)?|\d{0,2}[xх]{0,4}[smlсм])$/iu;

function isSizeLike(core: string): boolean {
  return core
    .split(/[-–—/()]+/)
    .filter(Boolean)
    .every((part) => SIZE_PART_RE.test(part));
}

/** Похоже ли слово на артикул. Короткое голое число («497») — нет. */
function isCode({ core, bracketed }: Token): boolean {
  if (!/\d/.test(core) || isSizeLike(core)) return false;
  return bracketed || /\D/.test(core) || core.length >= 5;
}

/** «nenka3903-c01» → nenka, 3903, -, c, 01. Числа не режем посередине. */
function segments(core: string): string[] {
  return core.match(/\d+|\p{L}+|[^\p{L}\d]+/gu) ?? [];
}

function commonLength(a: string[], b: string[]): number {
  let length = 0;
  while (
    length < a.length &&
    length < b.length &&
    a[length].toLowerCase() === b[length].toLowerCase()
  ) {
    length++;
  }
  return length;
}

/** Первые `length` частей кода; пустая строка, если они ничего не значат. */
function codePrefix(parts: string[], length: number): string {
  if (length === parts.length) return parts.join("");
  let end = length;
  // «c» от «c01» и «c02» — обрывок, а не общая часть.
  if (end > 0 && /^\p{L}/u.test(parts[end - 1]) && /^\d/.test(parts[end])) {
    end--;
  }
  while (end > 0 && !/[\p{L}\d]/u.test(parts[end - 1])) end--;
  const prefix = parts.slice(0, end).join("");
  // Одни буквы («like») — обычно приставка продавца, а не модель.
  const meaningful =
    /\d/.test(prefix) && prefix.replace(/[^\p{L}\d]/gu, "").length >= 3;
  return meaningful ? prefix : "";
}

/** Достаточно ли кода, чтобы узнать модель: «like20672», но не «2в1». */
function identifiesModel(code: string): boolean {
  return (code.match(/\d/g)?.length ?? 0) >= 3;
}

/** Подпись или тире перед удалённым кодом: «арт.», «код:», «-». */
function isDanglingLabel(raw: string): boolean {
  const { core } = parseToken(raw);
  return !core || /^(?:арт|артикул|код|art|article|sku)$/iu.test(core);
}

/**
 * Оставляет в названии только общую для всех товаров часть кодов.
 *
 * Код меняется, только если у каждого товара есть на его месте свой код
 * (в скобках или без, как в названии). Если у кого-то кода нет, продавцы
 * пишут названия по-разному и сравнивать не с чем — код остаётся.
 *
 * Код без общей части удаляется, только если в названии остаётся другой,
 * общий для группы. Иначе это единственный номер: некоторые продавцы вместо
 * артикула пишут число, которое растёт от товара к товару. Тогда остаётся
 * номер первого товара.
 */
export function keepCommonCodes(title: string, productTitles: string[]): string {
  if (productTitles.length < 2) return title;

  const productCodes = productTitles.map((productTitle) =>
    tokenizeTitle(unescapeTitle(productTitle)).map(parseToken).filter(isCode),
  );
  const counts = new Map<string, number>();
  for (const codes of productCodes) {
    for (const key of new Set(codes.map((code) => code.core.toLowerCase()))) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const isShared = (token: Token) =>
    counts.get(token.core.toLowerCase()) === productTitles.length;
  const varyingCodes = productCodes.map((codes) =>
    codes
      .filter((code) => !isShared(code))
      .map((code) => ({
        bracketed: code.bracketed,
        parts: segments(code.core),
      })),
  );

  /** Что остаётся от слова: само слово, общая часть или ничего (null). */
  const parsed: Array<{ raw: string; next: string | null }> = [];
  let hasCommonCode = false;
  for (const raw of tokenizeTitle(title)) {
    const token = parseToken(raw);
    if (!isCode(token)) {
      parsed.push({ raw, next: raw });
      continue;
    }
    if (isShared(token)) {
      hasCommonCode ||= identifiesModel(token.core);
      parsed.push({ raw, next: raw });
      continue;
    }

    const parts = segments(token.core);
    let length = parts.length;
    let comparable = true;
    for (const codes of varyingCodes) {
      const matches = codes
        .filter((code) => code.bracketed === token.bracketed)
        .map((code) => commonLength(parts, code.parts));
      if (matches.length === 0) {
        comparable = false;
        break;
      }
      length = Math.min(length, Math.max(...matches));
    }
    if (!comparable) {
      parsed.push({ raw, next: raw });
      continue;
    }

    const prefix = codePrefix(parts, length);
    if (prefix) hasCommonCode ||= identifiesModel(prefix);
    parsed.push({
      raw,
      next: prefix ? `${token.before}${prefix}${token.after}` : null,
    });
  }

  const result: string[] = [];
  let changed = false;
  for (const { raw, next } of parsed) {
    if (next === raw || (next === null && !hasCommonCode)) {
      result.push(raw);
      continue;
    }
    changed = true;
    if (next !== null) {
      result.push(next);
      continue;
    }
    while (result.length > 0 && isDanglingLabel(result[result.length - 1])) {
      result.pop();
    }
  }

  if (!changed) return title;
  const next = normalizeTitleAfterLlm(result.join(" "));
  // От названия должно остаться хотя бы одно слово, а не только код.
  return /\p{L}{2,}/u.test(next) ? next : title;
}

const LETTER_SIZE_RE = /^(\d{0,2})(x{0,4})([sml])$/;

/** Буквенный размер в одном виде: «XXL» и «2XL», кириллица и латиница. */
function letterSize(value: string): string | null {
  const latin = value
    .toLowerCase()
    .replace(/х/g, "x")
    .replace(/с/g, "s")
    .replace(/м/g, "m");
  const match = LETTER_SIZE_RE.exec(latin);
  if (!match) return null;
  const [, digits, xs, letter] = match;
  if (digits && !xs) return null;
  const count = digits ? Number(digits) : xs.length;
  return `${count || ""}${count ? "x" : ""}${letter}`;
}

/** Товар глазами проверки размера: его коды и известные размеры. */
interface SizedProduct {
  codes: Set<string>;
  sizes: Set<string>;
  hasLetterSize: boolean;
}

function sizedProduct(product: Pick<Product, "goodsTitle" | "size">): SizedProduct {
  const tokens = tokenizeTitle(unescapeTitle(product.goodsTitle)).map(parseToken);
  const sizes = new Set<string>();
  let hasLetterSize = false;
  const add = (value: string, numeric: boolean) => {
    const letter = letterSize(value);
    if (letter) hasLetterSize = true;
    if (letter) sizes.add(letter);
    else if (numeric && /^\d{2,3}$/.test(value)) sizes.add(value);
  };
  for (const part of (product.size ?? "").split(/[^\p{L}\d]+/u)) add(part, true);
  // Числа в названии бывают и номером модели, поэтому только буквы.
  for (const token of tokens) {
    for (const part of token.core.split("/")) add(part, false);
  }
  return {
    codes: new Set(tokens.filter(isCode).map((token) => token.core.toLowerCase())),
    sizes,
    hasLetterSize,
  };
}

/** Действительно ли окончание кода — размер товаров, у которых этот код. */
function isOwnersSize(suffix: string, owners: SizedProduct[]): boolean {
  const letter = letterSize(suffix);
  const size = letter ?? suffix;
  if (owners.every((owner) => owner.sizes.has(size))) return true;
  // «42 … (nenka3797-S)»: размер товара числовой, а в коде буквенный.
  // Если код общий для разных размеров, буква — часть модели.
  if (!letter || owners.some((owner) => owner.hasLetterSize)) return false;
  const keys = new Set(owners.map((owner) => [...owner.sizes].sort().join()));
  return owners.length === 1 || (keys.size === 1 && !keys.has(""));
}

function stripCodeSize(core: string, owners: SizedProduct[]): string {
  let code = core;
  for (;;) {
    const separated = /^(.*[\p{L}\d])[-–—_/.]+([\p{L}\d]+)$/u.exec(code);
    const glued = /^(.*\d)([xх]{0,4}[smlсм])$/iu.exec(code);
    let next: string | null = null;
    if (
      separated &&
      (letterSize(separated[2]) || /^\d{2,3}$/.test(separated[2])) &&
      isOwnersSize(separated[2], owners)
    ) {
      next = separated[1];
    } else if (
      glued &&
      // Без разделителя верим только известному размеру товара.
      owners.every((owner) => owner.sizes.has(letterSize(glued[2]) ?? ""))
    ) {
      next = glued[1];
    }
    if (!next || !/\d/.test(next) || next.replace(/[^\p{L}\d]/gu, "").length < 3) {
      return code;
    }
    code = next;
  }
}

/**
 * Убирает размер из конца кодов: «abc-12-S» → «abc-12». Нужен там, где
 * сравнение товаров не помогает: в группе один товар, все товары одного
 * размера или в названии остался код первого товара.
 */
export function stripCodeSizes(
  title: string,
  products: Array<Pick<Product, "goodsTitle" | "size">>,
): string {
  const sized = products.map(sizedProduct);
  let changed = false;
  const tokens = tokenizeTitle(title).map((raw) => {
    const token = parseToken(raw);
    if (!isCode(token)) return raw;
    const key = token.core.toLowerCase();
    const owners = sized.filter((product) => product.codes.has(key));
    if (owners.length === 0) return raw;
    const code = stripCodeSize(token.core, owners);
    if (code === token.core) return raw;
    changed = true;
    return `${token.before}${code}${token.after}`;
  });
  return changed ? normalizeTitleAfterLlm(tokens.join(" ")) : title;
}

/**
 * Применяет `keepCommonCodes` и `stripCodeSizes` к группам (всем или только `ids`), кроме
 * названных вручную. `groups` изменяется. Возвращает число изменённых.
 *
 * Вызывается после всех слияний: код мог быть единственным отличием разных
 * моделей. По той же причине название не меняется, если совпало бы с
 * названием другой группы, — в экспорте они стали бы одной карточкой.
 */
export function applyCommonCodes(
  groups: Map<number, Group>,
  products: Map<number, Product>,
  ids: Iterable<number> = groups.keys(),
): number {
  const proposals: Array<{ group: Group; title: string; titleKey: string }> = [];
  for (const id of ids) {
    const group = groups.get(id);
    if (!group || group.titleSource === "manual") continue;
    const members = group.productIds.flatMap(
      (productId) => products.get(productId) ?? [],
    );
    const title = stripCodeSizes(
      keepCommonCodes(
        group.title,
        members.map((product) => product.goodsTitle),
      ),
      members,
    );
    if (title === group.title) continue;
    proposals.push({ group, title, titleKey: normalizeTitle(title) });
  }
  if (proposals.length === 0) return 0;

  // Занятые названия: текущие у всех групп и предложенные.
  const taken = new Map<string, number>();
  const take = (key: string) => taken.set(key, (taken.get(key) ?? 0) + 1);
  for (const group of groups.values()) take(group.titleKey);
  for (const proposal of proposals) take(proposal.titleKey);

  let changed = 0;
  for (const { group, title, titleKey } of proposals) {
    if (titleKey !== group.titleKey && (taken.get(titleKey) ?? 0) > 1) continue;
    groups.set(group.id, { ...group, title, titleKey, titleSource: "llm" });
    changed++;
  }
  return changed;
}
