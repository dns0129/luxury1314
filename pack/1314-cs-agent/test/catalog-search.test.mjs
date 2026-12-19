import test from "node:test";
import assert from "node:assert/strict";
import { catalogFacts, conversationQuery, searchCatalog } from "../backend/catalog-search.mjs";

const catalog = [
  { sku: "H-001", brand: "Hermès", name: "Mini Evelyne", details: "奶茶色 · 銀扣 · U Stamp", condition: "98%", accessories: "編織帶、全套配件及單據", price: "HK$19,500", status: "在售" },
  { sku: "H-002", brand: "Hermès", name: "Birkin 25", details: "杏仁綠 · Togo · 銀扣 · B Stamp", condition: "90%", accessories: "全套配件及單據", price: "詢價", status: "預留" },
  { sku: "H-004", brand: "Hermès", name: "Kelly 28", details: "76 Blue Indigo · Epsom · 金扣", condition: "98%", accessories: "全套配件及單據", price: "詢價", status: "在售" },
  { sku: "DEMO-0001", brand: "Hermès", name: "Birkin 25", details: "Togo 小牛皮", condition: "98%", accessories: "防塵袋、肩帶及單據", price: "HK$98,000", status: "在售" },
];

test("SKU lookup returns the exact bag and public facts only", () => {
  const hits = searchCatalog(catalog, "想問 H-001 幾錢");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].sku, "H-001");
  assert.deepEqual(catalogFacts(hits)[0], {
    sku: "H-001", brand: "Hermès", name: "Mini Evelyne", details: "奶茶色 · 銀扣 · U Stamp",
    condition: "98%", accessories: "編織帶、全套配件及單據", price: "HK$19,500", status: "在售",
  });
});

test("model names return every matching piece instead of inventing one", () => {
  const hits = searchCatalog(catalog, "Birkin 25 有冇貨");
  assert.deepEqual(hits.map(item => item.sku), ["DEMO-0001", "H-002"]);
});

test("conversation query uses recent customer wording", () => {
  assert.equal(conversationQuery([
    { role: "user", content: "你好" },
    { role: "assistant", content: "你好" },
    { role: "user", content: "Kelly 28 金扣" },
  ]), "你好\nKelly 28 金扣");
  assert.equal(searchCatalog(catalog, "Kelly 28 金扣")[0].sku, "H-004");
});
