import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

async function startShop(t, env = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "luxury-request-http-"));
  const password = randomUUID();
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("../", import.meta.url),
    // These tests use a fresh owner, inventory and request database.
    env: { PATH: process.env.PATH, PORT: String(port), LISTEN_HOST: "127.0.0.1", DATA_DIR: dir, ADMIN_PASSWORD: password, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", chunk => { log += chunk; });
  child.stderr.on("data", chunk => { log += chunk; });
  const stopped = once(child, "exit");
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await stopped;
    await rm(dir, { recursive: true, force: true });
  });
  const site = "http://127.0.0.1:" + port;
  for (let attempts = 0; attempts < 160; attempts++) {
    assert.equal(child.exitCode, null, log);
    try {
      const ready = await fetch(site + "/api/catalog");
      if (ready.ok) return { site, password };
    } catch { /* The server may still be opening its SQLite stores. */ }
    await delay(50);
  }
  assert.fail("The isolated shop did not start: " + log);
}

function browser(site) {
  const cookies = new Map();
  async function raw(route, { method = "GET", body } = {}) {
    const headers = { cookie: [...cookies.values()].join("; ") };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      headers.origin = site;
    }
    const response = await fetch(site + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0];
      cookies.set(pair.split("=", 1)[0], pair);
    }
    return response;
  }
  async function json(route, options, expected = 200) {
    const res = await raw(route, options);
    const text = await res.text();
    assert.ok([expected].flat().includes(res.status), `${options?.method || "GET"} ${route}: ${res.status} ${text.slice(0,180)}`);
    return JSON.parse(text);
  }
  return { raw, json, login: (username, password) => json("/api/admin/login", { method: "POST", body: { username, password } }) };
}

