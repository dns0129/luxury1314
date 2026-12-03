import {openPatrolMessageChat} from "../message-summary.js";
import { setupQuoteDesk } from "./quotes.js";

const $ = (s) => document.querySelector(s);
const label = {
  whatsapp: "WhatsApp",
  instagram: "Instagram 私訊",
  wechat: "微信私訊",
  peer: "其他同行私訊",
};
const direction = {
  outgoing: "已發出",
  incoming: "已收到",
  found: "已收藏線索",
};
const fmt = new Intl.DateTimeFormat("zh-HK", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Hong_Kong",
});
const pageSize = 30;
let kind = "all",
  offset = 0,
  items = [],
  request = 0;

let debounce;
function node(tag, value, cls) {
  const el = document.createElement(tag);
  if (value != null) el.textContent = value;
  if (cls) el.className = cls;
  return el;
}
async function api(url, body) {
  const res = await fetch(
    "/api/admin/patrol" + url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  if (res.status === 401) {
    if (window.staffSignIn) window.staffSignIn();
    else location.replace("/admin/");
    throw Error("請先登入老闆後台。");
  }
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "暫時無法讀取，請再試一次。");
  return data;
}
const session = await window.workspaceSession;
const owner = session?.role === "owner" || (!session?.role && session?.username === "owner");
const loadQuotes = setupQuoteDesk(api, {session, owner});
async function showDesk() {
  if (!session) return;
  const manual = location.hash === "#new";
  const quotes = !owner || location.hash === "#quotes" || manual;
  $("#quoteDesk").hidden = !quotes;
  $("#messageDesk").hidden = quotes;
  $("#patrolViews").hidden = !owner;
  $("#newPatrolCase").hidden = false;
  for (const link of $("#patrolViews").querySelectorAll("a")) {
    if (link.hash === (quotes ? "#quotes" : "#messages")) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (manual) {
    const url = new URL(location.href);
    url.hash = "quotes";
    history.replaceState(history.state, "", url);
  }
  if (quotes) await loadQuotes(manual);
  else await loadPage();
}
window.addEventListener("hashchange", showDesk);
function recordRow(item) {
  const row = node("article", null, "patrol-entry");
  const identity = node("div", null, "patrol-contact");
  identity.append(node("strong", item.contact), node("span", label[item.channel]));
  const descriptor = node("div", null, "patrol-description");
  descriptor.append(node("strong",item.preview));
  const time = node("time", fmt.format(new Date(item.occurredAt)));
  time.dateTime = item.occurredAt;
  descriptor.append(time);
  const state = node("div", null, "patrol-flags");
  state.append(node("span", direction[item.kind], "patrol-direction"));
  if (item.isPeer) state.append(node("span", "同行", "row-tag"));
  if (item.saved && item.kind !== "found") state.append(node("span", "已收藏", "row-tag"));
  const actions = node("div", null, "record-actions");
  const preview = node("button", "查看對話", "chat-original");
  preview.type = "button";
  const messageId = item.originId || item.id;
  preview.onclick = () => openPatrolMessageChat({
    title:item.contact, channel:label[item.channel], channelId:item.channel,
    load:() => api("/chats?messageId=" + encodeURIComponent(messageId)),
  },preview);
  actions.append(preview);
  row.append(identity, descriptor, state, actions);
  return row;
}
function renderRows() {
  const content = items.length ? items.map(recordRow) : [node("p", "沒有符合條件的關鍵對話。", "list-empty")];
  $("#results").replaceChildren(...content);
}
async function loadPage(reset = false) {
  if (!owner) return;
  if (reset) offset = 0;
  const version = ++request;
  const query = new URLSearchParams({
    channel: $("#channel").value,
    view: "key-chats",
    kind,
    q: $("#search").value.trim(),
    offset: String(offset),
  });
  if ($("#peer").checked) query.set("peer", "1");
  try {
    const data = await api("?" + query);
    if (version !== request) return;
    if (offset > 0 && offset >= data.total) {
      offset = Math.max(
        0,
        Math.floor((Math.max(1, data.total) - 1) / pageSize) * pageSize,
      );
      return loadPage();
    }
    items = data.items;
    $("#messageDesk").dataset.demo = String(data.demo === true);
    for (const b of document.querySelectorAll("[data-kind]")) {
      b.setAttribute("aria-pressed", String(b.dataset.kind === kind));
      b.classList.toggle("selected", b.dataset.kind === kind);
    }
    const wa = data.channels.find((c) => c.id === "whatsapp");
    $("#connection").textContent = data.demo
      ? "示例資料涵蓋 WhatsApp 及同行私訊。"
      : (wa?.status === "configured"
          ? "WhatsApp 官方接收設定已就緒"
          : "WhatsApp 使用匯入記錄，官方接收尚未設定") +
        "。只記錄 WhatsApp 及同行私訊。";
    $("#range").textContent = data.total
      ? offset + 1 + "–" + (offset + items.length) + " ／ " + data.total + " 個對話"
      : "0 個對話";
    $("#prev").disabled = !offset;
    $("#next").disabled = offset + items.length >= data.total;
    renderRows();
    history.replaceState({...history.state, patrolFilter: {
      kind, offset, channel: $("#channel").value,
      search: $("#search").value, peer: $("#peer").checked,
    }}, "");
  } catch (err) {
    if (version === request) {
      $("#notice").textContent = err.message;
    }
  }
}
$("#channel").onchange = $("#peer").onchange = () => loadPage(true);
$("#search").oninput = () => {
  ++request;
  clearTimeout(debounce);
  debounce = setTimeout(() => loadPage(true), 180);
};
for (const b of document.querySelectorAll("[data-kind]"))
  b.onclick = () => {
    kind = b.dataset.kind;
    loadPage(true);
  };
$("#prev").onclick = () => {
  offset = Math.max(0, offset - pageSize);
  loadPage();
};
$("#next").onclick = () => {
  offset += pageSize;
  loadPage();
};
setInterval(() => {
  if (
    owner && !document.hidden && !document.querySelector(".patrol-message-chat") && !new URLSearchParams(location.search).has("sourceChat") && $("#quoteDesk").hidden &&
    offset === 0 &&
    document.activeElement !== $("#search") &&
    !$("#results").contains(document.activeElement)
  )
    loadPage();
}, 20000);

const restored = history.state?.patrolFilter;
if (restored) {
  kind = Object.hasOwn(direction, restored.kind) ? restored.kind : "all";
  offset = Number.isSafeInteger(restored.offset) && restored.offset >= 0 ? restored.offset : 0;
  $("#channel").value = Object.hasOwn(label, restored.channel) ? restored.channel : "all";
  $("#search").value = restored.search || "";
  $("#peer").checked = Boolean(restored.peer);
}
if (session) {
  if (owner) $("#messageDesk").setAttribute("data-authorized", "");
  showDesk();
} else {
  $("#patrolAccess").textContent = "未能讀取登入狀態，請重新整理。";
}
