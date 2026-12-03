import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateIntakeFinanceEntry } from "../backend/intake-finance.mjs";
import { openInventory } from "../backend/inventory.mjs";
import { createCaseService } from "../backend/service-cases.mjs";

// This seed is deliberately bound to the local preview's synthetic store.
const root = fileURLToPath(new URL("../", import.meta.url));
const dataDir = path.join(root, "output", "demo_account");
const reportDir = path.join(root, "output", "demo_account-report");
const families = [
  ["Hermès", "Birkin 25", "Togo 小牛皮", 98000],
  ["Chanel", "22P Clutch with Chain", "珍珠鏈條", 14800],
  ["Hermès", "Mini Evelyne", "編織肩帶", 21800],
  ["Hermès", "Kelly 28", "Epsom 小牛皮", 88800],
];
const productCount = 30, caseCount = 192;
const aiReceiptCount = 4;
const staff = ["demo_morning", "demo_evening"];
const owner = "demo_account";
const types = [
  ["purchase_cost", "Our store purchased this item for", 60800],
  ["expense", "Shipping fee paid", 185],
  ["deposit", "Deposit received", 2200],
  ["refund", "Refund issued", 1800],
];
const range = n => Array.from({length:n}, (_, i) => i + 1);
const skuFor = n => "DEMO-" + String(n).padStart(4, "0");
const familyFor = n => families[(n - 1) % families.length];

function productFor(n) {
  const [brand, name, style, basePrice] = familyFor(n);
  const batch = Math.floor((n - 1) / families.length);
  const status = n <= 4 ? "在售" : ["在售","在售","預留","在售","已售","待核實","待整理"][n % 7];
  return {
    sku:skuFor(n), brand, name, status, image:"", published:status !== "待整理" && n % 13 !== 0,
    details:style + " · 模擬貨品（AI 示意圖）",
    price:"HK$" + (basePrice + batch * 280).toLocaleString("en-US"),
    condition:["95%","98%","90%","99%"][(batch + n) % 4],
    accessories:["防塵袋及原盒","防塵袋、肩帶及單據","原裝配件齊全"][(batch + n) % 3],
  };
}

function receiptFor(n) {
  const [type, label, amount] = n <= aiReceiptCount
    ? ["invoice_total", "Invoice total", [73800,12750,18200,62500][n-1]]
    : types[(n - 5) % types.length];
  const value = String(amount + (n <= aiReceiptCount ? 0 : Math.floor((n - 5) / 4) * 10)) + ".00";
  const sku = skuFor(n);
  return {sku, type, currency:"HKD", amount:value, evidence:label + ": HKD " + value};
}

// Raster receipts contain only generated text, no third-party invoices or identities.
function renderReceipts(rows) {
  const python = `
import base64, io, json, sys
from PIL import Image, ImageDraw, ImageFont
def font(size):
    for name in ["/System/Library/Fonts/Supplemental/Arial.ttf", "DejaVuSans.ttf"]:
        try: return ImageFont.truetype(name, size)
        except OSError: pass
    raise RuntimeError("A readable receipt font is required (Arial or DejaVu Sans)")
out = {}
for row in json.load(sys.stdin):
    img = Image.new("RGB", (1200, 500), "white")
    draw = ImageDraw.Draw(img)
    draw.text((60,40), "1314 Luxury  /  DEMO DOCUMENT", font=font(30), fill="#486458")
    draw.line((60,105,1140,105), fill="#afbbb5", width=2)
    draw.text((60,146), "Internal simulation   |   " + row["sku"], font=font(27), fill="#303734")
    draw.text((60,241), row["evidence"], font=font(44), fill="#17231b")
    draw.text((60,400), "Fictional receipt for local workflow testing.", font=font(23), fill="#57605a")
    f = io.BytesIO()
    img.save(f, "PNG")
    out[row["sku"]] = "data:image/png;base64," + base64.b64encode(f.getvalue()).decode()
print(json.dumps(out))
`;
  if (!rows.length) return {};
  return JSON.parse(execFileSync("python3", ["-c",python], {
    input:JSON.stringify(rows), maxBuffer:8 * 1024 * 1024, encoding:"utf8",
  }));
}

function requestUuid(n) {
  return "edaa0123-0000-4000-b000-" + String(n).padStart(12, "0");
}

