import { createHash, randomUUID } from "node:crypto";
import { adminProduct, isPublished, readProduct } from "./products.mjs";

const MiB = 1024 * 1024;
const maxFileSize = 4 * MiB;
const maxTotalSize = 12 * MiB;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const kinds = new Set(["product", "invoice", "chat", "other"]);
const allowedMime = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const extractionLease = 120_000;

export function statusError(code, message) {
  return Object.assign(new Error(message), { statusCode: code });
}

function hasSignature(mime, bytes) {
  if (mime === "image/jpeg")
    return bytes.length >= 6 && bytes.readUIntBE(0, 3) === 0xffd8ff && bytes.readUInt16BE(bytes.length - 2) === 0xffd9;
  if (mime === "image/png")
    return bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      && bytes.toString("ascii", 12, 16) === "IHDR";
  if (mime === "image/webp")
    return bytes.length >= 20 && bytes.toString("ascii", 0, 4) === "RIFF"
      && bytes.toString("ascii", 8, 12) === "WEBP" && bytes.readUInt32LE(4) + 8 === bytes.length;
  return bytes.toString("ascii", 0, 5) === "%PDF-" && bytes.subarray(-1024).includes(Buffer.from("%%EOF"));
}

function prepareFiles(attachments) {
  if (!Array.isArray(attachments) || attachments.length > 14)
    throw new TypeError("每件商品最多 6 張商品相及 8 份私人附件");
  let photoCount = 0, documentCount = 0, totalSize = 0;
  const seen = new Set();
  return attachments.map(file => {
    if (!file || !kinds.has(file.kind) || typeof file.name !== "string" || !file.name.trim()
      || file.name.length > 180 || /[\x00-\x1f\x7f/\\]/.test(file.name))
      throw new TypeError("附件類別或檔名有誤，請重新選取");
    if (file.kind === "product") photoCount++;
    else documentCount++;
    if (photoCount > 6 || documentCount > 8) throw new TypeError("每件商品最多 6 張商品相及 8 份私人附件");
    const data = file.data;
    if (typeof data !== "string" || data.length > 4 * Math.ceil(maxFileSize / 3) + 64)
      throw new TypeError("每份附件須在 4 MB 以內");
    const comma = data.indexOf(",");
    const mime = /^data:([a-z]+\/[a-z]+);base64$/.exec(data.slice(0, comma))?.[1];
    if (!allowedMime.has(mime) || (file.kind === "product" && mime !== "image/jpeg"))
      throw new TypeError("商品相請用 JPEG，私人附件支援 JPEG、PNG、WebP 或 PDF");
    const encoded = data.slice(comma + 1);
    const bytes = Buffer.from(encoded, "base64");
    if (!bytes.length || bytes.length > maxFileSize || bytes.toString("base64") !== encoded || !hasSignature(mime, bytes))
      throw new TypeError("附件內容與檔案格式不符，請重新選取");
    totalSize += bytes.length;
    if (totalSize > maxTotalSize) throw new TypeError("同次上架的附件合計須在 12 MB 以內");
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (seen.has(hash)) throw new TypeError("同一檔案已選取兩次，請移除重複附件");
    seen.add(hash);
    return { id: randomUUID(), kind: file.kind, name: file.name.trim(), mime, bytes, hash };
  });
}

export function initializeIntakeTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS intake_requests (
      id TEXT PRIMARY KEY, digest TEXT NOT NULL, sku TEXT NOT NULL REFERENCES inventory(sku)
    );
    CREATE TABLE IF NOT EXISTS intake_media (
      id TEXT PRIMARY KEY, sku TEXT NOT NULL REFERENCES inventory(sku),
      kind TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL,
      request_id TEXT NOT NULL REFERENCES intake_requests(id), hash TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS intake_media_sku ON intake_media(sku);
    CREATE TABLE IF NOT EXISTS intake_auto_queue (
      attachment_id TEXT PRIMARY KEY REFERENCES intake_media(id)
    );
    CREATE TABLE IF NOT EXISTS intake_finance (
      attachment_id TEXT PRIMARY KEY REFERENCES intake_media(id),
      status TEXT NOT NULL DEFAULT 'unprocessed', revision INTEGER NOT NULL DEFAULT 1,
      entries TEXT NOT NULL DEFAULT '[]', ai_entries TEXT NOT NULL DEFAULT '[]',
      token TEXT, started_at INTEGER, error TEXT, confirmed_by TEXT, confirmed_at TEXT
    );
  `);
  const columns = db.prepare("PRAGMA table_info(intake_media)").all().map(column => column.name);
  if (!columns.includes("request_id")) {
    // Before appending was supported each SKU had a single intake request.
    db.exec(`ALTER TABLE intake_media ADD COLUMN request_id TEXT REFERENCES intake_requests(id);
      UPDATE intake_media SET request_id=(SELECT id FROM intake_requests WHERE sku=intake_media.sku)`);
  }
  if (!columns.includes("hash")) {
    db.exec("ALTER TABLE intake_media ADD COLUMN hash TEXT");
    const writeHash = db.prepare("UPDATE intake_media SET hash=? WHERE id=?");
    for (const row of db.prepare("SELECT id, bytes FROM intake_media WHERE hash IS NULL").iterate())
      writeHash.run(createHash("sha256").update(row.bytes).digest("hex"), row.id);
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS intake_media_content ON intake_media(sku,hash);
    CREATE INDEX IF NOT EXISTS intake_media_request ON intake_media(request_id)`);
}

