const log = document.querySelector("#log");
const form = document.querySelector("#form");
const input = document.querySelector("#input");
const send = document.querySelector("#send");
const statusEl = document.querySelector("#catalogStatus");
const channelButtons = [...document.querySelectorAll("[data-channel]")];
const stickers = { thanks: "😊", wait: "🙏", ok: "👍", love: "✨", sorry: "🙇" };

let channel = "website";
let history = [];
let busy = false;

function addBubble(role, text, extra = {}) {
  const el = document.createElement("div");
  el.className = "bubble " + role + (extra.sticker ? " sticker" : "");
  if (extra.quote) {
    const quote = document.createElement("span");
    quote.className = "quote";
    quote.textContent = extra.quote;
    el.append(quote);
  }
  el.append(document.createTextNode(text));
  log.append(el);
  log.scrollTop = log.scrollHeight;
}

function setChannel(next) {
  channel = next;
  channelButtons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.channel === channel)));
}

async function loadStatus() {
  try {
    const response = await fetch("/api/cs-test");
    const data = await response.json();
    const catalog = data.catalog || {};
    const parts = [];
    if (catalog.hkOk) parts.push("香港官網公開貨品 " + catalog.hkCount + " 件");
    if (catalog.mcpOk) parts.push("店內庫存 " + catalog.mcpCount + " 件");
    if (catalog.sheetOk) parts.push("未售庫存 " + catalog.unsoldCount + " 件");
    if (catalog.sheetOk) parts.push("有銷售價 " + catalog.pricedCount + " 件");
    if (!data.aiReady) parts.push("AI 尚未接上，送出後會看到未能回覆的提示");
    statusEl.textContent = parts.join(" · ") || (catalog.error || "貨品資料暫時讀不到");
  } catch {
    statusEl.textContent = "貨品資料暫時讀不到";
  }
}

channelButtons.forEach(button => button.addEventListener("click", () => setChannel(button.dataset.channel)));
input.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || busy) return;
  busy = true;
  send.disabled = true;
  addBubble("user", text);
  history.push({ role: "user", content: text });
  input.value = "";
  try {
    const response = await fetch("/api/cs-test/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history, channel }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "未能回覆");
    if (channel === "whatsapp" && Array.isArray(data.messages) && data.messages.length) {
      for (const message of data.messages) {
        if (message.type === "sticker") addBubble("bot", stickers[message.sticker] || "😊", { sticker: true });
        else addBubble("bot", message.text, { quote: message.quote ? text : "" });
      }
    } else {
      addBubble("bot", data.reply || "暫時未能回覆。");
    }
    history.push({ role: "assistant", content: data.reply || "" });
  } catch (error) {
    addBubble("bot", error.message || "暫時未能回覆。");
  } finally {
    busy = false;
    send.disabled = false;
    input.focus();
  }
});

addBubble("bot", "你好，我係 1314 門市顧問。想睇邊款手袋？😊");
loadStatus();
