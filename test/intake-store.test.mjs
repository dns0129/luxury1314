import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { openInventory } from "../backend/inventory.mjs";

const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z", "base64");
function photo(name) {
  // A valid JPEG comment gives each synthetic photo distinct bytes.
  const note = Buffer.from(name);
  const header = Buffer.from([0xff, 0xfe, 0, note.length + 2]);
  const bytes = Buffer.concat([jpeg.subarray(0, 2), header, note, jpeg.subarray(2)]);
  return { kind: "product", name, data: "data:image/jpeg;base64," + bytes.toString("base64") };
}
function invoice(name = "private-invoice.pdf") {
  return { kind: "invoice", name, data: "data:application/pdf;base64," + Buffer.from("%PDF-1.4\n%%EOF").toString("base64") };
}
function intake(overrides = {}) {
  return { requestId: randomUUID(), sku: "", brand: "Test", name: "Bag", status: "在售",
    published: true, price: "HK$1,100", attachments: [photo("a.jpg"), photo("b.jpg"), invoice()], ...overrides };
}
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "luxury-intake-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return {
    dir,
    async open(demo = false) {
      const store = await openInventory(dir, demo);
      t.after(() => store.close());
      return store;
    },
  };
}

test("two clients create once, conflicts are explicit, and a second connection sees the full intake", async t => {
  const f = await fixture(t), a = await f.open(), b = await f.open();
  const request = intake(), saved = a.createIntake(request);
  assert.equal(saved.created, true);
  assert.match(saved.item.sku, /^L-[0-9A-F]+$/);
  assert.equal(saved.item.hasIntake, true);
  assert.deepEqual(b.createIntake(request), { ...saved, created: false });
  assert.throws(() => b.createIntake({ ...request, name: "Changed" }), { statusCode: 409 });
  assert.throws(() => b.createIntake({ ...request, extractFinance: true }), { statusCode: 409 });
  assert.throws(() => b.createIntake({ ...request, requestId: randomUUID(), sku: saved.item.sku }), { statusCode: 409 });
  assert.equal(b.list().length, 1);
  assert.equal(b.getIntake(saved.item.sku).attachments.length, 3);
});

test("public catalog and media expose only current published product photos, including after legacy editor changes", async t => {
  const db = await (await fixture(t)).open();
  const req = intake(), {item} = db.createIntake(req), {attachments} = db.getIntake(item.sku);
  const [first, second, proof] = attachments;
  assert.deepEqual(item.images, [first, second].map(file => "/api/admin/products/" + item.sku + "/media/" + file.id));
  assert.deepEqual(db.catalog()[0].images, [first, second].map(file => "/api/catalog/" + item.sku + "/media/" + file.id));
  for (const list of [db.list(), db.catalog()]) {
    const json = JSON.stringify(list);
    for (const secret of [proof.id, proof.name, "data:", "amount", "finance"]) assert.ok(!json.includes(secret));
  }
  assert.equal(db.getMedia(item.sku, proof.id, true), null);
  assert.equal(db.getMedia("OTHER", proof.id, false), null);
  assert.deepEqual(db.getMedia(item.sku, proof.id, false).bytes, Buffer.from(req.attachments.at(-1).data.split(",")[1], "base64"));
  assert.equal(db.getMedia(item.sku, first.id, true).name, item.sku + ".jpg");
  const kept = db.save({ ...item, price: "HK$900" }, false);
  assert.deepEqual(kept.images, item.images);
  const changed = db.save({ ...kept, image: photo("new.jpg").data }, false);
  assert.equal(changed.images.length, 2);
  assert.match(changed.image, /\/media\/image\?v=3$/);
  assert.equal(db.getMedia(item.sku, first.id, true), null);
  assert.ok(db.getMedia(item.sku, second.id, true));
  assert.ok(db.getMedia(item.sku, "image", true));
  assert.deepEqual(db.save({ ...changed, status: "待整理" }, false).published, false);
  assert.deepEqual(db.catalog(), []);
  assert.equal(db.getMedia(item.sku, second.id, true), null);
  assert.equal(db.getMedia(item.sku, "image", true), null);
  assert.ok(db.getMedia(item.sku, second.id, false));
  assert.throws(() => db.save({ ...kept, image: "" }, false), { statusCode: 409 });
});

