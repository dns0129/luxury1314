import {createHash, randomUUID} from "node:crypto";
import {groups, inquiries} from "./patrol-quotes.mjs";

const now = () => new Date().toISOString();
const caseStates = ["waiting", "review", "sent", "booked", "closed"];
const caseCategories = ["inquiry", "received", "purchase_invite"];
const casePriorities = ["normal", "high", "urgent"];
const requestLimit = 2400;
const stockStates = ["pending", "available", "held", "sold"];
const currencies = ["HKD", "USD", "CNY", "EUR", "GBP", "SGD", "JPY"];

export class FlowError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
function check(ok, message, status) {
  if (!ok) throw new FlowError(message, status);
}
function field(value, name, max = 600, required = false) {
  check(value === undefined || value === null || typeof value === "string", name + "格式無效");
  const text = (value ?? "").trim();
  check(text.length <= max && (!required || text.length > 0), "請填寫有效的" + name);
  return text;
}
function money(value, currency) {
  if (value === "" || value == null) return null;
  const decimals = currency === "JPY" ? 0 : 2;
  check(typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 9999999999 &&
    Number(value.toFixed(decimals)) === value, "請填寫符合該幣別的正數金額");
  return value;
}
function lookup(records, id, name) {
  const item = records.find(item => item.id === id);
  check(item, "找不到" + name, 404);
  return item;
}
function newLot(values) {
  return {id: randomUUID(), product: "", sourceIds: [], tradeAmount: null, currency: null,
    priceType: "unknown", clientAmount: null, pricedCaseId: null, status: "pending", condition: "",
    availability: "", evidence: "", photoNotes: "", verificationSource: "peer", verifiedAt: null,
    revision: 1, duplicateOf: null, duplicateConfirmed: false, suspectedDuplicateOf: null, stockRef: "", caseIds: [], history: [], ...values};
}
function anchorAvailability(text, time) {
  const days = (offset) => new Date(Date.parse(time) + (8 + offset * 24) * 3600000).toISOString().slice(0,10);
  return text.replace(/(?:今日|今天|明日|明天|聽日|听日|後日|后天|今早|今晚|明早|明晚|聽朝|听朝)/g, word => {
    const offset = /^(?:後|后)/.test(word) ? 2 : /^(?:明|聽|听)/.test(word) ? 1 : 0;
    return days(offset) + (/[早朝]$/.test(word) ? "早上" : /晚$/.test(word) ? "晚上" : "");
  });
}
export function withDemoGroupHistory(messages) {
  const known = new Set(messages.map(m => m.id));
  const history = [...messages];
  for (const group of groups) {
    for (const {id,author,time,text} of group.messages) {
      if (!known.has(id)) history.push({id,group:group.name,author,time,text});
    }
  }
  return history;
}
export function initialFlow(legacy = []) {
  const rules = {
    "kelly-black": ["黑色、銀扣、25 號", "盒、塵袋，可比較成色和睇袋時間"],
    "chanel-flap": ["黑色金扣、中號", "荔枝皮、四角磨損情況"],
    "picotin-18": ["金棕色、18 號", "送禮、齊盒優先"],
  };
  const cases = inquiries.map(i => ({...i, required: rules[i.id][0], preferences: rules[i.id][1],
    source: "legacy", category: "inquiry", priority: "normal", owner: "門市經理", status: i.id === "picotin-18" ? "waiting" : "review",
    notice: "", appointment: "", revision: 1}));
  const messages = withDemoGroupHistory([]);
  const lots = groups.flatMap(g => g.messages.filter(m => m.offer).map(m => {
    const {inquiryId, amount, condition, availability} = m.offer;
    return newLot({id: m.id, product: cases.find(c => c.id === inquiryId).product,
      caseIds:[inquiryId], sourceIds:[m.id], tradeAmount:amount, currency:"HKD", condition, availability:anchorAvailability(availability,m.time)});
  }));
  const reports = legacy.map(({id,inquiryId,customer,text,sentAt}) => ({id,caseId:inquiryId,customer,text,sentAt,legacy:true}));
  return {cases,lots,messages,reports,drafts:[],version:0};
}
function caseClassification(item) {
  return {category:item.category ?? "inquiry", priority:item.priority ?? "normal", source:item.source ?? "legacy"};
}
export function flowView({cases,lots,messages,reports}) {
  return {cases:cases.map(item => ({...item,...caseClassification(item)})), lots,messages,reports};
}
function option(value, choices, error) {
  check(choices.includes(value), error);
  return value;
}
function createCase(body, source, category, priority) {
  return {id:randomUUID(), customer:field(body.customer,"客戶名稱",80,true), product:field(body.product,"款式",160,true),
    request:field(body.request,"詢價原文",requestLimit,true), required:field(body.required,"必要條件"),
    preferences:field(body.preferences,"偏好"), owner:field(body.owner,"負責人",80,true), source,
    category:option(category,caseCategories,"詢價分類無效"), priority:option(priority,casePriorities,"優先級無效"),
    status:"waiting", notice:"", appointment:"", time:now(), revision:1};
}
export function addCase(state, body) {
  check(body.source === undefined || body.source === "manual","手動建立的詢價不可更改來源");
  const item = createCase(body, "manual", body.category === undefined ? "inquiry" : body.category,
    body.priority === undefined ? "normal" : body.priority);
  state.cases.push(item);
  return {case:item};
}

