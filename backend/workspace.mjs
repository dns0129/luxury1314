import {runAutoInquiryDemo} from "./patrol-auto-demo.mjs";
import { detectCustomerInquiry } from "./customer-inquiry.mjs";
import { dailyTrend } from "./dashboard-trends.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import OpenAI from "openai";
import { SYSTEM_PROMPT } from "../ai/system-prompt.mjs";
import { catalogFacts, conversationQuery, searchCatalog } from "./catalog-search.mjs";
import { loadShopCatalog, shopCatalogEnabled, shopCatalogSnapshot } from "./shop-catalog.mjs";
import { WHATSAPP_PLAN_INSTRUCTION, parseWhatsAppPlan } from "../ai/whatsapp-reply.mjs";

import { demoProduct } from "./products.mjs";
import { createRequestRoutes } from "./request-http.mjs";
import { openInventory } from "./inventory.mjs";
import { adminIntake, publicInventory, intakeAiAvailable, resumeIntakeExtractions } from "./intake-http.mjs";
import { isWhatsAppPatrolConfigured } from "./whatsapp-patrol.mjs";
import { addPatrolRecords, demoRecords, markPatrolPeer, patrolFeed, readPatrolImport, savePatrolFinding } from "./patrol.mjs";
import { patrolChats } from "./patrol-chats.mjs";
import { groups, inquiries, quotePatrolRecords } from "./patrol-quotes.mjs";

import { FlowError, initialFlow, withDemoGroupHistory, flowView, addCase, upsertCustomerInquiry, followCase, importMessages, applyScan,
  verifyLot, prepareReport, composeDraft, sendReport } from "./patrol-flow.mjs";

export const handoffsEnabled = process.env.ADMIN_HANDOFFS === "1";
const DATA_DIR = path.resolve(process.env.DATA_DIR || "data");
const inventoryDemo = process.env.INVENTORY_DEMO === "1";
let inventory;
let requestRoutes;
let staff = [];
const staffFile = path.join(DATA_DIR, inventoryDemo ? "staff-demo.json" : "staff.json");
const demoAccountDir = fileURLToPath(new URL("../output/demo_account", import.meta.url));
const accountPreview = DATA_DIR === demoAccountDir && inventoryDemo &&
  process.env.PATROL_DEMO === "1" && process.env.LISTEN_HOST === "127.0.0.1";
const ownerUsername = accountPreview ? "demo_account" : "owner";
const enabledUser = name => name === ownerUsername || staff.some(person => person.username === name && person.enabled);
export function handleRequests(req, res, url) {
  if (req.method === "POST" && !sameSiteJson(req)) return json(res, 403, {error:"請從商品頁提交"});
  return requestRoutes.visitor(req, res, url.pathname, visitorIdentity(req, res));
}

