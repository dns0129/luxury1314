import path from "node:path";
import { mkdir } from "node:fs/promises";
import { closeSync, openSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { adminProduct, readProduct, sampleProducts, publicProduct } from "./products.mjs";
import { initializeIntakeTables, intakeStore, statusError } from "./intake-store.mjs";

export async function openInventory(dataDir, demo) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const name = demo ? "products-demo" : "products";
  const filename = path.join(dataDir, name + ".sqlite");
  closeSync(openSync(filename, "a", 0o600));
  const db = new DatabaseSync(filename);
  db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");

  function transaction(task) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = task();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  try {
    transaction(() => {
      const version = db.prepare("PRAGMA user_version").get().user_version;
      if (version > 3) throw Error("商品資料庫版本較新，需要更新後台");
      db.exec("CREATE TABLE IF NOT EXISTS inventory(sku TEXT PRIMARY KEY, record TEXT NOT NULL)");
      if (version === 0) {
        let old;
        try {
          old = JSON.parse(readFileSync(path.join(dataDir, name + ".json"), "utf8"));
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          old = demo ? sampleProducts : [];
        }
        const insert = db.prepare("INSERT INTO inventory(sku,record) VALUES(?,?)");
        for (const row of old) {
          if (!row.sku || !Number.isInteger(row.revision)) throw Error("舊商品資料需要核對");
          insert.run(row.sku, JSON.stringify({ ...row, published: row.published === true && row.status !== "待整理" }));
        }
      }
      initializeIntakeTables(db);
      db.exec("PRAGMA user_version=3");
    });
  } catch (error) {
    db.close();
    throw error;
  }

  const find = db.prepare("SELECT record FROM inventory WHERE sku=?");
  function rawProduct(sku) {
    const row = find.get(sku);
    return row ? JSON.parse(row.record) : null;
  }
  function listRecords() {
    return db.prepare("SELECT record FROM inventory ORDER BY rowid").all().map(row => JSON.parse(row.record));
  }
  function save(body, create) {
    if (body.published !== undefined && typeof body.published !== "boolean") throw new TypeError("請檢查公開狀態");
    return transaction(() => {
      const old = typeof body.sku === "string" ? rawProduct(body.sku.trim().toUpperCase()) : null;
      if (create && old) throw statusError(409, "這個 SKU 已存在");
      if (old && old.revision !== body.revision) throw statusError(409, "商品已在其他視窗更新，請重新整理");
      // The editor posts the authenticated preview URL when the user keeps the cover.
      const keepCover = old && body.image === adminProduct(old).image;
      const validated = readProduct(keepCover ? { ...body, image: old.image } : body);
      if (!create && !old) throw statusError(404, "找不到這件商品");
      const published = validated.status !== "待整理" && (body.published ?? old?.published ?? false);
      const item = { ...old, ...validated, published, revision: (old?.revision || 0) + 1 };
      if (!keepCover && old?.photoIds?.length && !old.image) item.photoIds = old.photoIds.slice(1);
      if (published && item.hasIntake && !adminProduct(item).images.length)
        throw new TypeError("公開上架前請先補充商品相片");
      db.prepare("INSERT INTO inventory(sku,record) VALUES(?,?) ON CONFLICT(sku) DO UPDATE SET record=excluded.record")
        .run(item.sku, JSON.stringify(item));
      return adminProduct(item);
    });
  }
  return {
    get(sku) { const item = rawProduct(sku); return item ? adminProduct(item) : null; },
    list: () => listRecords().map(adminProduct), save,
    catalog: () => listRecords().map(item => publicProduct(item)).filter(Boolean),
    ...intakeStore(db, rawProduct, transaction), close: () => db.close(),
  };
}