test("SKU request access follows the customer and handover recipient across HTTP sessions", { timeout: 20000 }, async t => {
  const { site, password } = await startShop(t, {ADMIN_HANDOFFS: "1"});
  const owner = browser(site), alice = browser(site), beth = browser(site);
  const customer = browser(site), otherCustomer = browser(site);
  const day = n => new Date(Date.now() + n * 86400000).toISOString();
  const requests = "/api/requests", admin = "/api/admin/requests";
  const post = body => ({ method: "POST", body });
  const patch = body => ({ method: "PATCH", body });
  await owner.login("owner", password);
  const staffPassword = randomUUID();
  for (const username of ["alice", "beth"]) {
    await owner.json("/api/admin/team", post({ username, password: staffPassword }), 201);
  }
  await alice.login("alice", staffPassword);
  await beth.login("beth", staffPassword);
  for (const route of ["/settings", "/conversations", "/patrol", "/products/QA-1/intake"]) {
    assert.equal((await alice.raw("/api/admin" + route)).status, 403, route);
  }
  assert.equal((await alice.raw("/api/admin/team", post({ username: "outsider", password: staffPassword }))).status, 403);
  const merchandise = "/api/admin/products";
  const newProduct = { sku: "QA-1", brand: "Hermès", name: "Fixture", details: "", condition: "", accessories: "", price: "詢價", status: "在售", image: "/img/birkin25.jpg", published: false };
  let { item: product } = await owner.json(merchandise, post(newProduct), 201);
  const catalog = async () => (await customer.json("/api/catalog")).items.find(p => p.sku === product.sku);
  assert.equal(await catalog(), undefined);
  const booking = { sku: product.sku, kind: "appointment", requestId: randomUUID(), note: "Want to see this bag", requestedAt: day(2) };
  await customer.json(requests);
  await otherCustomer.json(requests);
  await customer.json(requests, post(booking), 404);
  ({ item: product } = await owner.json(merchandise, { method: "PUT", body: { ...product, published: true } }));
  assert.equal((await catalog()).status, "在售");
  const created = await customer.json(requests, post(booking), [200, 201]);
  assert.equal(created.item.id, (await customer.json(requests, post(booking), [200,201])).item.id);
  assert.equal((await otherCustomer.json(requests)).items.length, 0);
  assert.equal((await customer.raw(admin)).status, 401);
  const record = admin + "/" + created.item.id;
  assert.ok((await alice.json(admin)).items.some(i => i.id === created.item.id));
  const otherSku = "QA-10";
  await owner.json(merchandise, post({ ...newProduct, sku: otherSku }), 201);
  await owner.json(admin, post({ sku: otherSku, kind: "photo", requestId: randomUUID() }), 201);
  const scoped = admin + "?sku=" + product.sku;
  assert.deepEqual((await alice.json(scoped)).items.map(i => i.id), [created.item.id]);
  const { item: claimed } = await alice.json(record, patch({ action: "assign", revision: created.item.revision, assignee: "alice", actor: "owner" }));
  assert.equal(claimed.history.at(-1).actor, "alice");
  assert.equal((await beth.json(admin)).items.some(i => i.id === claimed.id), false);
  assert.deepEqual((await beth.json(scoped)).items, []);
  assert.deepEqual((await owner.json(scoped)).items.map(i => i.id), [claimed.id]);
  assert.ok([403,404].includes((await beth.raw(record)).status));
  assert.ok([403,404].includes((await beth.raw(record, patch({ action: "cancel", revision: claimed.revision }))).status));
  const { item: transferred } = await alice.json(record, patch({ action: "handoff", revision: claimed.revision, assignee: "beth", note: "internal handover note" }));
  assert.equal(transferred.assignee, "beth");
  assert.equal((await beth.json(record)).item.id, transferred.id);
  assert.ok([403,404].includes((await alice.raw(record)).status));
  const scheduledAt = day(3);
  await beth.json(record, patch({ action: "confirm", revision: transferred.revision, scheduledAt }));
  const progress = (await customer.json(requests)).items.find(i => i.id === transferred.id);
  assert.equal(progress.scheduledAt, scheduledAt);
  assert.equal(progress.status, "confirmed");
  assert.ok(!("history" in progress) && !("assignee" in progress));
  assert.ok(!JSON.stringify(progress).includes("internal handover note"));
  assert.equal((await catalog()).status, "在售");

  const { item: photoCase } = await customer.json(requests, post({ sku: product.sku, kind: "photo", note: "防塵袋", requestId: randomUUID() }), [200,201]);
  const photoRecord = admin + "/" + photoCase.id;
  const { item: assigned } = await owner.json(photoRecord, patch({ revision: photoCase.revision, action: "assign", assignee: "beth" }));
  const photo = await readFile(new URL("../public/img/logo.jpg", import.meta.url));
  await beth.json(photoRecord, patch({ revision: assigned.revision, action: "complete", image: "data:image/jpeg;base64," + photo.toString("base64") }));
  const photoPath = "/" + photoCase.id + "/photo";
  const image = await customer.raw(requests + photoPath);
  assert.equal(image.status, 200);
  assert.match(image.headers.get("cache-control"), /no-store/);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), photo);
  assert.equal((await otherCustomer.raw(requests + photoPath)).status, 404);
  // The visitor endpoint stays bound to the visitor cookie even for a logged-in owner.
  assert.equal((await owner.raw(requests + photoPath)).status, 404);
  assert.deepEqual(Buffer.from(await (await owner.raw(admin + photoPath)).arrayBuffer()), photo);
  assert.ok([403,404].includes((await alice.raw(admin + photoPath)).status));
  await owner.json(merchandise, { method:"PUT", body: { ...product, status: "已售" } });
  assert.equal((await catalog()).status, "已售");
  await customer.json(requests, post({ ...booking, requestId: randomUUID() }), 409);
  await owner.json("/api/admin/team/beth", patch({ enabled: false }));
  assert.equal((await beth.raw("/api/admin/session")).status, 401);
  assert.equal((await beth.raw(record)).status, 401);
  const beforeReassignment = (await owner.json(record)).item;
  const reassigned = (await owner.json(record, patch({
    action: "handoff", revision: beforeReassignment.revision, assignee: "alice", note: "接手停用帳號的預約",
  }))).item;
  assert.equal(reassigned.history.at(-1).actor, "owner");
  assert.equal(reassigned.history.at(-1).fromAssignee, "beth");
  assert.equal((await alice.json(record)).item.assignee, "alice");
  await alice.json(record, patch({ action: "handoff", revision: reassigned.revision, assignee: "beth" }), 400);
  assert.equal((await owner.json(record)).item.revision, reassigned.revision);
});

