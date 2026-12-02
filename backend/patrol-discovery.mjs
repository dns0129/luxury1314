import { createHash } from "node:crypto";
import { parseWhatsApp } from "../public/admin/patrol/whatsapp-export.js";
import { discoverQuoteEvents } from "../ai/pi-quote.mjs";

export function parseGroupImport({group, text, order = "dmy", timezone = "+08:00"} = {}) {
  if (typeof group !== "string" || !group.trim() || group.trim().length > 100)
    throw new TypeError("請填寫群組名稱（最多 100 字）。");
  if (typeof text !== "string" || Buffer.byteLength(text) > 1024 * 1024)
    throw new TypeError("每次可匯入 1 MB 以內的 WhatsApp 文字。");
  if (!["dmy", "mdy", "ymd"].includes(order) || typeof timezone !== "string")
    throw new TypeError("請選擇原檔使用的日期次序及時區。");
  let parsed;
  try {
    parsed = parseWhatsApp(text, order, timezone);
  } catch (error) {
    throw new TypeError(error.message);
  }
  if (parsed.rows.length > 1000) throw new TypeError("每次最多匯入 1,000 則訊息。");
  const name = group.trim();
  const copies = new Map();
  return parsed.rows.map(({author, occurredAt, content}) => {
    if (!content || content.length > 14000) throw new TypeError("個別訊息須有正文，且不能超過 14,000 字。");
    const key = JSON.stringify([name, author, occurredAt, content]);
    const n = copies.get(key) || 0;
    copies.set(key, n + 1);
    const digest = createHash("sha256").update(JSON.stringify([key, n])).digest("hex");
    return {id: "wa-" + digest, group: name, author, time: occurredAt, text: content};
  });
}

const numPattern = "(?:[1-9]\\d{0,2}(?:,\\d{3})+|[1-9]\\d*|0)(?:\\.\\d{1,2})?";
const currencyPattern = "(HK\\$|HKD|港幣|港币|港元|CNY|RMB|人民幣|人民币|US\\$|USD|美元)";
const unitPattern = "(萬|万|千|[kKwW])?";
const prefixed = new RegExp("^" + currencyPattern + "\\s*(" + numPattern + ")\\s*" + unitPattern + "$", "i");
const suffixed = new RegExp("^(" + numPattern + ")\\s*" + unitPattern + "\\s*" + currencyPattern + "$", "i");

// An unlabelled “13.8” is retained in source evidence and left for the buyer to confirm.
export function readQuotedMoney(quote) {
  const empty = {tradeAmount: null, currency: null};
  if (typeof quote !== "string") return empty;
  const text = quote.trim();
  const prefix = prefixed.exec(text), suffix = suffixed.exec(text);
  if (!prefix && !suffix) return empty;
  const [label, raw, unit] = prefix ? prefix.slice(1) : [suffix[3], suffix[1], suffix[2]];
  const currency = /^(?:HK\$|HKD|港)/i.test(label) ? "HKD" : /^(?:USD|US\$|美)/i.test(label) ? "USD" : "CNY";
  const multiplier = /^(?:萬|万|w)$/i.test(unit || "") ? 10000 : /^(?:千|k)$/i.test(unit || "") ? 1000 : 1;
  const [whole, decimals = ""] = raw.replaceAll(",", "").split(".");
  const cents = BigInt(whole + decimals.padEnd(2, "0")) * BigInt(multiplier);
  if (cents <= 0n || cents > BigInt(Number.MAX_SAFE_INTEGER)) return empty;
  return {tradeAmount: Number(cents) / 100, currency};
}

function malformed() {
  const e = new Error("AI 未能提供可追溯的群聊結果，請重試巡查。");
  e.name = "PiQuoteError";
  return e;
}

const stockReference = value => String(value || "").trim().toUpperCase();
function sourceSnippet(text, claimed, limit = 250) {
  return typeof claimed === "string" && claimed.trim().length <= limit && text.includes(claimed.trim()) ? claimed.trim() : "";
}

const hkDay = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Hong_Kong", dateStyle: "short"});
function availabilityAtSource(text, time) {
  if (!text || !/(今[日天晚午早]|明[日天晚午早]|聽[日朝晚]|听[日朝晚]|下(?:星期|週|周))/.test(text)) return text;
  return hkDay.format(new Date(time)) + " 群訊所述「" + text + "」";
}

function quotedToken(text, claimed) {
  const value = sourceSnippet(text, claimed, 70);
  if (!value) return "";
  const start = text.indexOf(value);
  const after = text.slice(start + value.length);
  if (/^[0-9萬万千kKwW]|^[.,][0-9]/.test(after) || /[0-9.,]$/.test(text.slice(0, start))) return "";
  return value;
}

function deriveStatus(claimed, text) {
  if (/(?:未售|未賣|未卖|未走|未留|唔係已售|not (?:sold|reserved)|係咪|是否|[?？])/i.test(text)) return "pending";
  if (claimed === "sold" && /(?:已[售賣卖走出]|售出|sold\b|走咗|卖了|賣咗|[畀俾比被]人[買买][咗走]|客[人戶户]?[買买]走|已經[賣卖][咗走])/i.test(text)) return "sold";
  if (claimed === "held" && /(?:已[留訂订預预]|留[貨货起咗]|hold\b|held\b|reserved\b|已鎖|[畀俾比被]人[訂订]咗)/i.test(text)) return "held";
  return "pending";
}

function deriveType(claimed, text) {
  if (claimed === "trade" && /同行|批發|批发|行[家口]|拿貨|拿货|入貨|入货|peer price|trade price/i.test(text)) return "trade";
  if (claimed === "retail" && /(?:零售|對客|对客|報客|报客|客價|客价|retail)/i.test(text)) return "retail";
  return "unknown";
}

