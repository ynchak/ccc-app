import assert from "node:assert/strict";
import { test } from "node:test";

import {
  gomerGroupLinks,
  gomerProductUrl,
  rozetkaProductUrl,
} from "@/lib/product-links";

test("ссылка Gomer использует source id и goods_id", () => {
  assert.equal(
    gomerProductUrl({
      goodsId: "631335095",
      gomerSyncSourceId: "source-1",
    }),
    "https://gomer.rozetka.company/gomer/items/source/source-1?ItemSearch%5Bid%5D=631335095",
  );
});

test("ссылки не строятся без обязательных id", () => {
  assert.equal(
    gomerProductUrl({ goodsId: "631335095", gomerSyncSourceId: "" }),
    null,
  );
  assert.equal(rozetkaProductUrl(""), null);
  assert.equal(
    rozetkaProductUrl("631335095"),
    "https://rozetka.com.ua/ua/631335095/p631335095/",
  );
});

test("Gomer для групи: усі товари через кому, окреме посилання на кожне джерело", () => {
  const links = gomerGroupLinks([
    { goodsId: "111", gomerSyncSourceId: "s1" },
    { goodsId: "222", gomerSyncSourceId: "s2" },
    { goodsId: "333", gomerSyncSourceId: "s1" },
    { goodsId: "111", gomerSyncSourceId: "s1" },
    { goodsId: "444", gomerSyncSourceId: "" },
  ]);
  assert.deepEqual(links, [
    {
      sourceId: "s1",
      url: "https://gomer.rozetka.company/gomer/items/source/s1?ItemSearch%5Bid%5D=111,333",
      count: 2,
    },
    {
      sourceId: "s2",
      url: "https://gomer.rozetka.company/gomer/items/source/s2?ItemSearch%5Bid%5D=222",
      count: 1,
    },
  ]);
  assert.deepEqual(gomerGroupLinks([{ goodsId: "1", gomerSyncSourceId: "" }]), []);
});