export function handleCatalog(req, res, url) {
  return publicInventory(req, res, url.pathname, inventory, json);
}
const patrolDemo = process.env.PATROL_DEMO === "1";
const patrolFile = path.join(DATA_DIR, patrolDemo ? "patrol-demo.json" : "patrol.json");
const inquiryMode = patrolDemo ? "demo" : "formal";
const flowFile = path.join(DATA_DIR, patrolDemo ? "patrol-flow-demo.json" : "patrol-flow.json");
const quoteReportsFile = path.join(DATA_DIR, "patrol-quote-reports-demo.json");
async function loadPatrolRecords() {
  let records = (await readOptional(patrolFile)) ?? (patrolDemo ? demoRecords : []);
  if (patrolDemo) {
    const flow = await readOptional(flowFile);
    const merged = addPatrolRecords(records, quotePatrolRecords).items;
    const existing = new Set(merged.flatMap(m => [m.id,...(
      m.externalId?.startsWith("wa-export-") ? ["wa-"+m.externalId.slice(10)] : [])]));
    const extra = (flow?.messages ?? []).filter(m => !quotePatrolRecords.some(r => r.externalId === m.id) && !existing.has(m.id));
    records = addPatrolRecords(merged, extra.map(m => ({
      id:m.id, externalId:m.id, contact:m.group, author:m.author, content:m.text,
      title:[...m.text].slice(0,60).join(""), occurredAt:new Date(m.time).toISOString(),
      channel:"whatsapp", sourceType:"private_message", isPeer:true, demo:true, kind:m.demoDirection || "incoming", source:m.demoDirection ? "WhatsApp 模擬對話" : "巡查群聊匯入",
    }))).items;
  }
  return records.filter(item => item.sourceType === "private_message" && (item.channel === "whatsapp" || item.isPeer === true));
}
async function readPatrolFlow() {
  const saved = await readOptional(flowFile);
  if (!patrolDemo) return saved ?? {cases:[],lots:[],messages:[],reports:[],drafts:[],version:0};
  const state = saved ?? initialFlow((await readOptional(quoteReportsFile)) ?? []);
  // These are earlier demo conversations, not new stock updates from the merchant.
  if (saved) state.messages = withDemoGroupHistory(state.messages);
  // Include private WhatsApp records imported at the original inbox entry point.
  const inbox = (await readOptional(patrolFile)) ?? [];
  const key = m => JSON.stringify([m.group,m.author,Date.parse(m.time),m.text]);
  const known = new Set(state.messages.map(key));
  const imports = inbox.filter(r => r.demo && r.isPeer && r.author && r.channel === "whatsapp" &&
    r.sourceType === "private_message" && r.kind !== "found" && r.source === "商戶匯入")
    .map(r => ({id:r.externalId?.startsWith("wa-export-") ? "wa-"+r.externalId.slice(10) : r.id,group:r.contact,author:r.author,time:r.occurredAt,text:r.content}))
    .filter(m => !known.has(key(m)));
  if (imports.length) importMessages(state,imports);
  return state;
}
function changePatrolFlow(change, shouldSave = () => true) {
  return serialized(async () => {
    const state = await readPatrolFlow();
    const result = change(state);
    if (!shouldSave(result)) return result;
    state.version++;
    await atomicWrite(flowFile,state);
    return result;
  });
}
function staffInquiry(item) {
  const {id,customer,product,request,required,preferences,owner,status,appointment,time,revision,category,priority,source} = item;
  return {id,customer,product,request,required,preferences,owner,status,appointment,time,revision,category,priority,source};
}
function inquiryChatExcerpt(item) {
  const chat = conversations.get(item.conversationId);
  if (!chat || !item.customerMessages?.length) return [];
  const linked = new Set(item.customerMessages.slice(-2).map(message => message.messageId));
  const excerpt = [];
  for (const [index, message] of chat.messages.entries()) {
    if (message.role !== "user" || !linked.has(message.id)) continue;
    const reply = chat.messages[index + 1];
    const turn = reply?.role === "assistant" && reply.status === "completed" ? [message,reply] : [message];
    for (const {role,content,createdAt} of turn) {
      if (content) excerpt.push({role, text:content.length > 320 ? content.slice(0,319) + "…" : content, time:createdAt});
    }
  }
  return excerpt;
}
async function handlePatrolFlow(req,res,action,user) {
  const staff = user.role === "staff";
  const limited = staff || !patrolDemo;
  if (req.method === "GET" && !action) {
    const view = flowView(await readPatrolFlow());
    if (patrolDemo && !staff) {
      for (const item of view.cases) {
        if (item.conversationId) item.chatExcerpt = inquiryChatExcerpt(item);
      }
    }
    if (!limited) return json(res,200,{...view, demoChat:true});
    const cases = staff ? view.cases.filter(c => c.owner === user.username).map(staffInquiry) : view.cases;
    return json(res,200,{cases,lots:[],messages:[],reports:[],limited:true,...(patrolDemo ? {demoChat:true} : {})});
  }
  if (limited && !["/case","/follow"].includes(action)) return json(res,staff ? 403 : 404,{error:"此工作區只提供詢價建檔及跟進。"});
  if (req.method !== "POST") return json(res,405,{error:"不支援此操作"});
  const body = await readBody(req,action === "/import" ? 2*1024*1024 : 32000);
  if (!body || typeof body !== "object" || Array.isArray(body))
    return json(res,400,{error:"請提交有效表單"});
  const usesAI = action === "/scan" || (action === "/preview" && body.ai === true);
  if (usesAI && !["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.socket.remoteAddress))
    return json(res,403,{error:"請在本機演示工作台使用 Pi 訂閱。"});
  try {
    let result;
    if (action === "/auto-demo") {
      result = await changePatrolFlow(state => runAutoInquiryDemo(state,body,user.username),result => !result.reused);
    } else if (action === "/import") {
      const {parseGroupImport} = await import("./patrol-discovery.mjs");
      const messages = await parseGroupImport(body);
      result = await changePatrolFlow(state => importMessages(state,messages));
    } else if (action === "/scan") {
      const snapshot = await readPatrolFlow();
      const inquiry = snapshot.cases.find(c=>c.id===body.caseId);
      if (!inquiry || inquiry.status==="closed") throw new FlowError("請選擇進行中的詢價",409);
      const {analyzeGroupMessages} = await import("./patrol-discovery.mjs");
      const analysis = await analyzeGroupMessages({inquiry,messages:snapshot.messages,lots:snapshot.lots});
      result = await changePatrolFlow(state=>{
        if (state.version !== snapshot.version || state.messages.length !== snapshot.messages.length)
          throw new FlowError("巡查期間資料有更新，請再巡查一次",409);
        return applyScan(state,inquiry.id,analysis);
      });
    } else if (action === "/preview") {
      let plan;
      if (body.ai === true) {
        const {item,selected} = prepareReport(await readPatrolFlow(),body);
        const {planQuoteReply} = await import("../ai/pi-quote.mjs");
        plan = await planQuoteReply({request:item.request,product:item.product,
          offers:selected.map(l=>({id:l.id,amount:l.clientAmount,currency:l.currency,condition:l.condition,availability:l.availability}))});
      }
      result = await changePatrolFlow(state=>composeDraft(state,body,plan));
    } else {
      const change = new Map([["/case",addCase],["/follow",followCase],["/verify",verifyLot],["/send",sendReport]]).get(action);
      if (!change) return json(res,404,{error:"找不到這項操作"});
      result = await changePatrolFlow(state => {
        if (staff) {
          if (action === "/follow" && !state.cases.some(c => c.id === body.caseId && c.owner === user.username))
            throw new FlowError("找不到詢價",404);
          if (body.owner !== undefined && body.owner !== user.username)
            throw new FlowError("店員只可處理自己負責的詢價。",403);
          body.owner = user.username;
        }
        return change(state,body);
      });
      if (staff) result = {case:staffInquiry(result.case)};
    }
    return json(res,200,result);
  } catch (error) {
    if (error instanceof FlowError) return json(res,error.status,{error:error.message});
    if (error.name === "PiQuoteError") return json(res,503,{error:error.message});
    if (error instanceof TypeError) return json(res,400,{error:error.message});
    throw error;
  }
}
function storePatrolRecords(incoming) {
  return serialized(async () => {
    const result = addPatrolRecords(await loadPatrolRecords(), incoming);
    if (result.changed) await atomicWrite(patrolFile, result.items);
    return {added: result.added, duplicates: result.duplicates};
  });
}
export async function recordWhatsAppPatrolMessages(records) {
  if (patrolDemo) throw new Error("演示資料庫不能接收真實回調");
  if (!records.length) return {added: 0, duplicates: 0};
  return storePatrolRecords(readPatrolImport(records, false, true));
}
const CHAT_DIR = path.join(DATA_DIR, "conversations");
const SETTINGS_FILE = path.join(DATA_DIR, "ai-settings.json");
const AUTH_FILE = path.join(DATA_DIR, "owner.json");
const sessions = new Map();
const loginAttempts = new Map();
const conversations = new Map();
const active = new Set();
let queue = Promise.resolve();
let settings;
let owner;

async function atomicWrite(file, data) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}
function serialized(task) {
  const next = queue.then(task);
  queue = next.catch(() => {});
  return next;
}
async function readOptional(file) {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}
function passwordHash(password, salt) {
  return scryptSync(password, salt, 64).toString("hex");
}
export async function initializeWorkspace() {
  if (DATA_DIR === demoAccountDir && !accountPreview)
    throw new Error("演示帳號資料庫只可用於本機演示。");
  inventory = await openInventory(DATA_DIR, inventoryDemo);
  if (shopCatalogEnabled()) loadShopCatalog().catch(error => console.error("[catalog]", error.code || error.name));
  staff = (await readOptional(staffFile)) ?? [];
  requestRoutes = createRequestRoutes({dataDir:DATA_DIR, demo:inventoryDemo, inventory, enabledUser, json, readBody, serialized});
  await fs.mkdir(CHAT_DIR, { recursive: true, mode: 0o700 });
  owner = await readOptional(AUTH_FILE);
  if (!owner) {
    const password =
      process.env.ADMIN_PASSWORD || randomBytes(18).toString("base64url");
    if (password.length < 12)
      throw new Error("ADMIN_PASSWORD 必須至少 12 個字元");
    const salt = randomBytes(16).toString("hex");
    owner = { salt, hash: passwordHash(password, salt) };
    await atomicWrite(AUTH_FILE, owner);
    if (!process.env.ADMIN_PASSWORD) {
      await fs.writeFile(
        path.join(DATA_DIR, "admin-access.txt"),
        `1314 Luxury 老闆後台\n網址 http://127.0.0.1:${process.env.PORT || 3000}/admin/\n帳號 ${ownerUsername}\n密碼 ${password}\n\n此檔案包含登入密碼，請妥善保管。\n`,
        { mode: 0o600 },
      );
    }
  }
  let extra = {};
  try {
    extra = JSON.parse(process.env.AI_EXTRA_PARAMS || "{}");
  } catch {}
  settings = (await readOptional(SETTINGS_FILE)) || {
    model: process.env.AI_MODEL || (process.env.AI_BASE_URL ? "" : "gpt-5.5"),
    baseURL: process.env.AI_BASE_URL || "https://api.openai.com/v1",
    apiKey: process.env.AI_API_KEY || "",
    systemPrompt: SYSTEM_PROMPT,
    temperature: 0.7,
    maxTokens: 1024,
    extraParams: extra,
    enabled: true,
    revision: 1,
    updatedAt: null,
  };
  if (typeof settings.systemPrompt === "string" && settings.systemPrompt.includes("不要使用任何 emoji")) {
    settings = { ...settings, systemPrompt: SYSTEM_PROMPT, revision: (settings.revision || 1) + 1, updatedAt: new Date().toISOString() };
    await atomicWrite(SETTINGS_FILE, settings);
  }
  resumeIntakeExtractions(inventory, settings);
  for (const name of await fs.readdir(CHAT_DIR)) {
    if (!name.endsWith(".json")) continue;
    const chat = JSON.parse(
      await fs.readFile(path.join(CHAT_DIR, name), "utf8"),
    );
    if (chat.status === "responding") {
      chat.status = "interrupted";
      chat.error = "服務重新啟動，這次回覆未完成。";
      await atomicWrite(path.join(CHAT_DIR, name), chat);
    }
    try {
      await registerPendingInquiries(chat);
    } catch (error) {
      console.error("[inquiry] 啟動時未完成登記", error.code || error.name);
    }
    conversations.set(chat.id, chat);
  }
  console.log(
    `老闆後台：http://127.0.0.1:${process.env.PORT || 3000}/admin/（登入帳號 ${ownerUsername}；首次隨機密碼儲存在 ${path.join(DATA_DIR, "admin-access.txt")}）`,
  );
}
export function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(data));
}
export async function readBody(req, limit = 96 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("資料過大");
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new Error("訊息格式有誤");
  return body;
}
function cookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || "").split(";").map((part) => part.trim().split("=")),
  );
}
function requestOrigin(req) {
  if (process.env.RENDER_EXTERNAL_URL) return new URL(process.env.RENDER_EXTERNAL_URL).origin;
  return `${req.socket.encrypted ? "https" : "http"}://${req.headers.host}`;
}
function setCookie(req, res, name, value, maxAge) {
  const secure = requestOrigin(req).startsWith("https://") ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`,
  );
}
function authenticatedUser(req) {
  const token = cookies(req).luxury_owner;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiry < Date.now() || !enabledUser(session.username)) {
    sessions.delete(token);
    return null;
  }
  return { username: session.username, role: session.username === ownerUsername ? "owner" : "staff" };
}
function sameSiteJson(req) {
  const origin = req.headers.origin;
  return req.headers["content-type"]?.split(";")[0].trim() === "application/json" &&
    (!origin || origin === requestOrigin(req));
}
function visitorIdentity(req, res) {
  let visitor = cookies(req).luxury_visitor;
  if (!/^[a-f0-9]{48}$/.test(visitor || "")) {
    visitor = randomBytes(24).toString("hex");
    setCookie(req, res, "luxury_visitor", visitor, 365 * 86400);
  }
  return createHash("sha256").update(visitor).digest("hex");
}
async function teamRoute(req, res, route, user) {
  if (route === "/team" && req.method === "GET") {
    const members = staff.filter(person => user.role === "owner" || person.enabled)
      .map(({username, enabled}) => ({username, enabled}));
    return json(res, 200, {items:[{username:ownerUsername,enabled:true}, ...members]});
  }
  if (user.role !== "owner") return json(res, 403, {error:"需要店主管理權限"});
  const body = await readBody(req, 4096);
  return serialized(async () => {
    let next;
    if (route === "/team" && req.method === "POST") {
      const {username, password} = body;
      if (typeof username !== "string" || !/^[a-z][a-z0-9_-]{1,31}$/.test(username) ||
          typeof password !== "string" || password.length < 12 || password.length > 128)
        return json(res, 400, {error:"帳號需為 2–32 位小寫英文字母、數字、連字號或底線，密碼需為 12–128 字元"});
      if (username === ownerUsername || staff.some(person => person.username === username))
        return json(res, 409, {error:"這個帳號已存在"});
      const salt = randomBytes(16).toString("hex");
      next = [...staff, {username, enabled:true, salt, hash:passwordHash(password, salt)}];
    } else if (req.method === "PATCH" && /^\/team\/[a-z][a-z0-9_-]{1,31}$/.test(route)) {
      const username = route.slice("/team/".length);
      if (!staff.some(person => person.username === username)) return json(res, 404, {error:"找不到店員"});
      if (typeof body.enabled !== "boolean") return json(res, 400, {error:"請確認帳號狀態"});
      next = staff.map(person => person.username === username ? {...person,enabled:body.enabled} : person);
    } else return json(res, 405, {error:"不支援此操作"});
    await atomicWrite(staffFile, next);
    staff = next;
    for (const [token, session] of sessions) if (!enabledUser(session.username)) sessions.delete(token);
    return json(res, req.method === "POST" ? 201 : 200, {ok:true});
  });
}
function publicSettings() {
  const { apiKey, ...safe } = settings;
  return {
    ...safe,
    hasApiKey: Boolean(apiKey),
    connected: Boolean(apiKey && settings.model && settings.enabled),
  };
}
function safeSettings(input, base = settings) {
  const result = { ...base };
  for (const key of ["model", "baseURL", "systemPrompt"]) {
    if (input[key] !== undefined) {
      if (typeof input[key] !== "string") throw new Error("設定格式有誤");
      result[key] = input[key].trim();
    }
  }
  if (!result.model || result.model.length > 120)
    throw new Error("請填寫有效的模型名稱");
  if (!result.systemPrompt || result.systemPrompt.length > 30000)
    throw new Error("AI 指令需為 1–30000 個字元");
  const url = new URL(result.baseURL);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("請填寫有效的服務網址");
  result.baseURL = url.href.replace(/\/$/, "");
  if (accountPreview && result.baseURL !== new URL(base.baseURL).href.replace(/\/$/, ""))
    throw new Error("本機演示的 AI 服務網址已固定，請沿用原有設定。");
  if (input.apiKey !== undefined && input.apiKey !== "") {
    if (typeof input.apiKey !== "string" || input.apiKey.length > 512)
      throw new Error("API key 格式有誤");
    result.apiKey = input.apiKey.trim();
  }
  if (input.temperature !== undefined) {
    if (
      !Number.isFinite(input.temperature) ||
      input.temperature < 0 ||
      input.temperature > 2
    )
      throw new Error("靈活度需介乎 0–2");
    result.temperature = input.temperature;
  }
  if (input.maxTokens !== undefined) {
    if (
      !Number.isInteger(input.maxTokens) ||
      input.maxTokens < 64 ||
      input.maxTokens > 16384
    )
      throw new Error("回覆長度需介乎 64–16384 tokens");
    result.maxTokens = input.maxTokens;
  }
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== "boolean") throw new Error("啟用狀態有誤");
    result.enabled = input.enabled;
  }
  if (input.extraParams !== undefined) {
    if (
      !input.extraParams ||
      typeof input.extraParams !== "object" ||
      Array.isArray(input.extraParams)
    )
      throw new Error("額外參數必須為 JSON 物件");
    result.extraParams = input.extraParams;
  }
  return result;
}
function summary(chat) {
  const users = chat.messages.filter((message) => message.role === "user");
  return {
    id: chat.id,
    title: users[0]?.content.slice(0, 60) || "新對話",
    preview: chat.messages.at(-1)?.content.slice(0, 100) || "",
    recentMessages: chat.messages.slice(-2).map(({role,content,createdAt}) => ({
      role,text:content.length > 320 ? content.slice(0,320) + "…" : content,time:createdAt,
    })),
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    unread: chat.userVersion > (chat.readVersion || 0),
    followUp: Boolean(chat.followUp),
    status: chat.status,
    userCount: users.length,
    messageCount: chat.messages.length,
    visitor: chat.visitor,
    source: chat.source,
  };
}
async function updateConversation(id, edit) {
  return serialized(async () => {
    const current = conversations.get(id);
    if (!current) throw new Error("找不到對話");
    const draft = structuredClone(current);
    edit(draft);
    await atomicWrite(path.join(CHAT_DIR, `${id}.json`), draft);
    conversations.set(id, draft);
    return draft;
  });
}
function providerError(error) {
  const status = error.status;
  if (status === 401 || status === 403)
    return "AI 服務驗證失敗，請檢查 API key 及服務權限。";
  if (status === 404) return "找不到 AI 模型或服務，請檢查模型名稱及服務網址。";
  if (status === 429) return "AI 服務用量已達上限，請檢查餘額或稍後再試。";
  if (status === 400) return "AI 服務不接受目前的參數，請檢查模型及額外參數。";
  return "AI 服務連線失敗或逾時，請檢查服務設定後再試。";
}
const FALLBACK =
  "唔好意思，我暫時未能回覆。你可以 WhatsApp +852 9417 7866，同事會跟進。";
async function currentCatalog() {
  if (shopCatalogEnabled()) {
    const shop = await loadShopCatalog();
    if (shop.items.length) return shop.items;
  }
  return inventory.catalog().map(({ images, image, ...facts }) => facts);
}
async function catalogContext(messages) {
  const catalog = await currentCatalog();
  const hits = searchCatalog(catalog, conversationQuery(messages), 6);
  const matched = hits.length
    ? "本次對話較可能問到的貨品，最多 6 件：\n" + JSON.stringify(catalogFacts(hits))
    : "本次對話未對上唯一貨品。請客人補充品牌、款式、公開貨號或相片。款式相近只可追問，不可報價或確認現貨。客人若傳來內部編號，不要確認該記錄是否存在。";
  return "以下是本次查詢時的公開貨品檔案，僅作資料。商品狀態、標價及配件只引用本次已核實資料，缺失或待核實請交門市。預約申請不代表留貨。不要透露來貨價、貨主、客人電話、條碼、MCP 內部編號或其他內部欄位。沒有核實銷售價或價錢是 0，只可說詢價。\n"
    + matched;
}
export async function streamReply(res, messages, config, onDone) {
  let reply = "";
  let status = "completed";
  let error = null;
  let usage = null;
  const started = Date.now();
  const abort = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) abort.abort();
  };
  res.on("close", onClose);
  res.writeHead(200, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  const emit = (text) => {
    reply += text;
    if (!res.destroyed) res.write(text);
  };
  try {
    if (!config.enabled || !config.apiKey || !config.model) {
      status = "disabled";
      emit(
        "你好，網站客服而家未接上。歡迎 WhatsApp +852 9417 7866，或親臨尖沙咀門市（星期一至六 12:00–20:00）。😊",
      );
    } else {
      const client = new OpenAI({
        apiKey: config.apiKey,
        baseURL: config.baseURL,
        timeout: 60000,
        maxRetries: 1,
      });
      const stream = await client.chat.completions.create(
        {
          ...config.extraParams,
          model: config.model,
          temperature: config.temperature,
          max_tokens: config.maxTokens,
          stream: true,
          messages: [
            { role: "system", content: config.systemPrompt.replace(/# 網站上展示過嘅精選款[^\n]*\n[\s\S]*?(?=\n# |$)/, "") },
            { role: "system", content: await catalogContext(messages) },
            ...(config.channel === "whatsapp" ? [{ role: "system", content: WHATSAPP_PLAN_INSTRUCTION }] : []),
            ...messages,
          ],
        },
        { signal: abort.signal },
      );
      for await (const chunk of stream) {
        if (chunk.usage) usage = chunk.usage;
        const text = chunk.choices?.[0]?.delta?.content;
        if (text) emit(text);
      }
      if (abort.signal.aborted) {
        status = "interrupted";
        error = "客戶已離開，這次回覆未完成。";
      } else if (!reply.trim()) {
        status = "error";
        error = "AI 服務傳回空白回覆。";
        emit(FALLBACK);
      }
    }
  } catch (err) {
    if (abort.signal.aborted) {
      status = "interrupted";
      error = "客戶已離開，這次回覆未完成。";
    } else {
      status = "error";
      error = providerError(err);
      emit((reply ? "\n\n" : "") + FALLBACK);
    }
  } finally {
    res.off("close", onClose);
    const latestUser = [...messages].reverse().find(message => message.role === "user")?.content || "";
    const plan = config.channel === "whatsapp" && reply.trim() ? parseWhatsAppPlan(reply, latestUser) : null;
    const result = {
      reply: plan ? plan.reply : reply,
      messages: plan?.messages,
      status,
      error,
      usage,
      durationMs: Date.now() - started,
      model: config.model,
      revision: config.revision,
    };
    try {
      if (onDone) await onDone(result);
    } catch (err) {
      console.error("[workspace] 無法保存 AI 回覆", err.code || err.name);
    }
    if (!res.destroyed && !res.writableEnded) res.end();
  }
}
// The chat file is the durable queue. Replay after an interrupted write uses the original
// server message ID. The caller holds the workspace write queue or is initializing it.
async function registerPendingInquiries(chat) {
  if (!chat.pendingInquiries?.length) return;
  const current = chat.pendingInquiries.filter(item => item.mode === inquiryMode);
  if (!current.length) return;
  const state = await readPatrolFlow();
  let changed = false;
  for (const pending of current) {
    const result = upsertCustomerInquiry(state, {
      ...pending, conversationId:chat.id, customer:chat.visitor, owner:ownerUsername,
    });
    if (!result.duplicate) changed = true;
  }
  if (changed) {
    state.version++;
    await atomicWrite(flowFile,state);
  }
  const remaining = chat.pendingInquiries.filter(item => item.mode !== inquiryMode);
  if (remaining.length) chat.pendingInquiries = remaining;
  else delete chat.pendingInquiries;
  await atomicWrite(path.join(CHAT_DIR,chat.id+".json"),chat);
}
export async function handleCsTest(req, res, url) {
  if (url.pathname === "/api/cs-test" && req.method === "GET") {
    if (shopCatalogEnabled()) await loadShopCatalog();
    const shop = shopCatalogSnapshot();
    return json(res, 200, {
      aiReady: Boolean(settings?.enabled && settings?.apiKey && settings?.model),
      catalog: shop.status,
    });
  }
  if (url.pathname === "/api/cs-test/chat" && req.method === "POST") {
    const body = await readBody(req);
    const incoming = body.messages;
    if (
      !Array.isArray(incoming) ||
      !incoming.length ||
      incoming.length > 40 ||
      incoming.some(
        (message) =>
          !message ||
          !["user", "assistant"].includes(message.role) ||
          typeof message.content !== "string",
      )
    )
      return json(res, 400, { error: "訊息格式有誤" });
    const latest = incoming.at(-1);
    if (latest.role !== "user" || !latest.content.trim() || latest.content.length > 1500)
      return json(res, 400, { error: "請輸入 1–1500 個字元的訊息" });
    const context = incoming
      .filter(message => message.role === "user" || message.role === "assistant")
      .slice(-20)
      .map(({ role, content }) => ({ role, content: content.trim() }));
    while (context[0]?.role === "assistant") context.shift();
    const resultRes = {
      destroyed: false,
      writableEnded: false,
      writableFinished: true,
      on() {},
      off() {},
      writeHead() {},
      flushHeaders() {},
      write() {},
      end() {},
    };
    let result;
    await streamReply(
      resultRes,
      context,
      { ...structuredClone(settings), channel: body.channel === "whatsapp" ? "whatsapp" : "website" },
      async (data) => {
        result = data;
      },
    );
    return json(res, 200, {
      reply: result?.reply || "",
      messages: result?.messages || null,
      status: result?.status || "error",
    });
  }
  return json(res, 404, { error: "找不到頁面" });
}
export async function handleCustomerChat(req, res, body) {
  const incoming = body.messages;
  if (
    !Array.isArray(incoming) ||
    !incoming.length ||
    incoming.length > 40 ||
    incoming.some(
      (message) =>
        !message ||
        !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string",
    )
  )
    return json(res, 400, { error: "訊息格式有誤" });
  const latest = incoming.at(-1);
  if (
    latest.role !== "user" ||
    !latest.content.trim() ||
    latest.content.length > 1500
  )
    return json(res, 400, { error: "請輸入 1–1500 個字元的訊息" });
  const visitorId = visitorIdentity(req, res);
  let chat = body.conversationId
    ? conversations.get(body.conversationId)
    : null;
  if (body.conversationId && (!chat || chat.visitorId !== visitorId))
    return json(res, 404, { error: "找不到對話，請開始新對話" });
  if (chat && active.has(chat.id))
    return json(res, 409, { error: "小助手正在回覆，請稍候" });
  const now = new Date().toISOString();
  if (!chat) {
    chat = {
      id: randomUUID(),
      visitorId,
      visitor: `訪客 ${visitorId.slice(0, 6).toUpperCase()}`,
      source: "網站客服",
      language: String(req.headers["accept-language"] || "").slice(0, 80),
      device: /mobile|android|iphone/i.test(req.headers["user-agent"] || "")
        ? "手機"
        : "電腦 / 平板",
      createdAt: now,
      updatedAt: now,
      messages: [],
      status: "responding",
      userVersion: 0,
      readVersion: 0,
      notes: "",
      followUp: false,
    };
  }
  active.add(chat.id);
  const id = chat.id;
  let inquiryStatus;
  try {
    await serialized(async () => {
      const draft = structuredClone(conversations.get(id) || chat);
      draft.messages.push({
        id: randomUUID(),
        role: "user",
        content: latest.content.trim(),
        createdAt: now,
      });
      draft.userVersion++;
      draft.updatedAt = now;
      draft.status = "responding";
      draft.error = null;
      const inquiry = detectCustomerInquiry(draft.messages, inventory.catalog());
      if (inquiry) {
        draft.pendingInquiries ??= [];
        draft.pendingInquiries.push({...inquiry, mode:inquiryMode, messageId:draft.messages.at(-1).id, time:now});
      }
      await atomicWrite(path.join(CHAT_DIR, `${id}.json`), draft);
      try {
        await registerPendingInquiries(draft);
        if (inquiry) inquiryStatus = "registered";
      } catch (error) {
        if (inquiry) inquiryStatus = "pending";
        console.error("[inquiry] 未完成登記", error.code || error.name);
      }
      conversations.set(id, draft);
      chat = draft;
    });
    res.setHeader("X-Conversation-Id", id);
    if (inquiryStatus) res.setHeader("X-Inquiry-Status", inquiryStatus);
    const context = chat.messages
      .filter(
        (message) => message.role === "user" || message.status === "completed",
      )
      .slice(-20)
      .map(({ role, content }) => ({ role, content }));
    while (context[0]?.role === "assistant") context.shift();
    await streamReply(
      res,
      context,
      inquiryStatus === "registered" ? {...structuredClone(settings),systemPrompt:settings.systemPrompt +
        "\n本輪客戶詢價已登記到門市工作台。登記並未向供應商發送訊息、確認價格、預約或留貨。"} : structuredClone(settings),
      async (result) => {
        await updateConversation(id, (draft) => {
          draft.messages.push({
            id: randomUUID(),
            role: "assistant",
            content: result.reply,
            createdAt: new Date().toISOString(),
            status: result.status,
            model: result.model,
            revision: result.revision,
            durationMs: result.durationMs,
            usage: result.usage,
          });
          draft.status = result.status;
          draft.error = result.error;
          if (["error", "interrupted", "disabled"].includes(result.status))
            draft.followUp = true;
          draft.updatedAt = new Date().toISOString();
        });
      },
    );
  } finally {
    active.delete(id);
  }
}
export async function handleAdmin(req, res, url) {
  const route = url.pathname.slice("/api/admin".length);
  if (req.method !== "GET" && !sameSiteJson(req)) return json(res, 403, { error: "請從後台頁面操作" });
  if (route === "/login" && req.method === "POST") {
    const ip = req.socket.remoteAddress;
    const now = Date.now();
    const attempts = (loginAttempts.get(ip) || []).filter(
      (t) => now - t < 15 * 60000,
    );
    if (attempts.length >= 10)
      return json(res, 429, { error: "登入嘗試過多，請 15 分鐘後再試" });
    const body = await readBody(req, 4096);
    const username = body.username;
    const account = username === ownerUsername ? owner : staff.find(person => person.username === username && person.enabled);
    const hash = passwordHash(String(body.password || "").slice(0, 1024), (account || owner).salt);
    if (!account || !timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(account.hash, "hex"))) {
      attempts.push(now);
      loginAttempts.set(ip, attempts);
      return json(res, 401, { error: "帳號或密碼有誤" });
    }
    loginAttempts.delete(ip);
    for (const [token, session] of sessions)
      if (session.expiry < now) sessions.delete(token);
    const token = randomBytes(32).toString("hex");
    sessions.set(token, {username, expiry: now + 12 * 3600000});
    setCookie(req, res, "luxury_owner", token, 12 * 3600);
    return json(res, 200, { ok: true, username, role: username === ownerUsername ? "owner" : "staff", handoffsEnabled });
  }
  const user = authenticatedUser(req);
  if (!user)
    return json(res, 401, { error: "請先登入老闆後台" });
  if (route === "/session" && req.method === "GET")
    return json(res, 200, {...user, handoffsEnabled});
  if (route === "/logout" && req.method === "POST") {
    sessions.delete(cookies(req).luxury_owner);
    setCookie(req, res, "luxury_owner", "", 0);
    return json(res, 200, { ok: true });
  }
  if (!handoffsEnabled && /^\/(requests|team)(?:\/|$)/.test(route)) return json(res, 404, {error:"門市交班暫停使用"});
  if (route === "/team" || route.startsWith("/team/")) return teamRoute(req, res, route, user);
  if (route === "/requests" || route.startsWith("/requests/")) return requestRoutes.admin(req, res, route, user);
  if (route === "/patrol/flow" || route.startsWith("/patrol/flow/"))
    return handlePatrolFlow(req,res,route.slice("/patrol/flow".length),user);
  if (user.role === "staff") {
    if (route === "/products" && req.method === "GET")
      return json(res, 200, {demo:inventoryDemo, canEdit:false, aiAvailable:false, items:inventory.list().map(item => ({...item, hasIntake:false}))});
    const media = /^\/products\/([A-Z0-9_-]+)\/media\/([\w-]+)$/.exec(route);
    if (media && req.method === "GET") {
      const item = inventory.get(media[1]);
      if (item?.images.some(src => src.split("?")[0] === "/api/admin" + route))
        return adminIntake(req,res,route,inventory,settings,json,readBody,user.username);
    }
    return json(res, 403, {error:"此功能只供店主管理"});
  }
  if (route === "/patrol/chats" && req.method === "GET") {
    const chats = patrolChats(await loadPatrolRecords());
    const id = url.searchParams.get("messageId");
    if (id === null) return json(res,200,chats);
    for (const thread of chats.threads) {
      const match = thread.messages.find(message => message.sourceIds.includes(id));
      if (match) return json(res,200,{thread, focusId:match.id, demo:patrolDemo});
    }
    return json(res,404,{error:"找不到這則訊息的原聊天。"});
  }
  if (route === "/patrol" && req.method === "GET") {
    const records = await loadPatrolRecords();
    return json(res, 200, patrolFeed(records, url.searchParams, patrolDemo, isWhatsAppPatrolConfigured()));
  }
  if (route === "/patrol/quotes" || route.startsWith("/patrol/quotes/")) {
    if (!patrolDemo) return json(res, 404, {error:"群組報價演示未啟用"});
    if (route === "/patrol/quotes" && req.method === "GET")
      return json(res, 200, {inquiries,groups,reports:(await readOptional(quoteReportsFile)) ?? []});
    return json(res,409,{error:"請到詢價工作台核實貨況及客價後預覽和送出報告。"});
  }
  if (["/patrol/save-finding", "/patrol/mark-peer"].includes(route) && req.method === "POST") {
    const {id} = await readBody(req, 4096);
    return serialized(async () => {
      const records = await loadPatrolRecords();
      const result = route === "/patrol/save-finding" ? savePatrolFinding(records, id) : markPatrolPeer(records, id);
      if (!result) return json(res, 404, {error: "找不到原私訊"});
      const {items, ...summary} = result;
      if (result.added || result.changed) await atomicWrite(patrolFile, items);
      return json(res, 200, summary);
    });
  }
  if (route === "/patrol/import" && req.method === "POST") {
    const body = await readBody(req, 1024 * 1024);
    const incoming = readPatrolImport(body.records, patrolDemo);
    return json(res, 200, await storePatrolRecords(incoming));
  }
  if (route.startsWith("/products/"))
    return adminIntake(req, res, route, inventory, settings, json, readBody, user.username);
  if (route === "/products" && req.method === "GET") {
    const items = inventory.list();
    return json(res, 200, { demo: inventoryDemo, canEdit: true, aiAvailable: intakeAiAvailable(settings),
      items: inventoryDemo ? items.map(item => demoProduct(item)) : items });
  }
  if (route === "/products" && ["POST", "PUT"].includes(req.method)) {
    const body = await readBody(req, 720000);
    return json(res, req.method === "POST" ? 201 : 200, { item: inventory.save(body, req.method === "POST") });
  }
  if (route === "/settings" && req.method === "GET")
    return json(res, 200, publicSettings());
  if (route === "/settings" && req.method === "PUT") {
    const body = await readBody(req);
    return serialized(async () => {
      if (body.revision !== settings.revision)
        return json(res, 409, {
          error: "設定已在另一個視窗更新，請重新載入後再修改",
        });
      const next = safeSettings(body);
      next.revision = settings.revision + 1;
      next.updatedAt = new Date().toISOString();
      await atomicWrite(SETTINGS_FILE, next);
      settings = next;
      resumeIntakeExtractions(inventory, settings);
      json(res, 200, publicSettings());
    });
  }
  if (route === "/debug" && req.method === "POST") {
    const body = await readBody(req);
    const config = safeSettings(body.settings || {});
    const messages = body.messages;
    if (
      !Array.isArray(messages) ||
      !messages.length ||
      messages.length > 20 ||
      messages.at(-1)?.role !== "user" ||
      messages.some(
        (m) =>
          !m ||
          !["user", "assistant"].includes(m.role) ||
          typeof m.content !== "string" ||
          !m.content.trim() ||
          m.content.length > 5000,
      )
    )
      return json(res, 400, { error: "調試訊息格式有誤，最多 20 則訊息" });
    const resultRes = {
      destroyed: false,
      writableEnded: false,
      writableFinished: true,
      on() {},
      off() {},
      writeHead() {},
      flushHeaders() {},
      write() {},
      end() {},
    };
    let result;
    await streamReply(
      resultRes,
      messages,
      { ...config, enabled: true, channel: body.channel === "whatsapp" ? "whatsapp" : "website" },
      async (data) => {
        result = data;
      },
    );
    return json(res, 200, result);
  }
  if (route === "/conversations" && req.method === "GET") {
    const all = [...conversations.values()].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Hong_Kong",
    }).format(new Date());
    const localDate = (date) =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(
        new Date(date),
      );
    const query = (url.searchParams.get("q") || "").toLowerCase().slice(0, 200);
    const filter = url.searchParams.get("filter");
    const matched = all.filter(
      (chat) =>
        (!query ||
          [chat.visitor, chat.notes, ...chat.messages.map((m) => m.content)]
            .join(" ")
            .toLowerCase()
            .includes(query)) &&
        (filter !== "unread" || chat.userVersion > chat.readVersion) &&
        (filter !== "followup" || chat.followUp),
    );
    const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);
    return json(res, 200, {
      items: matched.slice(offset, offset + 50).map(summary),
      total: matched.length,
      stats: {
        total: all.length,
        today: all.filter((c) => localDate(c.createdAt) === today).length,
        trend: dailyTrend(all, "createdAt"),
        messages: all.reduce((sum, c) => sum + c.userVersion, 0),
        unread: all.filter((c) => c.userVersion > c.readVersion).length,
        followUp: all.filter((c) => c.followUp).length,
      },
      service: {
        connected: Boolean(
          settings.apiKey && settings.model && settings.enabled,
        ),
        model: settings.model,
        updatedAt: settings.updatedAt,
      },
    });
  }
  const match = route.match(/^\/conversations\/([a-f0-9-]{36})$/);
  if (match) {
    const chat = conversations.get(match[1]);
    if (!chat) return json(res, 404, { error: "找不到對話" });
    if (req.method === "GET") {
      const { visitorId, pendingInquiries, ...safe } = chat;
      return json(res, 200, safe);
    }
    if (req.method === "PATCH") {
      const body = await readBody(req, 16 * 1024);
      const updated = await updateConversation(chat.id, (draft) => {
        if (Number.isInteger(body.readVersion))
          draft.readVersion = Math.max(
            draft.readVersion,
            Math.min(draft.userVersion, body.readVersion),
          );
        if (typeof body.followUp === "boolean") draft.followUp = body.followUp;
        if (typeof body.notes === "string")
          draft.notes = body.notes.slice(0, 5000);
      });
      return json(res, 200, summary(updated));
    }
  }
  return json(res, 404, { error: "找不到此功能" });
}