// Keep full customer messages in the case. The compact request goes to the scanner
// and quote writer, so retain both the original need and the latest follow-up there.
function updatedRequest(item, latest) {
  const combined = item.request + "\n\n" + latest;
  if (combined.length <= requestLimit) return combined;
  const separator = "\n…\n";
  const first = item.customerMessages[0].request;
  const firstLength = Math.min(first.length, Math.max(Math.floor(requestLimit / 2), requestLimit - separator.length - latest.length));
  const tailLength = requestLimit - firstLength - separator.length;
  const opening = first.slice(0, firstLength).replace(/[\uD800-\uDBFF]$/, "");
  const ending = combined.slice(-tailLength).replace(/^[\uDC00-\uDFFF]/, "");
  return opening + separator + ending;
}

export function upsertCustomerInquiry(state, body) {
  const conversationId = field(body.conversationId,"客戶對話編號",160,true);
  const messageId = field(body.messageId,"客戶訊息編號",160,true);
  const linked = state.cases.filter(item => item.conversationId === conversationId);
  const seen = linked.find(item => item.customerMessages?.some(message => message.messageId === messageId));
  if (seen) return {case:seen,created:false,duplicate:true};

  // A customer's comparison can name many catalog SKUs in one message.
  const normalized = field(body.productKey,"款式識別",Infinity,true).normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim();
  const productKey = normalized.length <= 200 ? normalized : "sha256:" + createHash("sha256").update(normalized).digest("hex");
  const priority = option(body.priority === undefined ? "normal" : body.priority,casePriorities,"優先級無效");
  const request = field(body.request,"詢價原文",requestLimit,true);
  const time = body.time === undefined ? now() : field(body.time,"客戶訊息時間",40,true);
  check(Number.isFinite(Date.parse(time)), "客戶訊息時間無效");
  const message = {messageId,request,time};
  const item = linked.find(item => item.status !== "closed" && item.productKey === productKey);
  if (item) {
    item.request = updatedRequest(item, request);
    item.customerMessages.push(message);
    if (!item.priorityManuallySet && casePriorities.indexOf(priority) > casePriorities.indexOf(item.priority)) {
      item.priority = priority;
    }
    item.revision++;
    return {case:item,created:false,duplicate:false};
  }
  const names = field(body.product,"款式",Infinity,true);
  const product = names.length <= 160 ? names : names.slice(0,159).replace(/[\uD800-\uDBFF]$/, "") + "…";
  const created = createCase({...body, product, owner:body.owner ?? "門市經理"}, "ai", "received", priority);
  Object.assign(created,{conversationId,productKey,time,customerMessages:[message]});
  state.cases.push(created);
  return {case:created,created:true,duplicate:false};
}

