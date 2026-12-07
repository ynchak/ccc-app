import assert from "node:assert/strict";
import { test } from "node:test";

import {
  applyReplaceRule,
  applyReplaceRules,
  editRules,
  matchCase,
} from "@/lib/category/text-replace";

const rule = (find: string, replace: string, wholeWord = true) => ({
  find,
  replace,
  wholeWord,
});

test("замена подстраивает регистр под найденное", () => {
  const r = rule("джинси", "штани");
  assert.equal(applyReplaceRule("Джинси жіночі", r), "Штани жіночі");
  assert.equal(applyReplaceRule("Жіночі джинси", r), "Жіночі штани");
  assert.equal(applyReplaceRule("ДЖИНСИ MOM", r), "ШТАНИ MOM");
  assert.equal(matchCase("Джинсы", "брюки"), "Брюки");
  assert.equal(matchCase("джинсы", "Брюки"), "брюки");
});

test("ціле слово не зачіпає інші слова, без нього — зачіпає", () => {
  assert.equal(
    applyReplaceRule("Джинси джинсові", rule("джинси", "штани")),
    "Штани джинсові",
  );
  assert.equal(
    applyReplaceRule("джинсовий", rule("джинс", "штан", false)),
    "штановий",
  );
});

test("спецсимволи шукаються буквально, порожня заміна прибирає слово", () => {
  assert.equal(applyReplaceRule("Сукня (міді)", rule("(міді)", "")), "Сукня");
  assert.equal(applyReplaceRule("Сукня(міді)x", rule("(міді)", "")), "Сукня(міді)x");
  assert.equal(applyReplaceRule("Сукня міді синя", rule("міді", "")), "Сукня синя");
  assert.equal(applyReplaceRule("a.b", rule(".", "-", false)), "a-b");
  assert.equal(applyReplaceRule("Брюки", rule("  ", "x")), "Брюки");
});

const JACKET_M = "Куртка Жіноча Бордова - CL1082374 - M - Бордовий";
const JACKET_L = "Куртка Жіноча Бордова - CL1082374 - L - Бордовий";
const BROWN = (size: string) => `Куртка Жіноча - CL1082374 - ${size} - Коричнева`;

test("* — будь-який текст, у заміні підставляється по порядку", () => {
  const wild = rule("Бордова - * - * - Бордовий", "- * - * - Коричнева");
  assert.equal(applyReplaceRule(JACKET_M, wild), BROWN("M"));
  assert.equal(applyReplaceRule(JACKET_L, wild), BROWN("L"));
  // Зірочка в кінці забирає все до кінця назви.
  assert.equal(
    applyReplaceRule("Куртка - CL1 - XL", rule("Куртка - *", "Пальто - *")),
    "Пальто - CL1 - XL",
  );
  // Лише зірочки — шукати нічого.
  assert.equal(applyReplaceRule("abc", rule("*", "x")), "abc");
});

test("ручна правка одного товару повторюється на інших розмірах", () => {
  const rules = editRules(JACKET_M, BROWN("M"));
  assert.equal(applyReplaceRules(JACKET_L, rules), BROWN("L"));
  // Вставка слова прив'язується до сусіда.
  assert.equal(
    applyReplaceRules(
      "Куртка Жіноча S",
      editRules("Куртка Жіноча M", "Куртка Жіноча зимова M"),
    ),
    "Куртка Жіноча зимова S",
  );
  assert.deepEqual(editRules("Без змін", "Без змін"), []);
});