function sameLot(groupSource, oldSource, ref) {
  return oldSource?.group === groupSource.group &&
    (groupSource.author === oldSource.author ||
      (ref && oldSource.text.toUpperCase().includes(ref.toUpperCase())));
}

function referencesStock(text, ref) {
  if (!ref) return false;
  const escaped = ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(?<![a-z0-9_-])" + escaped + "(?![a-z0-9_-])", "i").test(text);
}

function explicitUpdate(source, original, ref) {
  if (!original || source.group !== original.group || Date.parse(source.time) < Date.parse(original.time)) return false;
  return source.replyToId === original.id ||
    (original.text.length >= 10 && source.text.includes(original.text)) ||
    Boolean(ref && referencesStock(source.text, ref) && referencesStock(original.text, ref));
}

function readEvents(output, batch, messagesByAlias, lotsByAlias, byId) {
  let data;
  try { data = JSON.parse(output); } catch { throw malformed(); }
  if (!Array.isArray(data?.events) || data.events.length > batch.length || Object.keys(data).length !== 1) throw malformed();
  const targets = new Set(batch);
  const suggestions = [];
  for (const event of data.events) {
    if (!event || !targets.delete(event.sourceId) || !["offer", "update"].includes(event.kind)) throw malformed();
    const source = messagesByAlias.get(event.sourceId);
    const ref = sourceSnippet(source.text, event.stockRef, 80);
    const linked = messagesByAlias.get(event.relatedSourceId);
    const followsSource = event.kind === "update" ? explicitUpdate(source, linked, ref) : sameLot(source, linked, ref);
    const related = linked && linked.id !== source.id && Date.parse(linked.time) <= Date.parse(source.time)
      && followsSource ? linked : null;
    const known = lotsByAlias.get(event.lotId);
    const compatibleRef = !known?.stockRef || !ref || stockReference(known.stockRef) === stockReference(ref);
    const lot = known && compatibleRef && known.sourceIds.some(id => event.kind === "update"
      ? explicitUpdate(source, byId.get(id), known.stockRef || ref) : sameLot(source, byId.get(id), ref)) ? known : null;
    // A disposition or price change without an unambiguous same-group antecedent must not overwrite stock.
    if (event.kind === "update" && !lot && !related) continue;
    const priceText = quotedToken(source.text, event.price);
    if (event.kind === "offer" && !priceText.match(/\d/)) continue;
    const product = typeof event.product === "string" ? event.product.trim().slice(0, 180) : "";
    if (!product && event.kind === "offer") continue;
    const duplicate = lotsByAlias.get(event.duplicateOf);
    const matchingRef = ref && [...lotsByAlias.values()].find(l => l.id !== lot?.id && stockReference(l.stockRef) === stockReference(ref));
    const duplicateOf = (matchingRef || duplicate)?.id;
    suggestions.push({
      kind: event.kind, sourceId: source.id, lotId: lot?.id || null, relatedSourceId: related?.id || null,
      product, ...readQuotedMoney(priceText), priceType: deriveType(event.priceType, source.text),
      status: deriveStatus(event.status, source.text),
      condition: sourceSnippet(source.text, event.condition),
      availability: availabilityAtSource(sourceSnippet(source.text, event.availability), source.time),
      evidence: source.text, stockRef: ref, duplicateOf: duplicateOf && duplicateOf !== lot?.id ? duplicateOf : null,
    });
  }
  return suggestions;
}

function batches(messages) {
  const result = [];
  let current = [], length = 0;
  for (const message of messages) {
    if (current.length && (current.length >= 16 || length + message.text.length > 12000)) {
      result.push(current);
      current = [];
      length = 0;
    }
    current.push(message);
    length += message.text.length;
  }
  if (current.length) result.push(current);
  return result;
}

export async function analyzeGroupMessages({inquiry, messages, lots = []}, infer = discoverQuoteEvents) {
  const byId = new Map(messages.map(m => [m.id, m]));
  const alias = new Map(messages.map((m, i) => [m.id, "M" + (i + 1)]));
  const lotsByAlias = new Map(lots.map((lot, i) => ["L" + (i + 1), lot]));
  const compactLots = [...lotsByAlias].map(([id, l]) => ({id, product: l.product, status: l.status, stockRef: l.stockRef,
    sources: l.sourceIds.map(sid => byId.get(sid)).filter(Boolean).map(m =>
      ({group: m.group, author: m.author, id: alias.get(m.id)}))}));
  const history = new Map(), suggestions = [];
  let model = "";
  for (const batch of batches([...messages].sort((a, b) => Date.parse(a.time) - Date.parse(b.time)))) {
    const groups = [...new Set(batch.map(m => m.group))];
    const context = groups.flatMap(group => history.get(group) || []);
    for (const message of batch) {
      const reply = byId.get(message.replyToId);
      if (reply && reply.group === message.group) context.push(reply);
    }
    const messagesByAlias = new Map([...context, ...batch].map(m => [alias.get(m.id), m]));
    const targetIds = batch.map(m => alias.get(m.id));
    const payload = {
      inquiry: {product: inquiry.product, request: inquiry.request, required: inquiry.required, preferences: inquiry.preferences},
      targetIds, context: [...messagesByAlias].map(([id, m]) => ({id, group: m.group, author: m.author, time: m.time,
        text: m.text, ...(m.replyToId && alias.has(m.replyToId) ? {replyToId: alias.get(m.replyToId)} : {})})),
      lots: compactLots,
    };
    const result = await infer(payload);
    model = result.model;
    suggestions.push(...readEvents(result.output, targetIds, messagesByAlias, lotsByAlias, byId));
    for (const message of batch) history.set(message.group, [...(history.get(message.group) || []), message].slice(-4));
  }
  return {suggestions, model};
}