test("rejected uploads leave no item; the same unconsumed request may subsequently succeed", async t => {
  const db = await (await fixture(t)).open(), req = intake();
  const bad = [
    { attachments: [invoice()] },
    { status: "待整理" },
    { attachments: [photo("a.jpg"), photo("a.jpg")] },
    { attachments: [{...photo("bad.jpg"), data: invoice().data}] },
    { attachments: [{...invoice(), name: "../invalid"}] },
    { attachments: [{...photo("bad.jpg"), data: "data:image/jpeg;base64,SGVsbG8="}] },
    { attachments: Array.from({length: 7}, (_, i) => photo(i + ".jpg")) },
  ];
  for (const invalid of bad) assert.throws(() => db.createIntake({...req, ...invalid}), TypeError);
  assert.deepEqual(db.list(), []);
  const {item} = db.createIntake({...req, status: "待整理", published: false, attachments: []});
  assert.equal(item.image, "");
  assert.deepEqual(db.getIntake(item.sku), {attachments: [], finance: []});
  assert.throws(() => db.save({...item, status: "在售", published: true}, false), /補充商品相片/);
});

test("append from an existing draft, replay once, keep reviewed sources and block stale edits or repeated evidence", async t => {
  const f = await fixture(t), db = await f.open(), other = await f.open();
  const saved = db.createIntake(intake({status: "待整理", published: false, attachments: [photo("old.jpg"), invoice()]}));
  const {sku} = saved.item, [oldPhoto, proof] = saved.attachmentIds;
  const entries = [{type: "invoice_total", amount: "99.00", currency: "HKD", evidence: "HKD 99"}];
  const confirmed = db.confirmFinance(sku, proof, {entries, actor: "owner", revision: 1});
  const receipt = {...photo("screenshot.jpg"), kind: "chat"};
  const append = intake({sku, revision: 1, attachments: [photo("new.jpg"), receipt]});
  const next = db.createIntake(append, sku);
  assert.notDeepEqual(next.attachmentIds, saved.attachmentIds);
  assert.equal(next.item.revision, 2);
  assert.equal(next.item.images.length, 2);
  assert.equal(next.item.images[0], saved.item.image);
  assert.ok(db.getMedia(sku, oldPhoto, true));
  assert.deepEqual(other.createIntake(append, sku), {...next, created: false});
  assert.deepEqual(other.createIntake({...append, revision: 2, attachments: [], requestId: randomUUID()}, sku).attachmentIds, []);
  assert.deepEqual(other.createIntake(append, sku).attachmentIds, next.attachmentIds);
  assert.throws(() => db.createIntake({...append, requestId: randomUUID()}, sku), {statusCode: 409});
  assert.throws(() => db.createIntake({...append, requestId: randomUUID(), revision: 3, attachments: [invoice()]}, sku), /重複附件/);
  assert.throws(() => db.createIntake({...append, requestId: randomUUID(), revision: 3, sku: "OTHER"}, sku), TypeError);
  assert.throws(() => db.createIntake({...append, requestId: randomUUID(), revision: 3,
    attachments: Array.from({length: 5}, (_, i) => photo("extra-" + i + ".jpg"))}, sku), /最多 6/);
  const intakeRecord = other.getIntake(sku);
  assert.equal(intakeRecord.attachments.length, 4);
  assert.deepEqual(intakeRecord.finance[0], confirmed);
  assert.equal(intakeRecord.finance[1].status, "unprocessed");
  assert.equal(intakeRecord.finance[1].attachmentId, next.attachmentIds[1]);
  assert.equal(other.get(sku).revision, 3);
});

