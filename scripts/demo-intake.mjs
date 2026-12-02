import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const base = "http://127.0.0.1:3000";
const dir = new URL("../output/demo_account-report/", import.meta.url);
const mode = process.argv[2] ?? "extract";
assert.ok(["extract", "confirm"].includes(mode), "Use extract or confirm after examining the source images.");
const username = "demo_account";
let cookie = "";
async function api(path, body) {
  const r = await fetch(base + path, { method: body ? "POST" : "GET", redirect: "error",
    headers: { cookie, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json();
  if (!r.ok) throw new Error(path + " (" + r.status + ") " + data.error);
  if (r.headers.has("set-cookie")) cookie = r.headers.get("set-cookie").split(";")[0];
  return data;
}
assert.ok(process.env.DEMO_PASSWORD, "Set DEMO_PASSWORD to the local demo account password.");
assert.equal((await api("/api/admin/login", { username, password: process.env.DEMO_PASSWORD })).username, username);
assert.equal((await api("/api/admin/session")).role, "owner");
assert.equal((await api("/api/admin/products")).demo, true);
const sku = "DEMO-VISION-01";
const receiptName = sku + "-invoice.png";
const receipt = await readFile(new URL(receiptName, dir));
if (mode === "extract") {
  await api("/api/admin/products/intake", { requestId: "cd5f8c3c-2bb5-4657-bcc2-7b4ab874c821",
    sku, brand: "Demo Store", name: "模擬憑證核對樣本", status: "待整理", published: false, extractFinance: true,
    attachments: [{ kind:"invoice", name:receiptName, data:"data:image/png;base64," + receipt.toString("base64") }] });
}
const samples = [{sku, amount:"48376.50",currency:"HKD",type:"invoice_total"},
  ...JSON.parse(await readFile(new URL("commerce-ai-receipts.json", dir), "utf8"))];

async function inspect(sample) {
  const root = "/api/admin/products/" + sample.sku;
  const before = await api(root + "/intake");
  const attachment = before.attachments.find(a => a.kind === "invoice" && (!sample.attachmentId || a.id === sample.attachmentId));
  assert.ok(attachment, "Missing synthetic invoice on " + sample.sku);
  const stateOf = record => record.finance.find(row => row.attachmentId === attachment.id);
  const finance = root + "/finance/" + attachment.id;
  let state = stateOf(before);
  if (mode === "extract") {
    if (["failed", "empty", "unprocessed"].includes(state.status)) await api(finance + "/extract", {});
    const start = Date.now();
    do {
      state = stateOf(await api(root + "/intake"));
      if (["failed","empty","review","confirmed"].includes(state.status)) break;
      await delay(800);
    } while (Date.now() - start < 150000);
  }
  const match = state.aiEntries.length === 1 && ["amount", "currency", "type"].every(k => sample[k] === state.aiEntries[0][k]);
  if (mode === "confirm") {
    assert.ok(match, "AI output differs from fixture for " + sample.sku);
    assert.ok(["review","confirmed"].includes(state.status));
    await api(finance + "/confirm", {revision:state.revision, entries:state.aiEntries});
    state = stateOf(await api(root + "/intake"));
    assert.equal(state.status,"confirmed");
    assert.equal(state.confirmedBy, username);
    assert.deepEqual(state.entries,state.aiEntries);
  }
  const privatePath = root + "/media/" + attachment.id;
  const privateFile = await fetch(base + privatePath,{headers:{cookie}});
  assert.equal(privateFile.status,200);
  const bytes = Buffer.from(await privateFile.arrayBuffer());
  const imageName = sample.sku + "-invoice.png";
  if (sample.sku === sku) assert.deepEqual(bytes,receipt);
  else await writeFile(new URL(imageName,dir),bytes);
  const anonymousStatus = (await fetch(base + privatePath)).status;
  const catalogStatus = (await fetch(base + "/api/catalog/" + sample.sku + "/media/" + attachment.id)).status;
  assert.equal(anonymousStatus,401);
  assert.equal(catalogStatus,404);
  return {sku:sample.sku, sourceImage:imageName, sha256:createHash("sha256").update(bytes).digest("hex"),
    expected:{type:sample.type,amount:sample.amount,currency:sample.currency}, match, anonymousStatus,catalogStatus, ...state};
}
const started = Date.now();
const results = await Promise.all(samples.map(inspect));
const report = {recordedAt:new Date().toISOString(),elapsedMs:Date.now()-started,
  provider:"openai-codex",model:"gpt-6.1-sol",mode,items:results};
await writeFile(new URL("intake-" + mode + ".json",dir),JSON.stringify(report,null,2)+"\n", {mode:0o600});
console.log(results.map(({sku,status,match,aiEntries,error})=>({sku,status,match,aiEntries,error})));
if (results.some(row => !row.match)) process.exitCode=1;