function financeEntry(row) {
  const interrupted = row.status === "processing" && !activeExtraction(row);
  return {
    attachmentId: row.attachment_id, status: interrupted ? "failed" : row.status, revision: row.revision,
    entries: JSON.parse(row.entries), aiEntries: JSON.parse(row.ai_entries),
    error: interrupted ? "辨識中斷，請重試或手動核對" : row.error || "",
    confirmedBy: row.confirmed_by, confirmedAt: row.confirmed_at,
  };
}

function activeExtraction(row) {
  return row.status === "processing" && row.started_at > Date.now() - extractionLease;
}

export function intakeStore(db, rawProduct, transaction) {
  const findFinance = db.prepare(`SELECT f.* FROM intake_finance f JOIN intake_media m
    ON m.id=f.attachment_id WHERE m.sku=? AND m.id=?`);
  function requireFinance(sku, id) {
    const row = findFinance.get(sku, id);
    if (!row) throw statusError(404, "找不到這份私人附件");
    return row;
  }

  function createIntake(body, existingSku = null) {
    if (typeof body.requestId !== "string" || !uuid.test(body.requestId)) throw new TypeError("上架請求編號格式有誤");
    const requestId = body.requestId.toLowerCase();
    if (existingSku !== null && (typeof body.sku !== "string" || body.sku.trim().toUpperCase() !== existingSku ||
      !Number.isSafeInteger(body.revision) || body.revision < 1)) throw new TypeError("請重新開啟正確的貨品再補充資料");
    const sku = body.sku === undefined || body.sku === "" ? "L-" + requestId.slice(0, 8).toUpperCase() + requestId.slice(-4).toUpperCase() : body.sku;
    const product = readProduct({
      sku, brand: body.brand, name: body.name, price: body.price ?? "", status: body.status,
      details: body.details ?? "", condition: body.condition ?? "", accessories: body.accessories ?? "", image: "",
    });
    if (typeof body.published !== "boolean") throw new TypeError("請檢查公開狀態");
    if (body.extractFinance !== undefined && typeof body.extractFinance !== "boolean")
      throw new TypeError("請檢查 AI 辨識選項");
    const files = prepareFiles(body.attachments);
    const photos = files.filter(file => file.kind === "product");
    const identity = [
      product, body.published, body.extractFinance === true, files.map(({kind, name, mime, hash}) => [kind, name, mime, hash]),
    ];
    if (existingSku !== null) identity.unshift(existingSku, body.revision);
    const digest = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
    return transaction(() => {
      const existing = db.prepare("SELECT digest,sku FROM intake_requests WHERE id=?").get(requestId);
      if (existing) {
        if (digest !== existing.digest) throw statusError(409, "這個請求已儲存其他上架內容，請重新開啟上架表格");
        const attachmentIds = db.prepare("SELECT id FROM intake_media WHERE request_id=? ORDER BY rowid").all(requestId).map(row => row.id);
        return { item: adminProduct(rawProduct(existing.sku)), created: false, attachmentIds };
      }
      const old = rawProduct(product.sku);
      if (existingSku === null && old) throw statusError(409, "這個 SKU 已存在");
      if (existingSku !== null && !old) throw statusError(404, "找不到這件商品");
      if (old && old.revision !== body.revision) throw statusError(409, "商品已在其他視窗更新，請重新整理");
      const gallerySize = (old ? adminProduct(old).images.length : 0) + photos.length;
      if (body.published && (product.status === "待整理" || !gallerySize))
        throw new TypeError("公開上架前請選擇商品相片及可展示的商品狀態");
      if (old && files.length) {
        const privateFiles = db.prepare("SELECT count(*) AS count FROM intake_media WHERE sku=? AND kind!='product'").get(existingSku).count;
        if (gallerySize > 6 || privateFiles + files.length - photos.length > 8)
          throw new TypeError("每件商品最多 6 張商品相及 8 份私人附件");
        const duplicate = db.prepare("SELECT 1 FROM intake_media WHERE sku=? AND hash=?");
        const cover = old.image?.startsWith("data:image/jpeg;base64,") ? old.image.slice("data:image/jpeg;base64,".length) : null;
        if (files.some(file => duplicate.get(existingSku, file.hash) || (cover && file.bytes.toString("base64") === cover)))
          throw statusError(409, "這件貨品已儲存相同檔案，請移除重複附件");
      }
      const record = { ...old, ...product, image: old?.image || "", published: body.published, revision: (old?.revision || 0) + 1,
        hasIntake: true, photoIds: [...(old?.photoIds || []), ...photos.map(file => file.id)] };
      db.prepare("INSERT INTO inventory(sku,record) VALUES(?,?) ON CONFLICT(sku) DO UPDATE SET record=excluded.record")
        .run(product.sku, JSON.stringify(record));
      db.prepare("INSERT INTO intake_requests(id,digest,sku) VALUES(?,?,?)").run(requestId, digest, product.sku);
      const insert = db.prepare("INSERT INTO intake_media(id,sku,kind,name,mime,bytes,request_id,hash) VALUES(?,?,?,?,?,?,?,?)");
      const track = db.prepare("INSERT INTO intake_finance(attachment_id) VALUES(?)");
      for (const file of files) {
        insert.run(file.id, product.sku, file.kind, file.name, file.mime, file.bytes, requestId, file.hash);
        if (file.kind !== "product") track.run(file.id);
        if (body.extractFinance === true && ["invoice", "chat"].includes(file.kind))
          db.prepare("INSERT INTO intake_auto_queue(attachment_id) VALUES(?)").run(file.id);
      }
      return { item: adminProduct(record), created: true, attachmentIds: files.map(file => file.id) };
    });
  }

  function getIntake(sku) {
    if (!rawProduct(sku)) return null;
    const attachments = db.prepare(`SELECT id,kind,name,mime,length(bytes) AS size FROM intake_media
      WHERE sku=? ORDER BY rowid`).all(sku);
    const finance = db.prepare(`SELECT f.* FROM intake_finance f JOIN intake_media m
      ON m.id=f.attachment_id WHERE m.sku=? ORDER BY m.rowid`).all(sku).map(financeEntry);
    return { attachments, finance };
  }

  function getMedia(sku, id, publicOnly) {
    const item = rawProduct(sku);
    if (!item || (publicOnly && !isPublished(item))) return null;
    if (id === "image" && item.image?.startsWith("data:image/jpeg;base64,"))
      return { mime: "image/jpeg", name: sku + ".jpg", bytes: Buffer.from(item.image.split(",")[1], "base64") };
    if (id === "image" && !item.image) id = item.photoIds?.[0];
    if (!id || (publicOnly && !item.photoIds?.includes(id))) return null;
    const row = db.prepare("SELECT mime,name,kind,bytes FROM intake_media WHERE sku=? AND id=?").get(sku, id);
    if (!row || (publicOnly && row.kind !== "product")) return null;
    return { mime: row.mime, name: publicOnly ? sku + ".jpg" : row.name, bytes: Buffer.from(row.bytes) };
  }

  function startExtraction(sku, id) {
    return transaction(() => {
      const row = requireFinance(sku, id);
      if (activeExtraction(row) || !["unprocessed", "failed", "empty", "processing"].includes(row.status)) return null;
      const token = randomUUID();
      db.prepare("DELETE FROM intake_auto_queue WHERE attachment_id=?").run(id);
      db.prepare(`UPDATE intake_finance SET status='processing',token=?,started_at=?,error=NULL,
        revision=revision+1 WHERE attachment_id=?`).run(token, Date.now(), id);
      return token;
    });
  }

  function finishExtraction(sku, id, token, { status, entries, error }) {
    if (!["review", "empty", "failed"].includes(status) || !Array.isArray(entries)
      || (status === "review") !== (entries.length > 0))
      throw new TypeError("財務識別結果有誤");
    return transaction(() => {
      const row = requireFinance(sku, id);
      if (!activeExtraction(row) || !token || row.token !== token) return false;
      const values = JSON.stringify(entries);
      db.prepare(`UPDATE intake_finance SET status=?,entries=?,ai_entries=?,error=?,token=NULL,
        revision=revision+1 WHERE attachment_id=?`).run(status, values, values, String(error || "").slice(0, 256), id);
      return true;
    });
  }

  function confirmFinance(sku, id, { entries, revision, actor }) {
    if (!Array.isArray(entries) || !entries.length || typeof actor !== "string" || !actor.trim())
      throw new TypeError("請核對財務明細及操作人");
    return transaction(() => {
      const row = requireFinance(sku, id);
      if (activeExtraction(row)) throw statusError(409, "正在辨識這份憑證，請稍後核對");
      const values = JSON.stringify(entries);
      if (row.status === "confirmed" && values === row.entries) return financeEntry(row);
      if (row.status === "confirmed" || row.revision !== revision)
        throw statusError(409, "這份憑證已更新，請重新載入後核對");
      db.prepare("DELETE FROM intake_auto_queue WHERE attachment_id=?").run(id);
      db.prepare(`UPDATE intake_finance SET status='confirmed',entries=?,token=NULL,error=NULL,
        confirmed_by=?,confirmed_at=?,revision=revision+1 WHERE attachment_id=?`)
        .run(values, actor, new Date().toISOString(), id);
      return financeEntry(requireFinance(sku, id));
    });
  }

  function pendingAutoExtractions() {
    return db.prepare(`SELECT m.sku, m.id FROM intake_auto_queue q JOIN intake_media m
      ON m.id=q.attachment_id ORDER BY q.rowid`).all();
  }
  return { createIntake, getIntake, getMedia, pendingAutoExtractions, startExtraction, finishExtraction, confirmFinance };
}
