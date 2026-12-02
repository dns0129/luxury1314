import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createCaseService } from "../backend/service-cases.mjs";

function future(hours = 24) {
  return new Date(Date.now() + hours * 3600000).toISOString();
}
function request(fields = {}) {
  return { sku: "H-001", kind: "photo", note: "請補防塵袋相片", requestId: randomUUID(), ...fields };
}
async function fixture(t) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "luxury-case-test-"));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const products = [
    { sku: "H-001", name: "Mini Evelyne", published: true, status: "在售" },
    { sku: "H-002", name: "Mini Evelyne", published: false, status: "待整理" },
  ];
  const options = { dataDir, demo: true, loadProducts: async () => products };
  return { service: createCaseService(options), options, products };
}

test("requests bind to one visitor and SKU, deduplicate simultaneous submits and survive restart", async t => {
  const { service, options, products } = await fixture(t);
  const form = request({ sku: "h-001", actor: "owner", assignee: "不可注入" });
  const [a, b] = await Promise.all([service.publicCreate("first", form), service.publicCreate("first", form)]);
  assert.equal(a.item.id, b.item.id);
  assert.equal(a.item.sku, "H-001");
  assert.equal((await service.publicList("first")).items.length, 1);
  assert.deepEqual(await service.publicList("first"), await service.publicList("first"));
  assert.equal((await service.publicList("second")).items.length, 0);
  const record = (await service.adminGet(a.item.id)).item;
  assert.equal(record.assignee, "");
  assert.equal(record.history[0].actor, "visitor");
  await assert.rejects(service.publicCreate("first", { ...form, note: "另一個問題" }), { statusCode: 409 });

  const second = await service.publicCreate("second", form);
  assert.notEqual(second.item.id, a.item.id);
  products[0].published = false;
  const restarted = createCaseService(options);
  assert.equal((await restarted.publicCreate("first", form)).item.id, a.item.id);
  await assert.rejects(restarted.publicCreate("first", request()), { statusCode: 404 });
  const production = createCaseService({ ...options, demo: false });
  assert.equal((await production.adminList()).items.length, 0);
});

test("photo delivery is private, requires a JPEG, and preserves the handover history", async t => {
  const { service } = await fixture(t);
  const { item } = await service.publicCreate("first", request());
  await service.adminUpdate(item.id, { revision: 1, action: "assign", assignee: "Ada", dueAt: future() }, "Ada");
  const commands = ["Beth", "Chris"].map(assignee => service.adminUpdate(item.id, {
    revision: 2, action: "handoff", assignee, note: "內部交代", actor: "偽造操作者",
  }, "Ada"));
  const results = await Promise.allSettled(commands);
  assert.deepEqual(results.map(r => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(results.find(r => r.status === "rejected").reason.statusCode, 409);
  const handoff = results.find(r => r.status === "fulfilled").value.item;
  assert.equal(handoff.history.at(-1).fromAssignee, "Ada");
  assert.equal(handoff.history.at(-1).actor, "Ada");
  assert.equal(handoff.history.at(-1).assignee, handoff.assignee);
  const visitorView = (await service.publicList("first")).items[0];
  for (const key of ["assignee", "history", "dueAt", "actor"]) assert.ok(!(key in visitorView));
  assert.ok(!JSON.stringify(visitorView).includes("內部交代"));

  await assert.rejects(service.adminUpdate(item.id, {
    revision: 3, action: "complete", image: "data:image/jpeg;base64,/9j/2Q==",
  }), { statusCode: 400 });
  assert.equal((await service.adminGet(item.id)).item.revision, 3);

  const photo = await fs.readFile(new URL("../public/img/logo.jpg", import.meta.url));
  const delivered = await service.adminUpdate(item.id, {
    revision: 3, action: "complete", image: "data:image/jpeg;base64," + photo.toString("base64"), note: "內部照片備註",
  }, handoff.assignee);
  assert.equal(delivered.item.status, "done");
  assert.equal(delivered.item.hasPhoto, true);
  assert.deepEqual(await service.photo(item.id, "first", false), photo);
  assert.deepEqual(await service.photo(item.id, null, true), photo);
  await assert.rejects(service.photo(item.id, "second", false), { statusCode: 404 });
  await assert.rejects(service.photo(item.id, "", false), { statusCode: 401 });
  await assert.rejects(service.adminUpdate(item.id, { revision: 4, action: "cancel" }), { statusCode: 409 });
});

test("booking rechecks the real SKU, cannot confirm sold stock, and never changes inventory", async t => {
  const { service, products } = await fixture(t);
  const form = request({ kind: "appointment", requestedAt: future() });
  await assert.rejects(service.publicCreate("first", { ...form, requestedAt: "2020-01-01T11:00:00Z" }), { statusCode: 400 });
  await assert.rejects(service.publicCreate("first", { ...form, requestedAt: "2030-01-01T11:00" }), { statusCode: 400 });
  const { item } = await service.publicCreate("first", form);
  await assert.rejects(service.adminUpdate(item.id, { revision: 1, action: "complete" }), { statusCode: 409 });
  for (const status of ["待整理", "待核實", "已售"]) {
    products[0].status = status;
    await assert.rejects(service.publicCreate("first", { ...form, requestId: randomUUID() }), { statusCode: 409 });
    await assert.rejects(service.adminUpdate(item.id, { revision: 1, action: "confirm", scheduledAt: future() }), { statusCode: 409 });
  }
  products[0].status = "預留";
  const original = structuredClone(products);
  const scheduledAt = future(48);
  const confirmed = await service.adminUpdate(item.id, { revision: 1, action: "confirm", scheduledAt });
  assert.equal(confirmed.item.status, "confirmed");
  assert.equal((await service.publicList("first")).items[0].scheduledAt, scheduledAt);
  assert.equal((await service.adminUpdate(item.id, { revision: 2, action: "complete" })).item.status, "done");
  assert.deepEqual(products, original);
});

test("staff can log unpublished stock privately and visitor cancellation status hides internal notes", async t => {
  const { service } = await fixture(t);
  const form = request({ sku: "H-002", assignee: "Beth" });
  await assert.rejects(service.publicCreate("first", form), { statusCode: 404 });
  const internal = await service.adminCreate(form, "Ada");
  assert.equal((await service.adminCreate(form, "Ada")).item.id, internal.item.id);
  assert.equal(internal.item.assignee, "Beth");
  assert.equal(internal.item.history[0].actor, "Ada");
  assert.equal((await service.publicList("first")).items.length, 0);
  const { item } = await service.publicCreate("first", request());
  const cancelled = await service.adminUpdate(item.id, { action: "cancel", note: "內部原因", revision: 1 });
  assert.equal(cancelled.item.history.at(-1).note, "內部原因");
  const visible = (await service.publicList("first")).items[0];
  assert.equal(visible.status, "cancelled");
  assert.ok(!JSON.stringify(visible).includes("內部原因"));
});
