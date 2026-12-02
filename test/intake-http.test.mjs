import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { openInventory } from "../backend/inventory.mjs";

async function localServer(t, handler) {
  const server = http.createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return "http://127.0.0.1:" + server.address().port;
}

test("restart resumes opted-in receipts only; all evidence and confirmed amounts stay behind login", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "intake-http-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sent = [];
  const provider = await localServer(t, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks));
    sent.push(payload.messages[1].content[1].file.file_data);
    const entry = { type: "invoice_total", currency: "HKD", amount: "2934.50", evidence: "發票總額 HKD 2,934.50" };
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ entries: [entry] }) } }] }));
  });
  const env = { DATA_DIR: dir, ADMIN_PASSWORD: "fixture-test-password", INVENTORY_DEMO: "0",
    INTAKE_AI_BASE_URL: provider, INTAKE_AI_API_KEY: "test-only", INTAKE_AI_MODEL: "fixture" };
  const prev = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  Object.assign(process.env, env);
  const inventory = await openInventory(dir, false);
  const doc = (kind, name) => ({ kind, name, data: "data:application/pdf;base64," + Buffer.from("%PDF-1.4\n" + name + "\n%%EOF").toString("base64") });
  const item = { sku: "HTTP-1", brand: "Test", name: "Bag", published: false, status: "待整理",
    attachments: [doc("invoice", "manual.pdf")], extractFinance: false, requestId: randomUUID() };
  inventory.createIntake(item);
  const receipt = doc("invoice", "consented.pdf");
  inventory.createIntake({ ...item, requestId: randomUUID(), revision: 1, extractFinance: true,
    attachments: [receipt, doc("other", "kept-private.pdf")] }, item.sku);
  inventory.close();
  const ws = await import("../backend/workspace.mjs?intake-http");
  await ws.initializeWorkspace();
  const site = await localServer(t, async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname.startsWith("/api/admin/")) await ws.handleAdmin(req, res, url);
      else await ws.handleCatalog(req, res, url);
    } catch (err) {
      ws.json(res, err.statusCode || (err instanceof TypeError ? 400 : 500), { error: err.message });
    }
  });
  const post = (url, body, cookie = "") => fetch(site + url, { method: "POST", headers: {cookie, "content-type":"application/json"}, body: JSON.stringify(body) });
  const pathRoot = "/api/admin/products/HTTP-1/";
  assert.equal((await fetch(site + pathRoot + "intake")).status, 401);
  const login = await post("/api/admin/login", {username:"owner",password:env.ADMIN_PASSWORD});
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const headers = {cookie};
  let record, row;
  for (let i=0; i<100; i++) {
    record = await (await fetch(site + pathRoot + "intake", { headers })).json();
    row = record.finance.find(entry => entry.status === "review");
    if (row) break;
    await delay(20);
  }
  assert.deepEqual(sent, [receipt.data]);
  assert.equal(row?.entries[0].amount, "2934.50");
  assert.equal(record.finance.filter(f => f.status === "unprocessed").length, 2);
  const confirm = pathRoot + "finance/" + row.attachmentId + "/confirm";
  assert.equal((await post(confirm, { revision: row.revision, entries: [...row.entries,...row.entries] }, cookie)).status,400);
  assert.equal((await post(confirm, { revision: row.revision, entries: row.entries },cookie)).status,200);
  assert.equal((await fetch(site + pathRoot + "media/" + row.attachmentId)).status,401);
  assert.equal((await fetch(site + pathRoot + "media/" + row.attachmentId,{headers})).status,200);
  const photo = {kind:"product", name:"cover.jpg", data:"data:image/jpeg;base64," + Buffer.from("ffd8ffe00001ffd9","hex").toString("base64")};
  const publish = {...item,requestId:randomUUID(),revision:2,published:true,status:"在售",attachments:[photo]};
  assert.equal((await post(pathRoot + "intake",publish,cookie)).status,200);
  assert.equal((await post(pathRoot + "intake",publish,cookie)).status,200);
  const catalog = await (await fetch(site + "/api/catalog")).json();
  assert.equal(catalog.items.length,1);
  assert.doesNotMatch(JSON.stringify(catalog),/\.pdf|2934|finance|\/admin\//);
  assert.equal((await fetch(site + catalog.items[0].image)).status,200);
  assert.equal((await fetch(site + "/api/catalog/HTTP-1/media/" + row.attachmentId)).status,404);
  assert.deepEqual(sent,[receipt.data]);
});
