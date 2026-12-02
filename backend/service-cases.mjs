import { createHash, randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const appointmentStates = new Set(["在售", "預留"]);
const closedStates = new Set(["done", "cancelled"]);
const maxPhotoBytes = 1536 * 1024;

function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode });
}

function text(value, limit, label, required = false) {
  if (value == null) value = "";
  if (typeof value !== "string" || value.length > limit || (required && !value.trim()))
    fail(400, `請檢查${label}（最多 ${limit} 字）`);
  return value.trim();
}

function isoDate(value, label, required = false) {
  if (!required && (value == null || value === "")) return "";
  if (typeof value !== "string" || value.length > 35 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
      !Number.isFinite(Date.parse(value)))
    fail(400, `請選擇有效的${label}`);
  const day = value.slice(0, 10);
  if (new Date(day).toISOString().slice(0, 10) !== day)
    fail(400, `請選擇有效的${label}`);
  return new Date(value).toISOString();
}

function requireFuture(date) {
  if (Date.parse(date) <= Date.now()) fail(400, "請選擇未來的預約時間");
}

function visitorKey(visitor) {
  if (typeof visitor !== "string" || !visitor.trim()) fail(401, "請重新開啟商品頁");
  return "visitor:" + visitor;
}

function forVisitor(item) {
  const { id, sku, kind, note, status, requestedAt, scheduledAt, createdAt, updatedAt, revision, hasPhoto } = item;
  return { id, sku, kind, note, status, requestedAt, scheduledAt, createdAt, updatedAt, revision, hasPhoto };
}

function jpegBytes(value) {
  const prefix = "data:image/jpeg;base64,";
  if (typeof value !== "string" || !value.startsWith(prefix) ||
      value.length > prefix.length + Math.ceil(maxPhotoBytes / 3) * 4)
    fail(400, "請選擇 1.5 MB 以內的 JPEG 補圖");
  const base64 = value.slice(prefix.length);
  const bytes = Buffer.from(base64, "base64");
  const invalid = () => fail(400, "這張相片無法辨識，請重新選擇 JPEG 相片");
  if (bytes.length < 12 || bytes.toString("base64") !== base64 || bytes.readUInt16BE(0) !== 0xffd8)
    invalid();

  // The upload is a browser-generated JPEG. Check its frame, scan and end marker
  // before promising a customer that a viewable photo has been attached.
  let offset = 2, frame = false, scan = false;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) invalid();
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9) {
      if (!frame || !scan || offset !== bytes.length) invalid();
      return bytes;
    }
    if (offset + 2 > bytes.length) invalid();
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) invalid();
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (length < 11 || !bytes.readUInt16BE(offset + 3) || !bytes.readUInt16BE(offset + 5)) invalid();
      frame = true;
    }
    offset += length;
    if (marker === 0xda) {
      if (!frame || length < 8) invalid();
      const start = offset;
      for (;;) {
        const next = bytes.indexOf(0xff, offset);
        if (next < 0 || next + 1 >= bytes.length) invalid();
        offset = next + 1;
        while (bytes[offset] === 0xff) offset++;
        const escaped = bytes[offset];
        if (escaped === 0 || (escaped >= 0xd0 && escaped <= 0xd7)) {
          offset++;
          continue;
        }
        if (next === start) invalid();
        offset = next;
        scan = true;
        break;
      }
    }
  }
  invalid();
}