export function followCase(state, body) {
  const item = lookup(state.cases, body.caseId, "詢價");
  check(body.revision === item.revision,"詢價已更新，請重新載入",409);
  const previous = caseClassification(item);
  check(body.source === undefined || body.source === previous.source,"不可更改詢價來源");
  const category = option(body.category === undefined ? previous.category : body.category,caseCategories,"詢價分類無效");
  const priority = option(body.priority === undefined ? previous.priority : body.priority,casePriorities,"優先級無效");
  const owner = field(body.owner === undefined ? item.owner : body.owner,"負責人",80,true);
  const status = option(body.status === undefined ? item.status : body.status,caseStates,"跟進狀態無效");
  const appointment = field(body.appointment === undefined ? item.appointment : body.appointment,"約看安排",400);
  if (status === "booked") check(appointment,"請填寫約看時間及安排");
  if (appointment) {
    const iso = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.exec(appointment);
    const instant = Date.parse(appointment);
    check(iso && Number.isFinite(instant) && new Date(iso[1]+"T00:00Z").toISOString().slice(0,10)===iso[1],
      "請填寫有效約看日期和時間");
    if (status === "booked" && (item.status !== "booked" || appointment !== item.appointment))
      check(instant > Date.now(), "請選擇未來的約看時間");
  }
  if (status === "sent") check(state.reports.some(r => r.caseId === item.id),"這宗詢價尚未送出報告");
  if (item.status === "closed" && status !== "closed" && item.conversationId && item.productKey) {
    check(!state.cases.some(other => other.id !== item.id && other.status !== "closed" &&
      other.conversationId === item.conversationId && other.productKey === item.productKey),
      "同一客戶對話及款式已有進行中的詢價",409);
  }
  Object.assign(item,{owner,status,appointment,category,priority,source:previous.source,revision:item.revision+1});
  if (previous.source === "ai" && body.priority !== undefined) item.priorityManuallySet = true;
  if (item.status === "closed") item.notice = "";
  return {case:item};
}
function invalidate(lot, reason, nextStatus) {
  lot.history.push({at:now(),reason,revision:lot.revision,status:lot.status,tradeAmount:lot.tradeAmount,
    currency:lot.currency,clientAmount:lot.clientAmount,pricedCaseId:lot.pricedCaseId});
  lot.revision++;
  lot.clientAmount = null;
  lot.pricedCaseId = null;
  lot.verifiedAt = null;
  lot.status = nextStatus || (lot.status === "available" ? "pending" : lot.status);
}
function sourceTime(lot, state) {
  return Math.max(0, ...state.messages.filter(m => lot.sourceIds.includes(m.id)).map(m => Date.parse(m.time)));
}
function sameStock(state, lot) {
  const ids = new Set([lot.id]), pending = [lot];
  while (pending.length) {
    const current = pending.pop();
    for (const other of state.lots) {
      if (!ids.has(other.id) && (other.id === current.duplicateOf || other.duplicateOf === current.id)) {
        ids.add(other.id);
        pending.push(other);
      }
    }
  }
  return state.lots.filter(other=>ids.has(other.id));
}
function guardPublicFields(state, lot, values) {
  const text = values.join(" ").normalize("NFKC");
  const sensitive = state.messages.flatMap(m=>[m.group,m.author]).filter(v=>v && v.length>1);
  const internal = /(?:同行價|行家價|拿貨價|成本價|底價|批發價|入貨價|原報|trade price|(?:HKD|USD|CNY|RMB|EUR|GBP|SGD|JPY|HK\$|US\$|港幣|人民幣|港元|[$¥￥])\s*[\d.,]+|[\d.,]+\s*(?:港元|港幣|美元|人民幣|元正|萬蚊|蚊)|https?:\/\/|wa\.me\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<![\d-])(?:[+]?(?:852|853)[ -]?)?[2-9]\d{3}[ -]?\d{4}(?![\d-])|[+]?(?:86[ -]?)?1[3-9]\d{9})/i;
  const containsCost = lot.tradeAmount >= 100 && String(lot.tradeAmount) !== String(lot.clientAmount) &&
    (text.replaceAll(",","").match(/\d+(?:\.\d+)?/g) || []).some(token=>Number(token)===lot.tradeAmount);
  check(!internal.test(text) && !containsCost && !sensitive.some(name=>text.toLowerCase().includes(name.normalize("NFKC").toLowerCase())),
    "對客欄位含價格、來源或聯絡資料，請移至內部核貨備註。");
}
const routineChat = /^(?:(?:大家)?(?:早晨|早上好|午安|晚安|你好|多謝|謝謝|谢谢|thank you)|(?:你哋|你們|你们)?(?:今日|今天)?(?:幾點|几点|幾時|何時|何时)(?:開門|开门|開舖|關門|打烊|營業)|營業時間(?:係幾點)?)\s*[。.,，?？!！~～]*$/i;
const changeWords = /(?:改價|改价|調價|降價|加價|更正|更新|已[售賣卖走出訂订預预留]|售出|走咗|賣咗|卖了|留貨|留货|留咗|取消|撤回|售罄|冇貨|無貨|無盒|不齊|唔齊|sold|held|reserved|on hold|price change)/i;
const quoteWords = /HK\$|HKD|RMB|CNY|USD|港幣|港币|港元|萬元|万港|行家價|同行價|報價|現貨|到貨|有貨|可約|可報/i;