async function stock(inventory) {
  const receipts = range(productCount).map(receiptFor);
  const pictures = new Map(await Promise.all(receipts.map(async ({sku}) =>
    [sku, await readFile(path.join(root, "public", "img", "demo-bags", sku + ".jpg"))])));
  const missing = receipts.filter(row => !inventory.get(row.sku));
  const receiptImages = renderReceipts(missing);
  for (const n of range(productCount)) {
    const item = productFor(n);
    if (inventory.get(item.sku)) continue;
    const attachments = [
      {kind:"product", name:item.sku + ".jpg", data:"data:image/jpeg;base64," + pictures.get(item.sku).toString("base64")},
      {kind:"invoice", name:item.sku + "-demo-receipt.png", data:receiptImages[item.sku]},
    ];
    inventory.createIntake({...item, attachments, requestId:requestUuid(n), extractFinance:false});
  }
  const privateSample = [];
  const totals = {};
  for (const [i, row] of receipts.entries()) {
    const intake = inventory.getIntake(row.sku);
    const doc = intake.attachments.find(a => a.kind === "invoice");
    assert.ok(doc, row.sku);
    assert.equal(inventory.getMedia(row.sku, doc.id, true), null);
    const entry = intake.finance.find(f => f.attachmentId === doc.id);
    if (i < aiReceiptCount) {
      privateSample.push({...row, attachmentId:doc.id});
      continue;
    }
    const {sku, ...fields} = row;
    const expected = validateIntakeFinanceEntry(fields);
    const confirmation = inventory.confirmFinance(sku, doc.id, {
      entries:[expected], revision:entry.revision, actor:owner,
    });
    assert.deepEqual(confirmation.entries, [expected]);
    assert.equal(confirmation.confirmedBy, owner);
    totals[row.type] ??= {count:0, amountHKD:0};
    totals[row.type].count++;
    totals[row.type].amountHKD += Number(row.amount);
  }
  return {pictures, privateSample, totals};
}

async function anchorDate() {
  const file = path.join(dataDir, "commerce-seed-date.txt");
  try { await writeFile(file, new Date().toISOString(), {flag:"wx", mode:0o600}); }
  catch (e) { if (e.code !== "EEXIST") throw e; }
  return new Date(await readFile(file, "utf8"));
}

const visitNotes = ["想比較上身效果","希望檢查五金細節","想了解內袋狀態","到店核對配件"];
const photoNotes = ["請補一張正面近照","想看包身輪廓","請提供全貌參考圖","希望先看實物示意圖"];
function fixtureCase(n, available, anchor) {
  const appointment = n % 2 === 0;
  const kind = appointment ? "appointment" : "photo";
  const idx = Math.floor((n - 1) / 2);
  const item = available[(idx * 13 + (appointment ? 0 : 5)) % available.length];
  const customer = n % 4 !== 0;
  const visitor = createHash("sha256").update("demo-shopper-" + (n % 41)).digest("hex");
  const requested = new Date(anchor);
  requested.setUTCDate(anchor.getUTCDate() + 1 + idx % 12);
  requested.setUTCHours(3 + idx % 8, idx % 2 * 30, 0, 0);
  const body = {
    sku:item.sku, kind, note:(appointment ? visitNotes : photoNotes)[idx % 4] + " · 模擬個案 " + n,
    requestId:"demo-commerce-v1-" + n,
    ...(appointment && {requestedAt:requested.toISOString()}),
  };
  const first = staff[idx % 2];
  const second = staff[1 - idx % 2];
  const stage = idx % 8;
  const actions = [];
  if (stage > 0) actions.push({action:"assign", assignee:first, dueAt:requested.toISOString()});
  if (stage >= 3) actions.push({action:"handoff", assignee:second, note:"已核對貨號，交下一班跟進。"});
  if (stage === 5) actions.push({action:"cancel", note:"模擬顧客取消申請。"});
  else if (stage >= 4 && appointment) {
    actions.push({action:"confirm", scheduledAt:requested.toISOString(), note:"已核對門店時段。"});
  }
  if (stage >= 6) actions.push({action:"complete", note:appointment ? "模擬到店跟進已完成。" : "已附上款式參考相片。"});
  return {body, visitor, customer, actions};
}

function frequencies(values) {
  const counts = {};
  for (const key of values) counts[key] = (counts[key] || 0) + 1;
  return counts;
}

