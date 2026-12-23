import test from "node:test";
import assert from "node:assert/strict";
import { hkItemsToCatalog, mcpRecordsToCatalog, mergeCatalogs, parseCsv, unsoldRowsToCatalog } from "../backend/shop-catalog.mjs";
import { catalogFacts, searchCatalog } from "../backend/catalog-search.mjs";

test("unsold sheet keeps barcode, item and selling price only", () => {
  const rows = parseCsv(
    '品牌,ITEM,bar code,來貨渠道,渠道,來貨價,銷售價\nHermes,[Charles] LV 米白色暗花卡包,2250430000139,1314,," $6,000",$0\n,Chanel 金色淡金正方cc頸鏈,2250430000132,1314,,"$3,000","$7,880"\n61234567,Hermes Mini Halzan 黑銀 K,2250430000752,1314,,"$20,000",\n',
  );
  const items = unsoldRowsToCatalog(rows);
  assert.equal(items.length, 3);
  assert.deepEqual(items[0], {
    sku: "2250430000139",
    brand: "Hermes",
    name: "LV 米白色暗花卡包",
    details: "",
    condition: "",
    accessories: "",
    price: "詢價",
    status: "未售",
  });
  assert.equal(items[1].price, "HK$7,880");
  assert.equal(items[2].brand, "");
  assert.equal(JSON.stringify(items).includes("來貨"), false);
  assert.equal(JSON.stringify(items).includes("6000") || JSON.stringify(items).includes("6,000"), false);
  assert.equal(JSON.stringify(items).includes("Charles"), false);
});

test("Hong Kong website catalog stays public and searchable by barcode", () => {
  const hk = hkItemsToCatalog({
    items: [{ sku: "H-001", brand: "Hermès", name: "Mini Evelyne", details: "奶茶色", condition: "98%", accessories: "全套", price: "HK$19,500", status: "在售", image: "/secret.jpg" }],
  });
  const unsold = unsoldRowsToCatalog([
    ["品牌", "ITEM", "bar code", "來貨渠道", "渠道", "來貨價", "銷售價"],
    ["Hermes", "Hermes Mini Halzan 黑銀 K", "2250430000752", "1314", "", "$20,000", ""],
  ]);
  const catalog = mergeCatalogs(hk, unsold);
  assert.equal(catalog.length, 2);
  assert.equal(searchCatalog(catalog, "2250430000752 有冇貨")[0].sku, "2250430000752");
  assert.equal(searchCatalog(catalog, "H-001 幾錢")[0].price, "HK$19,500");
});

test("MCP inventory stays searchable by barcode and hides internal IDs", () => {
  const items = mcpRecordsToCatalog([
    { sku: "MCP-1024", brand: "Hermès", name: "Mini Halzan", details: "2250430000752 · 黑銀", condition: "", accessories: "", price: "詢價", status: "待核實", cost: 20000 },
    { sku: "H-001", brand: "Hermès", name: "Mini Evelyne", price: "HK$19,500", status: "在售" },
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].sku, "2250430000752");
  assert.equal(JSON.stringify(items).includes("MCP-"), false);
  assert.equal(JSON.stringify(catalogFacts([{ sku: "MCP-1024", brand: "Hermès", name: "Mini Halzan", price: "詢價", status: "待核實" }])).includes("MCP-"), false);
  assert.equal(catalogFacts([{ sku: "2250430000752", brand: "Hermès", name: "Mini Halzan", price: "詢價", status: "未售" }])[0].sku, "");
});
