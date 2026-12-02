import { createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { access, link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import { initialFlow } from "../backend/patrol-flow.mjs";
import { demoRecords } from "../backend/patrol.mjs";
import { gunzipSync } from "node:zlib";

const dir = process.env.DATA_DIR;
if (!dir || !path.isAbsolute(dir)) throw Error("DATA_DIR must be an absolute path");
await mkdir(dir, { recursive: true, mode: 0o700 });

const seed = name => readFile(new URL("../deploy/seed/" + name, import.meta.url));

async function exists(file) {
  try { await access(file); return true; }
  catch (error) { if (error.code === "ENOENT") return false; throw error; }
}

async function install(file, bytes, replace = false) {
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, bytes, { flag: "wx", mode: 0o600 });
    if (replace) await rename(temp, file);
    else await link(temp, file);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  } finally {
    await rm(temp, { force: true });
  }
}

async function initializeDemo() {
  const complete = path.join(dir, ".demo-seed-v2");
  if (await exists(complete)) return;

  const previous = {
    "products-demo.sqlite": "c63a6c92d8af7361fdeaf2a672d5bef3f344c49e1aa4410bea4f5ec9b3c84064",
    "service-cases-demo.sqlite": "3a286cec3082b8443639bbefbdf8109f41c70ad60875cc42915c0c23129996ec",
  };
  for (const [name, pristineHash] of Object.entries(previous)) {
    const file = path.join(dir, name);
    const present = await exists(file);
    if (present) {
      if (await exists(file + "-wal") || await exists(file + "-journal")) continue;
      const hash = createHash("sha256").update(await readFile(file)).digest("hex");
      if (hash !== pristineHash) continue;
    }
    await install(file, gunzipSync(await seed(name + ".gz")), present);
  }

  for (const name of ["patrol-demo.json", "patrol-flow-demo.json"]) {
    await install(path.join(dir, name), await seed(name));
  }
  const chats = path.join(dir, "conversations");
  await mkdir(chats, { recursive: true, mode: 0o700 });
  for (const chat of JSON.parse(await seed("conversations.json"))) {
    chat.visitorId = randomBytes(32).toString("hex");
    await install(path.join(chats, chat.id + ".json"), JSON.stringify(chat));
  }

  const staffFile = path.join(dir, "staff-demo.json");
  if (!(await exists(staffFile))) {
    const staff = [];
    for (const username of ["demo_morning", "demo_evening"]) {
      const loginFile = path.join(dir, username + ".local");
      await install(loginFile, randomBytes(24).toString("base64url"));
      const salt = randomBytes(16).toString("hex");
      const hash = scryptSync(await readFile(loginFile), salt, 64).toString("hex");
      staff.push({ username, enabled: true, salt, hash });
    }
    await install(staffFile, JSON.stringify(staff));
  }
  await install(complete, "2\n");
}

// The first Render snapshot used different internal IDs for the same demo items.
// Match receipts by their original content and keep existing live URLs and edits.
async function migrateDatabase(name, migrate) {
  const reference = path.join(dir, "." + randomUUID() + ".sqlite");
  await writeFile(reference, gunzipSync(await seed(name + ".gz")), { mode: 0o600 });
  const db = new DatabaseSync(path.join(dir, name));
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON");
    db.prepare("ATTACH DATABASE ? AS fixture").run(reference);
    db.exec("BEGIN IMMEDIATE");
    migrate(db);
    db.exec("COMMIT");
  } finally {
    db.close();
    await rm(reference, { force: true });
  }
}

function updateInventory(db) {
  const vision = "DEMO-VISION-01";
  if (!db.prepare("SELECT 1 FROM inventory WHERE sku=?").get(vision)) {
    for (const table of ["inventory", "intake_requests", "intake_media"]) {
      db.prepare(`INSERT INTO ${table} SELECT * FROM fixture.${table} WHERE sku=?`).run(vision);
    }
    db.prepare(`INSERT INTO intake_finance SELECT * FROM fixture.intake_finance
      WHERE attachment_id IN (SELECT id FROM fixture.intake_media WHERE sku=?)`).run(vision);
  }
  const rows = db.prepare(`SELECT old.id, f.* FROM intake_media old
    JOIN fixture.intake_media src ON old.sku=src.sku AND old.name=src.name AND old.hash=src.hash
    JOIN fixture.intake_finance f ON f.attachment_id=src.id
    WHERE old.sku IN ('DEMO-0001','DEMO-0002','DEMO-0003','DEMO-0004') AND old.kind='invoice'`).all();
  const update = db.prepare(`UPDATE intake_finance SET status=?, revision=?, entries=?, ai_entries=?,
    started_at=?, confirmed_by=?, confirmed_at=? WHERE attachment_id=? AND status='unprocessed'
    AND revision=1 AND entries='[]' AND ai_entries='[]' AND token IS NULL AND started_at IS NULL
    AND error IS NULL AND confirmed_by IS NULL AND confirmed_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM intake_auto_queue WHERE attachment_id=?)`);
  for (const r of rows) update.run(r.status,r.revision,r.entries,r.ai_entries,r.started_at,
    r.confirmed_by,r.confirmed_at,r.id,r.id);
}

function mergeRecords(current, baseline, desired) {
  const records = new Map(current.map(row => [row.id, row]));
  const defaults = new Map(baseline.map(row => [row.id, row]));
  for (const row of desired) {
    if (!records.has(row.id) || isDeepStrictEqual(records.get(row.id), defaults.get(row.id))) {
      records.set(row.id, row);
    }
  }
  return [...records.values()];
}

async function migrateInitializedDemo() {
  const marker = path.join(dir, ".demo-seed-v3");
  if (await exists(marker)) return;
  await migrateDatabase("products-demo.sqlite", updateInventory);
  await migrateDatabase("service-cases-demo.sqlite", db => {
    db.exec(`INSERT INTO service_cases SELECT * FROM fixture.service_cases src
      WHERE src.request_id='demo-e2e-birkin-01' AND NOT EXISTS
      (SELECT 1 FROM service_cases live WHERE live.id=src.id OR live.request_id=src.request_id)`);
  });
  const inboxFile = path.join(dir, "patrol-demo.json");
  const inbox = JSON.parse(await readFile(inboxFile));
  const merged = mergeRecords(inbox, demoRecords, JSON.parse(await seed("patrol-demo.json")));
  if (!isDeepStrictEqual(inbox, merged)) await install(inboxFile, JSON.stringify(merged), true);

  const flowFile = path.join(dir, "patrol-flow-demo.json");
  const flow = JSON.parse(await readFile(flowFile));
  const baseline = initialFlow();
  const desired = JSON.parse(await seed("patrol-flow-demo.json"));
  const updated = { ...flow };
  for (const key of ["cases", "lots", "messages", "reports", "drafts"]) {
    updated[key] = mergeRecords(flow[key], baseline[key], desired[key]);
  }
  if (!isDeepStrictEqual(flow, updated)) {
    updated.version = Math.max(flow.version + 1, desired.version);
    await install(flowFile, JSON.stringify(updated), true);
  }
  await install(marker, "3\n");
}

if (process.env.PATROL_DEMO === "1" && process.env.INVENTORY_DEMO === "1") {
  await initializeDemo();
  await migrateInitializedDemo();
}
await import("../server.mjs");
