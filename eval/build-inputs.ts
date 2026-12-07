/**
 * Собирает входы очистки названий из CSV так же, как приложение:
 * группировка → название группы + подсказки из первого товара.
 * Запуск: npx tsx eval/build-inputs.ts data.csv input.csv ... > eval/data/inputs.json
 */
import { readFileSync } from "node:fs";

import { groupCsvText } from "@/lib/csv/group";
import {
  normalizeTitleBeforeLlm,
  type CleanTitleInput,
} from "@/lib/llm/title-cleanup";

const inputs: (CleanTitleInput & { file: string })[] = [];
const seen = new Set<string>();
for (const file of process.argv.slice(2)) {
  const { products, groups } = groupCsvText(readFileSync(file, "utf8"));
  groups.forEach((group, index) => {
    const first = products[group.memberIndexes[0]];
    const title = normalizeTitleBeforeLlm(group.title);
    if (!title || seen.has(title.toLowerCase())) return;
    seen.add(title.toLowerCase());
    inputs.push({
      file,
      id: `${file.replace(/\W.*/, "")}-${index}`,
      title,
      brand: first?.producersTitle || undefined,
      article: first?.goodsArticle || undefined,
      size: first?.size || undefined,
      color: first?.color || undefined,
      height: first?.height || undefined,
      category: group.categoryTitle || undefined,
    });
  });
}
console.log(JSON.stringify(inputs, null, 1));
