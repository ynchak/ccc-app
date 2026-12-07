/**
 * Замена текста в названиях товаров для ручной правки групп.
 *
 * Поиск без учёта регистра, а замена подстраивается под регистр найденного:
 * правило «джинси → штани» превращает «Джинси» в «Штани», «ДЖИНСИ» —
 * в «ШТАНИ», «джинси» — в «штани». Так одно правило годится и для начала
 * названия, и для середины.
 *
 * `*` в поиске — любой текст (мягкая регулярка). В замене `*` подставляет
 * найденные куски по порядку: «Бордова - * - Бордовий → - * - Коричнева».
 * С `*` регистр не подстраивается — шаблон пишется как есть.
 */

/** Одно правило «знайти → замінити». */
export interface ReplaceRule {
  find: string;
  replace: string;
  /** Только целые слова: «джинси» не заденет «джинсовий». */
  wholeWord: boolean;
}

const LETTER_OR_DIGIT = "[\\p{L}\\p{N}]";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const WILDCARD = "*";

function hasWildcard(rule: ReplaceRule): boolean {
  return rule.find.includes(WILDCARD);
}

/** Регулярное выражение правила или null, если искать нечего. */
function ruleRegExp(rule: ReplaceRule): RegExp | null {
  const find = rule.find.trim();
  if (!find || find.split(WILDCARD).every((part) => !part.trim())) {
    return null;
  }
  const parts = find.split(WILDCARD).map(escapeRegExp);
  // Звёздочка в конце берёт всё до конца названия, остальные — как можно
  // меньше, чтобы «* - *» делилось по первому разделителю.
  const body = parts
    .map((part, index) => {
      if (index === 0) return part;
      const isLast = index === parts.length - 1 && part === "";
      return (isLast ? "(.*)" : "(.*?)") + part;
    })
    .join("");
  const source = rule.wholeWord
    ? `(?<!${LETTER_OR_DIGIT})${body}(?!${LETTER_OR_DIGIT})`
    : body;
  return new RegExp(source, "giu");
}

/** Подставляет найденные `*`-куски в шаблон замены по порядку. */
function fillWildcards(template: string, captures: string[]): string {
  let index = 0;
  return template.replace(/\*/g, () => captures[index++] ?? "");
}

function isUpper(value: string): boolean {
  return value !== value.toLocaleLowerCase("uk");
}

/** Подгоняет регистр замены под найденный фрагмент. */
export function matchCase(match: string, replacement: string): string {
  if (!replacement) return replacement;
  const letters = [...match].filter((char) => /\p{L}/u.test(char));
  if (letters.length > 1 && letters.every(isUpper)) {
    return replacement.toLocaleUpperCase("uk");
  }
  const first = letters[0];
  if (first === undefined) return replacement;
  const head = replacement.charAt(0);
  const rest = replacement.slice(1);
  return (
    (isUpper(first)
      ? head.toLocaleUpperCase("uk")
      : head.toLocaleLowerCase("uk")) + rest
  );
}

/** Применяет правило к строке. Без совпадений возвращает ту же строку. */
export function applyReplaceRule(value: string, rule: ReplaceRule): string {
  const regex = ruleRegExp(rule);
  if (!regex || !value) return value;
  const replacement = rule.replace.trim();
  const wildcard = hasWildcard(rule);
  const result = value.replace(regex, (match, ...groups: unknown[]) => {
    if (!wildcard) return matchCase(match, replacement);
    const captures = groups.filter(
      (group): group is string => typeof group === "string",
    );
    return fillWildcards(replacement, captures);
  });
  // Удаление слова не должно оставлять двойных пробелов.
  return replacement ? result : result.replace(/\s{2,}/g, " ").trim();
}

/** Слова и промежутки между ними: склейка токенов даёт исходную строку. */
function tokenize(value: string): string[] {
  return value.match(/\s+|[^\s]+/g) ?? [];
}

/**
 * Таблица наибольшей общей подпоследовательности: `table[i][j]` — длина
 * общей части у `a.slice(i)` и `b.slice(j)`.
 */
function lcsTable(a: string[], b: string[]): number[][] {
  const table = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] =
        a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  return table;
}

/**
 * Правила, которые превращают `before` в `after`: разница по словам.
 * Нужны, чтобы повторить ручную правку одного товара на остальных —
 * размер и другие отличающиеся части названий при этом не трогаются.
 *
 * Если слово только добавлено, правило привязывается к соседнему слову:
 * «Жіноча → Жіноча нова».
 */
export function editRules(before: string, after: string): ReplaceRule[] {
  const a = tokenize(before);
  const b = tokenize(after);
  const lcs = lcsTable(a, b);

  const rules: ReplaceRule[] = [];
  let i = 0;
  let j = 0;
  let lastWord = "";
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      if (a[i].trim()) lastWord = a[i];
      i++;
      j++;
      continue;
    }
    // Участок различий до следующего общего токена.
    let removed = "";
    let added = "";
    while (
      (i < a.length || j < b.length) &&
      !(i < a.length && j < b.length && a[i] === b[j])
    ) {
      if (j >= b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1])) {
        removed += a[i++];
      } else {
        added += b[j++];
      }
    }
    if (removed.trim()) {
      rules.push({ find: removed.trim(), replace: added.trim(), wholeWord: true });
    } else if (added.trim()) {
      const next = a.slice(i).find((token) => token.trim()) ?? "";
      if (lastWord) {
        rules.push({
          find: lastWord,
          replace: `${lastWord} ${added.trim()}`,
          wholeWord: true,
        });
      } else if (next) {
        rules.push({
          find: next,
          replace: `${added.trim()} ${next}`,
          wholeWord: true,
        });
      }
    }
  }
  return rules;
}

/** Применяет правила по очереди. */
export function applyReplaceRules(value: string, rules: ReplaceRule[]): string {
  return rules.reduce((current, rule) => applyReplaceRule(current, rule), value);
}