export function createCaseService({ dataDir, demo, loadProducts }) {
  let db;
  function database() {
    if (db) return db;
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const filename = path.join(dataDir, demo ? "service-cases-demo.sqlite" : "service-cases.sqlite");
    closeSync(openSync(filename, "a", 0o600));
    const handle = new DatabaseSync(filename);
    handle.exec(`CREATE TABLE IF NOT EXISTS service_cases (
      id TEXT PRIMARY KEY,
      owner_key TEXT NOT NULL,
      request_id TEXT NOT NULL,
      signature TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      record TEXT NOT NULL,
      photo BLOB,
      UNIQUE(owner_key, request_id)
    );
    CREATE INDEX IF NOT EXISTS service_cases_owner ON service_cases(owner_key, updated_at DESC);`);
    db = handle;
    return db;
  }

  function write(operation) {
    const conn = database();
    conn.exec("BEGIN IMMEDIATE");
    try {
      const result = operation(conn);
      conn.exec("COMMIT");
      return result;
    } catch (error) {
      conn.exec("ROLLBACK");
      throw error;
    }
  }

  async function checkProduct(sku, kind, isPublic) {
    const product = (await loadProducts()).find(p => p.sku === sku);
    if (!product || (isPublic && product.published !== true)) fail(404, "找不到這件商品");
    if (kind === "appointment" && !appointmentStates.has(product.status))
      fail(409, "此貨品目前未能預約，請重新查貨");
  }

  async function create(ownerKey, body, isPublic, actor) {
    if (!body || typeof body !== "object") fail(400, "請填寫申請資料");
    const sku = text(body.sku, 36, "貨號", true).toUpperCase();
    const { kind } = body;
    if (!["photo", "appointment"].includes(kind)) fail(400, "請選擇補圖或預約");
    const requestId = text(body.requestId, 100, "請求編號", true);
    if (!/^[a-zA-Z0-9_.:-]+$/.test(requestId)) fail(400, "請求編號格式有誤");
    const note = text(body.note, 1000, "備註");
    const assignee = isPublic ? "" : text(body.assignee, 60, "負責人");
    const dueAt = isPublic ? "" : isoDate(body.dueAt, "跟進期限");
    const requestedAt = kind === "appointment" ? isoDate(body.requestedAt, "期望時間", true) : "";
    const signature = createHash("sha256").update(JSON.stringify([sku, kind, note, assignee, dueAt, requestedAt])).digest("hex");
    function replay(conn) {
      const saved = conn.prepare("SELECT signature, record FROM service_cases WHERE owner_key = ? AND request_id = ?")
        .get(ownerKey, requestId);
      if (!saved) return null;
      if (saved.signature !== signature) fail(409, "同一請求編號已用於其他申請，請重新提交");
      const item = JSON.parse(saved.record);
      return { item: isPublic ? forVisitor(item) : item };
    }

    const existing = replay(database());
    if (existing) return existing;
    await checkProduct(sku, kind, isPublic);
    return write(conn => {
      const duplicate = replay(conn);
      if (duplicate) return duplicate;
      if (requestedAt) requireFuture(requestedAt);
      const at = new Date().toISOString();
      const item = {
        id: randomUUID(), sku, kind, note, assignee, requestedAt, scheduledAt: "", dueAt,
        status: "pending", revision: 1, createdAt: at, updatedAt: at, hasPhoto: false,
        history: [{ action: "create", at, actor, assignee, fromAssignee: "", note: "" }],
      };
      conn.prepare("INSERT INTO service_cases (id, owner_key, request_id, signature, updated_at, record) VALUES (?, ?, ?, ?, ?, ?)")
        .run(item.id, ownerKey, requestId, signature, at, JSON.stringify(item));
      return { item: isPublic ? forVisitor(item) : item };
    });
  }

  function find(conn, id) {
    const row = conn.prepare("SELECT record FROM service_cases WHERE id = ?").get(id);
    if (!row) fail(404, "找不到這張跟進單");
    return JSON.parse(row.record);
  }

  async function adminUpdate(id, body, actor = "owner") {
    if (!body || !Number.isInteger(body.revision)) fail(400, "請重新載入跟進單");
    const { action } = body;
    const note = text(body.note, 1000, "備註");
    if (action === "confirm") {
      const current = find(database(), id);
      await checkProduct(current.sku, current.kind, false);
    }
    return write(conn => {
      const item = find(conn, id);
      if (item.revision !== body.revision) fail(409, "跟進單已更新，請重新整理");
      if (closedStates.has(item.status)) fail(409, "這張跟進單已結束");
      const fromAssignee = item.assignee;
      let image;
      if (action === "assign" || action === "handoff") {
        const assignee = text(body.assignee, 60, "負責人", true);
        if (action === "assign" && fromAssignee && fromAssignee !== assignee) fail(409, "請使用交班更改負責人");
        if (action === "handoff" && fromAssignee === assignee) fail(400, "請選擇接班的同事");
        item.assignee = assignee;
        if (body.dueAt !== undefined) item.dueAt = isoDate(body.dueAt, "跟進期限");
      } else if (action === "confirm") {
        if (item.kind !== "appointment") fail(409, "只有預約單可以確認到店時間");
        item.scheduledAt = isoDate(body.scheduledAt, "確認時間", true);
        requireFuture(item.scheduledAt);
        item.status = "confirmed";
      } else if (action === "complete") {
        if (item.kind === "photo") {
          image = jpegBytes(body.image);
          item.hasPhoto = true;
        } else if (item.status !== "confirmed") {
          fail(409, "請先確認預約時間");
        }
        item.status = "done";
      } else if (action === "cancel") {
        item.status = "cancelled";
      } else {
        fail(400, "未能辨識這個跟進操作");
      }
      item.revision++;
      item.updatedAt = new Date().toISOString();
      item.history.push({ action, actor, at: item.updatedAt, assignee: item.assignee, fromAssignee, note });
      conn.prepare("UPDATE service_cases SET updated_at = ?, record = ?, photo = COALESCE(?, photo) WHERE id = ?")
        .run(item.updatedAt, JSON.stringify(item), image ?? null, id);
      return { item };
    });
  }

  return {
    async publicList(visitor) {
      const rows = database().prepare("SELECT record FROM service_cases WHERE owner_key = ? ORDER BY updated_at DESC, rowid DESC").all(visitorKey(visitor));
      return { items: rows.map(row => forVisitor(JSON.parse(row.record))) };
    },
    async publicCreate(visitor, body) { return create(visitorKey(visitor), body, true, "visitor"); },
    async adminList() {
      const rows = database().prepare("SELECT record FROM service_cases ORDER BY updated_at DESC, rowid DESC").all();
      return { items: rows.map(row => JSON.parse(row.record)) };
    },
    async adminGet(id) { return { item: find(database(), id) }; },
    async adminCreate(body, actor = "owner") { return create("staff:" + actor, body, false, actor); },
    adminUpdate,
    async photo(id, visitor, isAdmin) {
      const conn = database();
      const row = isAdmin === true
        ? conn.prepare("SELECT photo FROM service_cases WHERE id = ?").get(id)
        : conn.prepare("SELECT photo FROM service_cases WHERE id = ? AND owner_key = ?").get(id, visitorKey(visitor));
      if (!row?.photo) fail(404, "找不到這張補圖");
      return Buffer.from(row.photo);
    },
  };
}