test("recognition and confirmation guard revisions, preserve source evidence, and recover interrupted work", async t => {
  const f = await fixture(t), a = await f.open(), b = await f.open();
  const {item} = a.createIntake(intake());
  const {sku} = item, {attachments, finance} = b.getIntake(sku), id = finance[0].attachmentId;
  assert.equal(finance.length, 1);
  assert.equal(finance[0].status, "unprocessed");
  assert.throws(() => b.startExtraction(sku, attachments[0].id), {statusCode: 404});
  const first = a.startExtraction(sku, id);
  assert.ok(first);
  assert.equal(b.startExtraction(sku, id), null);
  const native = new DatabaseSync(path.join(f.dir, "products.sqlite"));
  native.prepare("UPDATE intake_finance SET started_at=0 WHERE attachment_id=?").run(id);
  native.close();
  assert.equal(a.getIntake(sku).finance[0].status, "failed");
  assert.equal(a.finishExtraction(sku, id, first, {status:"empty", entries: []}), false);
  const second = b.startExtraction(sku, id);
  assert.notEqual(first, second);
  const original = [{type: "purchase_cost", amount: "100.02", currency: "HKD", evidence: "進價 HKD 100.02"}];
  assert.equal(a.finishExtraction(sku, id, first, {status:"review", entries: original}), false);
  assert.equal(b.finishExtraction(sku, id, second, {status:"review", entries: original}), true);
  const draft = a.getIntake(sku).finance[0];
  assert.equal(draft.status, "review");
  const verified = [{...original[0], amount: "100.20", evidence: "進價 HKD 100.20"}];
  const commit = { entries: verified, revision: draft.revision, actor: "owner" };
  assert.throws(() => b.confirmFinance(sku, id, {...commit, revision: draft.revision - 1}), {statusCode: 409});
  const accepted = a.confirmFinance(sku, id, commit);
  assert.deepEqual(accepted.aiEntries, original);
  assert.deepEqual(accepted.entries, verified);
  assert.equal(accepted.confirmedBy, "owner");
  assert.ok(accepted.confirmedAt);
  assert.deepEqual(b.confirmFinance(sku, id, commit), accepted);
  assert.throws(() => b.confirmFinance(sku, id, {...commit, entries: original}), {statusCode: 409});
  assert.equal(a.finishExtraction(sku, id, second, {status:"failed", entries: [], error: "late"}), false);
  assert.equal(a.startExtraction(sku, id), null);
  assert.deepEqual(a.getIntake(sku).finance, [accepted]);
});

test("unreadable private evidence remains usable for manual confirmation", async t => {
  const db = await (await fixture(t)).open();
  const {item} = db.createIntake(intake()), {sku} = item;
  const first = db.getIntake(sku).finance[0], id = first.attachmentId;
  const token = db.startExtraction(sku, id);
  db.finishExtraction(sku, id, token, {status:"failed", entries:[], error:"服務未連接"});
  assert.equal(db.getIntake(sku).finance[0].error, "服務未連接");
  const next = db.startExtraction(sku, id);
  const entries = [{type:"purchase_cost", amount:"50.00", currency:"HKD", evidence:"單據合計 HK$50"}];
  assert.throws(() => db.confirmFinance(sku, id, {
    entries, revision:db.getIntake(sku).finance[0].revision, actor:"owner",
  }), {statusCode: 409});
  assert.equal(db.finishExtraction(sku, id, next, {status:"empty", entries:[]}), true);
  const retry = db.startExtraction(sku, id);
  assert.ok(retry);
  db.finishExtraction(sku, id, retry, {status:"empty", entries:[]});
  const revision = db.getIntake(sku).finance[0].revision;
  const saved = db.confirmFinance(sku, id, {entries, revision, actor:"owner"});
  assert.equal(saved.status, "confirmed");
  assert.deepEqual(saved.aiEntries, []);
  assert.equal(db.finishExtraction(sku, id, next, {status:"empty", entries:[]}), false);
});

test("migrate original production JSON once, keep the source, expose bounded previews, isolate demo data", async t => {
  const f = await fixture(t);
  const old = { sku:"OLD-1", brand:"Old", name:"Stock", details:"", accessories:"", price:"", condition:"",
    status:"在售", revision:7, image:photo("old.jpg").data };
  const file = path.join(f.dir, "products.json"), source = JSON.stringify([old]);
  await writeFile(file, source);
  const db = await f.open();
  assert.equal(await readFile(file, "utf8"), source);
  assert.equal(db.list().length, 1);
  assert.deepEqual(db.catalog(), []);
  const item = db.get(old.sku);
  assert.equal(item.revision, 7);
  assert.match(item.image, /^\/api\/admin\/products\/OLD-1\/media\/image\?v=7$/);
  assert.equal(db.getMedia(old.sku, "image", true), null);
  db.save({...item, published:true}, false);
  assert.ok(db.getMedia(old.sku, "image", true));
  assert.equal((await f.open()).get(old.sku).revision, 8);
  const demo = await f.open(true);
  assert.equal(demo.get(old.sku), null);
  assert.ok(demo.catalog().length > 0);
});
