import { extractIntakeFinance, validateIntakeFinanceEntry } from "./intake-finance.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const previewDir = fileURLToPath(new URL("../output/demo_account", import.meta.url));

function financeConfig(settings) {
  if (process.env.DEMO_INTAKE_PI === "1" && process.env.INVENTORY_DEMO === "1" &&
      process.env.PATROL_DEMO === "1" && process.env.LISTEN_HOST === "127.0.0.1" &&
      process.env.DATA_DIR && path.resolve(process.env.DATA_DIR) === previewDir)
    return { enabled: settings.enabled, demoPi: true };
  const baseURL = process.env.INTAKE_AI_BASE_URL || settings.baseURL;
  // A different provider must supply its own key.
  const apiKey = process.env.INTAKE_AI_API_KEY || (baseURL === settings.baseURL ? settings.apiKey : "");
  return { enabled: settings.enabled, model: process.env.INTAKE_AI_MODEL || settings.model, baseURL, apiKey };
}

const ready = config => Boolean(config.enabled && (config.demoPi || (config.model && config.apiKey)));
const jobs = new Map();
let workers = 0;

async function extract(job) {
  const { inventory, sku, id, config } = job;
  const token = inventory.startExtraction(sku, id);
  if (!token) return;
  let outcome;
  try {
    const media = inventory.getMedia(sku, id, false);
    const { entries } = await extractIntakeFinance({ mimeType: media.mime, bytes: media.bytes }, config);
    outcome = { status: entries.length ? "review" : "empty", entries };
  } catch (error) {
    outcome = { status: "failed", entries: [], error: error.statusCode ? error.message : "辨識未完成，可重試或手動填寫。" };
  }
  inventory.finishExtraction(sku, id, token, outcome);
}

function pump() {
  for (const [key, job] of jobs) {
    if (workers >= 2) return;
    if (job.running) continue;
    workers++;
    job.running = true;
    void extract(job).catch(() => console.error("[intake] 未能保存辨識狀態")).finally(() => {
      workers--;
      jobs.delete(key);
      pump();
    });
  }
}

function enqueue(inventory, sku, id, config) {
  const key = sku + "/" + id;
  if (!jobs.has(key)) jobs.set(key, { inventory, sku, id, config, running: false });
  pump();
}

function details(inventory, sku, config) {
  const record = inventory.getIntake(sku);
  if (!record) return null;
  return { ...record, aiAvailable: ready(config), finance: record.finance.map(row =>
    jobs.has(sku + "/" + row.attachmentId) && !jobs.get(sku + "/" + row.attachmentId).running
      ? { ...row, status: "queued" } : row) };
}

function serveMedia(res, file, isPublic, json) {
  if (!file) return json(res, 404, { error: "找不到附件" });
  const name = encodeURIComponent(file.name || "photo").replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16));
  res.writeHead(200, {
    "Content-Type": file.mime,
    "Content-Length": file.bytes.length,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Content-Disposition": (file.mime === "application/pdf" ? "attachment" : "inline") + (isPublic ? "" : "; filename*=UTF-8''" + name),
  });
  res.end(file.bytes);
}

export function publicInventory(req, res, route, inventory, json) {
  if (req.method !== "GET") return json(res, 405, { error: "不支援此操作" });
  if (route === "/api/catalog") return json(res, 200, { items: inventory.catalog() });
  const match = /^\/api\/catalog\/([A-Z0-9_-]+)\/(?:media\/([\w-]+)|(image))$/.exec(route);
  return serveMedia(res, match && inventory.getMedia(match[1], match[2] || match[3], true), true, json);
}

export async function adminIntake(req, res, route, inventory, settings, json, readBody, actor = "owner") {
  const config = financeConfig(settings);
  const append = /^\/products\/([A-Z0-9_-]+)\/intake$/.exec(route);
  if (req.method === "POST" && (route === "/products/intake" || append)) {
    const body = await readBody(req, 17 * 1024 * 1024);
    const { item, created, attachmentIds } = inventory.createIntake(body, append?.[1]);
    if (body.extractFinance === true && ready(config)) {
      const record = inventory.getIntake(item.sku);
      const pending = new Set(record.finance.filter(row => row.status === "unprocessed").map(row => row.attachmentId));
      for (const attachment of record.attachments)
        if (attachmentIds.includes(attachment.id) && ["invoice", "chat"].includes(attachment.kind) && pending.has(attachment.id))
          enqueue(inventory, item.sku, attachment.id, config);
    }
    return json(res, created && !append ? 201 : 200, { item });
  }
  const match = /^\/products\/([A-Z0-9_-]+)\/(intake|media|finance)(?:\/([\w-]+))?(?:\/(extract|confirm))?$/.exec(route);
  if (!match) return json(res, 404, { error: "找不到資料" });
  const [, sku, resource, id, action] = match;
  if (req.method === "GET" && resource === "media" && id && !action)
    return serveMedia(res, inventory.getMedia(sku, id, false), false, json);
  const record = details(inventory, sku, config);
  if (!record) return json(res, 404, { error: "找不到貨品" });
  if (req.method === "GET" && resource === "intake" && !id) return json(res, 200, record);
  const source = record.finance.find(row => row.attachmentId === id);
  if (req.method !== "POST" || resource !== "finance" || !source) return json(res, 404, { error: "找不到憑證" });
  if (action === "extract") {
    if (!ready(config)) return json(res, 503, { error: "請先設定憑證辨識模型，亦可手動填寫。" });
    enqueue(inventory, sku, id, config);
    return json(res, 202, details(inventory, sku, config));
  }
  if (action === "confirm") {
    const body = await readBody(req, 32 * 1024);
    if (!Array.isArray(body.entries) || !body.entries.length || body.entries.length > 12)
      return json(res, 400, { error: "每份憑證請填寫 1 至 12 項金額" });
    const entries = body.entries.map(entry => validateIntakeFinanceEntry(entry));
    if (new Set(entries.map(entry => JSON.stringify(entry))).size !== entries.length)
      return json(res, 400, { error: "有相同的金額與憑證依據，請移除重複項目或補充各筆依據。" });
    inventory.confirmFinance(sku, id, { entries, revision: body.revision, actor });
    return json(res, 200, details(inventory, sku, config));
  }
  return json(res, 404, { error: "找不到操作" });
}

export function resumeIntakeExtractions(inventory, settings) {
  const config = financeConfig(settings);
  if (ready(config)) {
    for (const { sku, id } of inventory.pendingAutoExtractions()) enqueue(inventory, sku, id, config);
  }
}

export function intakeAiAvailable(settings) {
  return ready(financeConfig(settings));
}
