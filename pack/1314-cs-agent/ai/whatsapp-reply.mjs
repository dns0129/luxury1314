export const WHATSAPP_STICKERS = {
  thanks: { id: "thanks", label: "多謝", emoji: "😊" },
  wait: { id: "wait", label: "稍等", emoji: "🙏" },
  ok: { id: "ok", label: "收到", emoji: "👍" },
  love: { id: "love", label: "好靚", emoji: "✨" },
  sorry: { id: "sorry", label: "唔好意思", emoji: "🙇" },
};

const STICKER_IDS = new Set(Object.keys(WHATSAPP_STICKERS));

export const WHATSAPP_PLAN_INSTRUCTION = `而家係 WhatsApp 回覆。只輸出 JSON，不要 Markdown。格式：
{"messages":[{"type":"text","text":"短訊","quote":false},{"type":"sticker","sticker":"ok"}]}
規則：
- messages 1 至 4 則，按發送次序。
- 客人問到具體一句、或一次過問幾件事時，第一則 text 可設 quote:true，表示引用客人最新一則訊息。
- 長說明拆成幾則短訊，一則講一件事。
- sticker 只可用 thanks、wait、ok、love、sorry，而且最多一張。
- 每則 text 保持口語、可帶少量 emoji。`;

function clip(text, max = 900) {
  return Array.from(String(text || "").trim()).slice(0, max).join("");
}

function asText(value) {
  return clip(typeof value === "string" ? value : "");
}

export function parseWhatsAppPlan(raw, latestUser = "") {
  const text = String(raw || "").trim();
  let parsed = null;
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try { parsed = JSON.parse(jsonMatch[0]); } catch { parsed = null; }
  }

  const source = Array.isArray(parsed?.messages) ? parsed.messages : null;
  const messages = [];
  if (source) {
    for (const item of source) {
      if (messages.length >= 4) break;
      if (item?.type === "sticker" && STICKER_IDS.has(item.sticker) && !messages.some(message => message.type === "sticker")) {
        messages.push({ type: "sticker", sticker: item.sticker });
        continue;
      }
      const body = asText(item?.text || item?.body);
      if (!body) continue;
      messages.push({
        type: "text",
        text: body,
        quote: item?.quote === true && Boolean(latestUser),
      });
    }
  }

  if (!messages.length) {
    const chunks = text
      .replace(/^```(?:json)?/i, "")
      .replace(/```$/, "")
      .split(/\n{2,}/)
      .map(asText)
      .filter(Boolean)
      .slice(0, 4);
    for (const [index, body] of chunks.entries()) {
      messages.push({ type: "text", text: body, quote: index === 0 && Boolean(latestUser) && /[?？]|幾錢|几钱|有冇|有沒有/.test(latestUser) });
    }
  }

  if (!messages.length && text) messages.push({ type: "text", text: clip(text), quote: Boolean(latestUser) });
  if (messages[0]?.type === "text" && latestUser && messages[0].quote !== true && /[?？]|幾錢|几钱|有冇|有沒有|幾多/.test(latestUser)) {
    messages[0].quote = true;
  }
  return { messages, reply: flattenWhatsAppPlan(messages) };
}

export function flattenWhatsAppPlan(messages) {
  return (Array.isArray(messages) ? messages : [])
    .map(message => message.type === "sticker" ? `[表情包:${WHATSAPP_STICKERS[message.sticker]?.label || message.sticker}]` : message.text)
    .filter(Boolean)
    .join("\n\n");
}

export function planFromPlainReply(reply, latestUser = "") {
  return parseWhatsAppPlan(reply, latestUser);
}