async function seedCases(inventory, pictures) {
  const products = range(productCount).map(n => inventory.get(skuFor(n)));
  // These request IDs were issued against a fixed sequence of 120 sample products.
  // Preserve each original assignment if possible, otherwise use a bookable bag of the same family.
  const original = range(120).map(productFor).filter(p => p.published && ["在售","預留"].includes(p.status));
  const retained = original.filter(p => p.sku <= skuFor(productCount));
  const available = original.map(p => {
    const n = Number(p.sku.slice(5));
    if (n <= productCount) return p;
    const candidates = retained.filter(item => item.name === p.name);
    return candidates[Math.floor((n - productCount - 1) / families.length) % candidates.length];
  });
  const bySku = new Map(products.map(p => [p.sku,p]));
  const cases = createCaseService({dataDir, demo:true, loadProducts:() => inventory.list()});
  const anchor = await anchorDate();
  const rows = [];
  const visitorIds = new Set();
  let publicCount = 0, completedPhotosRead = 0;
  for (const n of range(caseCount)) {
    const {body, visitor, customer, actions} = fixtureCase(n, available, anchor);
    const {item:created} = customer ? await cases.publicCreate(visitor, body) : await cases.adminCreate(body, owner);
    let {item} = await cases.adminGet(created.id);
    for (const [i, patch] of actions.entries()) {
      const saved = item.history[i + 1];
      if (saved) {
        assert.equal(saved.action, patch.action, "Existing workflow changed for " + body.requestId);
        continue;
      }
      const actor = item.assignee || owner;
      const revision = item.revision;
      let image;
      if (patch.action === "complete" && item.kind === "photo") {
        image = "data:image/jpeg;base64," + pictures.get(item.sku).toString("base64");
      }
      ({item} = await cases.adminUpdate(item.id, {...patch, revision, image}, actor));
    }
    assert.ok(bySku.has(item.sku));
    if (customer) {
      visitorIds.add(visitor);
      publicCount++;
      const safe = (await cases.publicList(visitor)).items.find(c => c.id === item.id);
      assert.equal(safe.status, item.status);
      assert.ok(!("history" in safe) && !("assignee" in safe));
      if (item.hasPhoto) {
        const bytes = await cases.photo(item.id, visitor, false);
        assert.ok(bytes.length > 1000);
        await assert.rejects(() => cases.photo(item.id, "different-demo-visitor", false), e => e.statusCode === 404);
        completedPhotosRead++;
      }
    }
    rows.push(item);
  }
  assert.equal(new Set(rows.map(c => c.id)).size, caseCount);
  const ids = new Set(rows.map(c => c.id));
  assert.equal((await cases.adminList()).items.filter(c => ids.has(c.id)).length, caseCount);
  return {
    count:rows.length, public:publicCount, admin:rows.length-publicCount, visitors:visitorIds.size,
    byKind:frequencies(rows.map(c => c.kind)), byStatus:frequencies(rows.map(c => c.status)),
    actions:frequencies(rows.flatMap(c => c.history.map(h => h.action))), completedPhotosRead,
  };
}

async function main() {
  await mkdir(reportDir, {recursive:true, mode:0o700});
  const inventory = await openInventory(dataDir, true);
  try {
    const {pictures, privateSample, totals} = await stock(inventory);
    await writeFile(path.join(reportDir, "commerce-ai-receipts.json"), JSON.stringify(privateSample,null,2) + "\n", {mode:0o600});
    const cases = await seedCases(inventory, pictures);
    const products = range(productCount).map(n => inventory.get(skuFor(n)));
    const seededSkus = new Set(products.map(p => p.sku));
    const catalog = inventory.catalog().filter(p => seededSkus.has(p.sku));
    assert.equal(catalog.length, products.filter(p => p.published).length);
    const summary = {
      recordedAt:new Date().toISOString(), products:products.length, publicDemoProducts:catalog.length,
      productStatus:frequencies(products.map(p => p.status)), intakes:productCount,
      intakeProductPhotos:productCount, privateReceipts:productCount,
      manuallyConfirmedReceipts:productCount - aiReceiptCount,
      manuallyConfirmedByType:totals, reservedForAI:privateSample.map(r => r.sku), cases,
      sampleProduct:products[0].sku, catalogScope:"Only generated DEMO-* SKUs; excludes built-in sample products.",
    };
    await writeFile(path.join(reportDir, "commerce.json"), JSON.stringify(summary,null,2) + "\n", {mode:0o600});
    console.log(JSON.stringify(summary,null,2));
  } finally { inventory.close(); }
}

await main();
