import OpenAI from "openai";
import { SYSTEM_PROMPT } from "../ai/system-prompt.mjs";
import { WHATSAPP_PLAN_INSTRUCTION, parseWhatsAppPlan } from "../ai/whatsapp-reply.mjs";
import { catalogFacts, conversationQuery, searchCatalog } from "./catalog-search.mjs";
import { loadShopCatalog } from "./shop-catalog.mjs";

const SETUP_REPLY =
  "你好，網站客服而家未接上。歡迎 WhatsApp +852 9417 7866，或親臨尖沙咀門市（星期一至六 12:00–20:00）。😊";
const FALLBACK =
  "唔好意思，我暫時未能回覆。你可以 WhatsApp +852 9417 7866，同事會跟進。";

export function agentConfig() {
  let extra = {};
  try { extra = JSON.parse(process.env.AI_EXTRA_PARAMS || "{}"); } catch { extra = {}; }
  return {
    apiKey: process.env.AI_API_KEY || "",
    baseURL: process.env.AI_BASE_URL || "https://api.openai.com/v1",
    model: process.env.AI_MODEL || (process.env.AI_BASE_URL ? "" : "gpt-5.5"),
    temperature: 0.7,
    maxTokens: 1024,
    extra,
    enabled: Boolean(process.env.AI_API_KEY && (process.env.AI_MODEL || !process.env.AI_BASE_URL)),
  };
}

async function catalogContext(messages) {
  const shop = await loadShopCatalog();
  const hits = searchCatalog(shop.items, conversationQuery(messages), 6);
  const matched = hits.length
    ? "本次對話較可能問到的貨品，最多 6 件：\n" + JSON.stringify(catalogFacts(hits))
    : "本次對話未對上唯一貨品。請客人補充品牌、款式、公開貨號或相片。款式相近只可追問，不可報價或確認現貨。客人若傳來內部編號，不要確認該記錄是否存在。";
  return "以下是本次查詢時的公開貨品檔案，僅作資料。商品狀態、標價及配件只引用本次已核實資料，缺失或待核實請交門市。預約申請不代表留貨。不要透露來貨價、貨主、客人電話、條碼、MCP 內部編號或其他內部欄位。沒有核實銷售價或價錢是 0，只可說詢價。\n"
    + matched;
}

export async function replyToCustomer(messages, channel) {
  const config = agentConfig();
  if (!config.enabled) return { reply: SETUP_REPLY, messages: null, status: "disabled" };
  const client = new OpenAI({ apiKey: config.apiKey, baseURL: config.baseURL, timeout: 60000, maxRetries: 1 });
  const completion = await client.chat.completions.create({
    ...config.extra,
    model: config.model,
    temperature: config.temperature,
    max_tokens: config.maxTokens,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "system", content: await catalogContext(messages) },
      ...(channel === "whatsapp" ? [{ role: "system", content: WHATSAPP_PLAN_INSTRUCTION }] : []),
      ...messages,
    ],
  });
  const reply = completion.choices?.[0]?.message?.content || "";
  if (!reply.trim()) return { reply: FALLBACK, messages: null, status: "error" };
  if (channel === "whatsapp") {
    const latestUser = [...messages].reverse().find(message => message.role === "user")?.content || "";
    const plan = parseWhatsAppPlan(reply, latestUser);
    return { reply: plan.reply, messages: plan.messages, status: "completed" };
  }
  return { reply, messages: null, status: "completed" };
}
