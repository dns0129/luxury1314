import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const SHEET_ID = process.env.SHOP_SHEET_ID || "1tdBxEaPFpq0HcH_ojIbVjGKJXqHL8j3HfG3Jao1Aon0";
const HK_CATALOG_URL = process.env.HK_CATALOG_URL || "https://43.103.52.76/api/catalog";
const SHEET_URL =
  "https://docs.google.com/spreadsheets/d/" +
  SHEET_ID +
  "/gviz/tq?" +
  new URLSearchParams({ tqx: "out:csv", sheet: "庫存表(未售)", range: "F3:L" });
const TTL_MS = 5 * 60 * 1000;

let cache = { at: 0, items: [], status: emptyStatus() };
let pending = null;

function emptyStatus() {
  return {
    hkCount: 0,
    unsoldCount: 0,
    mcpCount: 0,
    pricedCount: 0,
    hkOk: false,
    sheetOk: false,
    mcpOk: false,
    updatedAt: null,
    error: null,
  };
}

export function shopCatalogEnabled() {
  return process.env.SHOP_CATALOG !== "0";
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const source = String(text || "").replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function publicBrand(value) {
  const brand = String(value || "").trim();
  if (!brand || /^\d{6,}$/.test(brand)) return "";
  return brand;
}

function publicName(value) {
  return String(value || "")
    .replace(/^\[[^\]]+\]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function publicPrice(value) {
  const price = String(value || "").trim();
  if (!price || /^\$?0(?:\.0+)?$/.test(price.replace(/,/g, ""))) return "詢價";
  return price.startsWith("HK$") || price.startsWith("$") ? price.replace(/^\$/, "HK$") : price;
}

export function unsoldRowsToCatalog(rows) {
  const header = (rows[0] || []).map(cell => String(cell || "").trim());
  const brandI = header.indexOf("品牌");
  const itemI = header.indexOf("ITEM");
  const barcodeI = header.indexOf("bar code");
  const priceI = header.indexOf("銷售價");
  if (itemI < 0 || barcodeI < 0 || priceI < 0) throw new Error("未售表欄位不完整");
  const items = [];
  for (const row of rows.slice(1)) {
    const name = publicName(row[itemI]);
    const sku = String(row[barcodeI] || "").trim();
    if (!name && !sku) continue;
    items.push({
      sku: sku || name,
      brand: publicBrand(brandI >= 0 ? row[brandI] : ""),
      name: name || sku,
      details: "",
      condition: "",
      accessories: "",
      price: publicPrice(row[priceI]),
      status: "未售",
    });
  }
  return items;
}

export function hkItemsToCatalog(payload) {
  const items = Array.isArray(payload?.items) ? payload.items : [];
  return items
    .filter(item => item && (item.sku || item.name))
    .map(item => ({
      sku: String(item.sku || "").trim(),
      brand: String(item.brand || "").trim(),
      name: String(item.name || "").trim(),
      details: String(item.details || "").trim(),
      condition: String(item.condition || "").trim(),
      accessories: String(item.accessories || "").trim(),
      price: String(item.price || "詢價").trim() || "詢價",
      status: String(item.status || "").trim(),
    }));
}

export function mergeCatalogs(...groups) {
  const seen = new Set();
  const items = [];
  for (const group of groups) {
    for (const item of group) {
      const key = item.sku || item.name;
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      items.push(item);
    }
  }
  return items;
}

export function mcpRecordsToCatalog(records) {
  return (Array.isArray(records) ? records : [])
    .filter(item => /^MCP-\d{1,9}$/i.test(String(item?.sku || "")))
    .map(item => {
      const barcode = String(item.barcode || item.barCode || item.details || "").match(/\d{8,}/)?.[0] || "";
      return {
        sku: barcode,
        brand: publicBrand(item.brand),
        name: publicName(item.name),
        details: String(item.details || "").trim(),
        condition: String(item.condition || "").trim(),
        accessories: String(item.accessories || "").trim(),
        price: publicPrice(item.price),
        status: String(item.status || "待核實").trim() || "待核實",
      };
    })
    .filter(item => item.name || item.sku);
}

function loadLocalMcpCatalog() {
  const dataDir = process.env.SHOP_DATA_DIR || process.env.DATA_DIR;
  if (!dataDir) return [];
  const filename = path.join(dataDir, "products.sqlite");
  if (!existsSync(filename)) return [];
  const db = new DatabaseSync(filename, { readOnly: true });
  try {
    const records = db.prepare("SELECT record FROM inventory").all().map(row => JSON.parse(row.record));
    return mcpRecordsToCatalog(records);
  } finally {
    db.close();
  }
}

async function readText(url, fetchImpl) {
  try {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error("讀取失敗 " + response.status);
    return response.text();
  } catch (error) {
    const { stdout } = await execFileAsync("curl", ["-fsSL", "--max-time", "20", url], {
      maxBuffer: 5_000_000,
    });
    return stdout;
  }
}

async function refresh(fetchImpl = fetch) {
  const status = emptyStatus();
  let hkItems = [];
  let unsoldItems = [];
  let mcpItems = [];
  try {
    mcpItems = loadLocalMcpCatalog();
    status.mcpOk = mcpItems.length > 0;
    status.mcpCount = mcpItems.length;
  } catch (error) {
    status.error = "店內庫存暫時讀不到";
  }
  try {
    hkItems = hkItemsToCatalog(JSON.parse(await readText(HK_CATALOG_URL, fetchImpl)));
    status.hkOk = true;
    status.hkCount = hkItems.length;
  } catch (error) {
    status.error = "香港官網貨品暫時讀不到";
  }
  try {
    unsoldItems = unsoldRowsToCatalog(parseCsv(await readText(SHEET_URL, fetchImpl)));
    status.sheetOk = true;
    status.unsoldCount = unsoldItems.length;
    status.pricedCount = unsoldItems.filter(item => item.price !== "詢價").length;
  } catch (error) {
    status.error = status.error ? status.error + "；未售庫存暫時讀不到" : "未售庫存暫時讀不到";
  }
  const items = mergeCatalogs(hkItems, mcpItems, unsoldItems);
  status.updatedAt = new Date().toISOString();
  cache = { at: Date.now(), items, status };
  return cache;
}

export async function loadShopCatalog(fetchImpl = fetch) {
  if (!shopCatalogEnabled()) return { items: [], status: emptyStatus() };
  if (cache.items.length && Date.now() - cache.at < TTL_MS) return cache;
  if (!pending) pending = refresh(fetchImpl).finally(() => { pending = null; });
  return pending;
}

export function shopCatalogSnapshot() {
  return cache;
}