test("paused handovers leave the authenticated product page and customer requests available", async t => {
  const {site,password} = await startShop(t, {INVENTORY_DEMO:"1"});
  const owner = browser(site), customer = browser(site);
  const post = body => ({method:"POST", body});
  await owner.login("owner", password);
  assert.equal((await owner.json("/api/admin/session")).handoffsEnabled, false);
  assert.ok((await owner.json("/api/admin/products")).items.length);
  const {item} = await customer.json("/api/requests", post({
    sku:"H-001", kind:"photo", requestId:randomUUID(), note:"請補一張皮面相片",
  }), 201);
  assert.equal((await customer.json("/api/requests")).items[0].id, item.id);
  const admin = "/api/admin/requests";
  for (const route of [admin,admin+"/"+item.id,admin+"/"+item.id+"/photo","/api/admin/team"]) {
    assert.equal((await owner.raw(route)).status, 404, route);
  }
  for (const [url, action] of [[admin,post({})],[admin+"/"+item.id,{method:"PATCH",body:{action:"cancel",revision:item.revision}}],["/api/admin/team",post({})]]) {
    assert.equal((await owner.raw(url, action)).status, 404, url);
  }
  for (const route of ["/admin/requests","/admin/requests/","/admin/requests/index.html"]) {
    assert.equal((await fetch(site+route)).status,404,route);
  }
  assert.equal((await customer.json("/api/requests")).items[0].status,"pending");
});

test("staff create and follow only their assigned inquiries", async t => {
  const { site, password } = await startShop(t,{ADMIN_HANDOFFS:"1"});
  const owner = browser(site), staff = browser(site), customer = browser(site);
  const flow = "/api/admin/patrol/flow";
  const post = body => ({method:"POST", body});
  const staffPassword = randomUUID();
  await owner.login("owner", password);
  await owner.json("/api/admin/team",post({username:"alice",password:staffPassword}),201);
  await staff.login("alice",staffPassword);
  assert.equal((await customer.raw(flow)).status,401);
  const fields = {customer:"測試客人",product:"Birkin 25",request:"請門市報價"};
  const {case:owned} = await owner.json(flow+"/case",post({...fields,owner:"owner"}));
  const {case:mine} = await staff.json(flow+"/case",post({...fields,priority:"high"}));
  assert.deepEqual([mine.owner,mine.source,mine.category,mine.priority],["alice","manual","inquiry","high"]);
  const list = await staff.json(flow);
  assert.deepEqual(list.cases.map(c=>c.id),[mine.id]);
  assert.deepEqual([list.lots,list.messages,list.reports],[[],[],[]]);
  const follow = (item, fields) => post({caseId:item.id, revision:item.revision, ...fields});
  await staff.json(flow+"/follow",follow(owned,{priority:"urgent"}),404);
  await staff.json(flow+"/follow",follow(mine,{owner:"owner"}),403);
  await staff.json(flow+"/scan",post({caseId:mine.id}),403);
  const {case:updated} = await staff.json(flow+"/follow",follow(mine,{category:"purchase_invite",priority:"urgent"}));
  assert.deepEqual([updated.category,updated.priority],["purchase_invite","urgent"]);
  const reloaded = await owner.json(flow);
  assert.equal(reloaded.cases.find(c=>c.id===updated.id).revision,updated.revision);
  assert.deepEqual(reloaded.reports,[]);
});