function mayMatch(item,text) {
  if (!quoteWords.test(text) || /(?:已售|售罄|sold out|已走)/i.test(text)) return false;
  const normalized = text.normalize("NFKC").toLowerCase();
  const name = item.product.normalize("NFKC").toLowerCase();
  const terms = (name.match(/[a-z0-9]+/g) || []).filter(t=>
    !["herm","s","hermes","chanel","louis","vuitton","dior","medium","mini","the"].includes(t));
  if (terms.length ? !terms.every(t=>new RegExp("(?<![a-z0-9])"+t+"(?![a-z0-9])","i").test(normalized)) :
      !normalized.includes(name)) return false;
  const query = item.required + " " + item.product;
  const hard = ["黑色","金棕色","金扣","銀扣","银扣","荔枝皮","奶茶色"].filter(word=>query.includes(word));
  return hard.every(word=>normalized.includes(word) ||
    (word==="黑色" && /黑銀|黑金|黑银/.test(normalized)) ||
    (word==="金扣" && /黑金/.test(normalized)) ||
    (/銀扣|银扣/.test(word) && /黑銀|黑银|銀扣|银扣/.test(normalized)));
}
export function importMessages(state, incoming) {
  const known = new Set(state.messages.map(m => m.id));
  const added = incoming.filter(m => !known.has(m.id));
  if (added.length) {
    const invalidateIds = new Set();
    for (const lot of state.lots) {
      const sources = state.messages.filter(m => lot.sourceIds.includes(m.id));
      const latest = sourceTime(lot,state);
      const groupUpdate = added.some(m => Date.parse(m.time) >= latest && sources.some(s => s.group === m.group) && (
        (lot.stockRef && m.text.toUpperCase().includes(lot.stockRef.toUpperCase())) ||
        changeWords.test(m.text) || (sources.some(s=>s.author===m.author) && !routineChat.test(m.text.trim()))));
      if (groupUpdate) for (const linked of sameStock(state,lot)) invalidateIds.add(linked.id);
    }
    for (const id of invalidateIds) invalidate(lookup(state.lots,id,"貨源"),"原群或同貨來源有較新的交易訊息，待重核");
    state.messages.push(...added);
    for (const item of state.cases.filter(c => c.status === "waiting")) {
      const relevant = added.filter(m=>mayMatch(item,m.text));
      if (!relevant.length) continue;
      item.notice = item.owner + "：有可能配對的新貨待巡查（" + [...new Set(relevant.map(m => m.group))].join("、") + "）";
      item.revision++;
    }
  }
  return {added:added.length,duplicates:incoming.length-added.length};
}
function updateCaseMatch(item,lot) {
  if (!lot.caseIds.includes(item.id)) lot.caseIds.push(item.id);
}
export function applyScan(state, caseId, {suggestions,model}) {
  const item = lookup(state.cases,caseId,"詢價");
  check(item.status !== "closed","這宗詢價已結束，請先重新開啟",409);
  let added = 0, updated = 0;
  const matched = new Set();
  const ordered = [...suggestions].sort((a,b) =>
    Date.parse(lookup(state.messages,a.sourceId,"來源").time) - Date.parse(lookup(state.messages,b.sourceId,"來源").time));
  for (const suggestion of ordered) {
    const message = lookup(state.messages,suggestion.sourceId,"來源");
    const existing = state.lots.find(l => l.sourceIds.includes(message.id));
    if (existing) {
      updateCaseMatch(item,existing);
      matched.add(existing.id);
      continue;
    }
    let lot = state.lots.find(l => l.id === suggestion.lotId || l.sourceIds.includes(suggestion.relatedSourceId));
    if (suggestion.kind === "update" && !lot) continue;
    // Two fresh offers from one trader may describe distinct bags, even at the same price.
    if (suggestion.kind === "offer" && lot &&
        !(lot.stockRef && suggestion.stockRef && lot.stockRef.toUpperCase() === suggestion.stockRef.toUpperCase())) lot = null;
    const newest = !lot || Date.parse(message.time) >= sourceTime(lot,state);
    if (!lot) {
      lot = newLot({product:suggestion.product || item.product});
      state.lots.push(lot);
      added++;
    } else {
      updated++;
      if (newest) invalidate(lot,"群聊更新：" + message.id);
    }
    if (newest) {
      if (suggestion.kind === "update" && suggestion.tradeAmount == null && /改價|改价|更新價|調價|降價|加價|新價|實收|實放/.test(message.text)) {
        lot.tradeAmount = null;
        lot.currency = null;
        lot.priceType = "unknown";
      }
      if (suggestion.tradeAmount != null) {
        lot.tradeAmount = suggestion.tradeAmount;
        lot.currency = suggestion.currency || null;
      }
      if (suggestion.priceType && suggestion.priceType !== "unknown") lot.priceType = suggestion.priceType;
      for (const k of ["condition","availability","evidence","stockRef"])
        if (suggestion[k]) lot[k] = suggestion[k];
      if (["sold","held"].includes(suggestion.status)) lot.status = suggestion.status;
      if (lot.status === "sold" || lot.status === "held") {
        for (const other of sameStock(state,lot).filter(l=>l.id!==lot.id))
          invalidate(other,"關聯貨源有留貨或已售消息，待重核");
      }
      const other = state.lots.find(l => l.id !== lot.id && (l.id === suggestion.duplicateOf ||
        (lot.stockRef && l.stockRef === lot.stockRef)));
      if (other && !lot.duplicateOf) lot.suspectedDuplicateOf = other.id;
    }
    lot.sourceIds.push(message.id);
    updateCaseMatch(item,lot);
    matched.add(lot.id);
  }
  const eligible = state.lots.filter(l => matched.has(l.id) && !["held","sold"].includes(l.status));
  item.notice = eligible.length ? "巡查找到 " + eligible.length + " 件候選貨源，請核對原文。" :
    "暫無可跟進的匹配貨源。";
  if (item.status === "waiting" && eligible.length) item.status = "review";
  item.revision++;
  return {added,updated,matched:matched.size,model};
}
export function verifyLot(state, body) {
  const item = lookup(state.cases,body.caseId,"詢價"), lot = lookup(state.lots,body.lotId,"貨源");
  check(item.status !== "closed" && lot.caseIds.includes(item.id),"貨源未配對至這宗進行中的詢價",409);
  check(lot.revision === body.revision,"貨源資料已更新，請重新核對",409);
  const status = body.status;
  check(stockStates.includes(status),"請選擇貨況");
  const product = field(body.product ?? lot.product,"款式",180,true);
  const currency = field(body.currency,"幣別",3).toUpperCase() || null;
  check(!currency || currencies.includes(currency),"不支援此幣別");
  const tradeAmount = money(body.tradeAmount,currency), clientAmount = money(body.clientAmount,currency);
  const priceType = body.priceType || "unknown";
  check(["trade","retail","unknown"].includes(priceType),"請選擇報價性質");
  const condition = field(body.condition,"對客成色及配件",900);
  const availability = anchorAvailability(field(body.availability,"對客約看安排",600),now());
  const evidence = field(body.evidence,"內部核查備註",1500);
  const photoNotes = field(body.photoNotes,"實拍備註",500);
  const verificationSource = body.verificationSource || "peer";
  check(["store","peer"].includes(verificationSource),"請選擇成色資料來源");
  const reference = field(body.duplicateOf ?? lot.duplicateOf ?? lot.suspectedDuplicateOf,"疑似同貨",100) || null;
  const confirmed = body.duplicateConfirmed ?? Boolean(lot.duplicateOf && reference === lot.duplicateOf);
  check(typeof confirmed === "boolean","請核對同貨標記");
  const duplicateOf = confirmed ? reference : null, suspectedDuplicateOf = confirmed ? null : reference;
  if (reference) {
    const ref = lookup(state.lots,reference,"疑似同貨");
    check(ref.id !== lot.id && !ref.duplicateOf,"請選擇獨立貨源作為同貨參照");
  }
  if (status === "available") {
    check(!reference,"請先核實疑似同貨，再獨立報客");
    check(currency && tradeAmount && clientAmount && priceType !== "unknown","請分別確認幣別、同行原價、報價性質及客價");
    check(condition && availability,"請填寫已核對的對客成色及約看資料");
    check(!sameStock(state,{...lot,duplicateOf}).some(other=>other.id!==lot.id && ["sold","held"].includes(other.status)),
      "已確認的同貨參照目前已留或已售，請先核實",409);
    guardPublicFields(state,{...lot,tradeAmount,clientAmount},[product,condition,availability,photoNotes]);
  }
  invalidate(lot,"店員核貨：" + item.owner,status);
  Object.assign(lot,{product,tradeAmount,currency,priceType,condition,availability,evidence,photoNotes,verificationSource,
    duplicateOf,duplicateConfirmed:Boolean(duplicateOf),suspectedDuplicateOf,verifiedAt:now(),clientAmount:status==="available"?clientAmount:null,pricedCaseId:status==="available"?item.id:null});
  if (status === "held" || status === "sold") {
    for (const other of sameStock(state,lot).filter(l=>l.id!==lot.id))
      invalidate(other,"關聯貨源已留或已售，請核實");
  }
  return {lot};
}
export function prepareReport(state,body) {
  const item = lookup(state.cases, body.caseId, "詢價");
  check(item.status !== "closed","詢價已結束，請先重新開啟",409);
  check(Array.isArray(body.lots) && body.lots.length > 0 && body.lots.length <= 20,"請選擇 1 至 20 件已核貨源");
  const ids = new Set();
  const selected = body.lots.map(ref => {
    const lot = lookup(state.lots,ref?.id,"貨源");
    check(!ids.has(lot.id),"同一件貨源只能報價一次");
    ids.add(lot.id);
    check(lot.caseIds.includes(item.id) && lot.pricedCaseId === item.id && lot.status === "available" &&
      lot.verifiedAt && lot.clientAmount > 0 && !lot.duplicateOf && !lot.suspectedDuplicateOf && lot.revision === ref.revision,
      "貨況或價格已變動，請重新核對本客戶的客價",409);
    guardPublicFields(state,lot,[item.product,lot.product,lot.condition,lot.availability,lot.photoNotes]);
    return lot;
  });
  return {item,selected};
}
export function composeDraft(state,body,plan) {
  const {item,selected} = prepareReport(state,body);
  const order = plan?.order || selected.map(l => ({id:l.id,focus:"amount"}));
  const choices = order.map(({id,focus},index) => {
    const lot = selected.find(l => l.id === id);
    const fields = {
      amount:"客價｜" + (lot.currency === "HKD" ? "HK$" : lot.currency + " ") +
        lot.clientAmount.toLocaleString("en-US",{maximumFractionDigits:2}),
      condition:(lot.verificationSource === "store" ? "門市已查驗" : "據同行描述") + "｜" + lot.condition,
      availability:"看貨安排｜" + lot.availability,
    };
    const lines = [fields[focus], ...Object.entries(fields).filter(([k])=>k!==focus).map(([,v])=>v)];
    if (lot.photoNotes) lines.push("實拍｜" + lot.photoNotes);
    return "選擇 " + (index+1) + " · " + lot.product + "\n" + lines.join("\n");
  });
  const text = [item.customer+"你好，關於你查詢的 "+item.product+"，門市已確認以下報價。",...choices,
    "你想先睇邊個？可以話我哋知你方便的時間。"].join("\n\n");
  const draft = {id:randomUUID(),caseId:item.id,customer:item.customer,lots:body.lots.map(({id,revision})=>({id,revision})),
    text,model:plan?.model || null,createdAt:now()};
  state.drafts.push(draft);
  if (state.drafts.length>200) state.drafts.shift();
  return {draft};
}
export function sendReport(state,body) {
  const previous = state.reports.find(r=>r.id===body.draftId && !r.legacy);
  if (previous) {
    check(previous.caseId === body.caseId,"草稿與客戶不符",409);
    return {report:previous,added:false};
  }
  const draft = lookup(state.drafts,body.draftId,"草稿");
  check(draft.caseId === body.caseId,"草稿與客戶不符",409);
  const {item} = prepareReport(state,draft);
  const report = {...draft,sentAt:now()};
  state.reports.push(report);
  state.drafts = state.drafts.filter(d=>d.id!==draft.id);
  if (item.status !== "booked") item.status = "sent";
  item.notice = "已送到模擬客戶收件箱，等待客戶回覆。";
  item.revision++;
  return {report,added:true};
}
