import {createWhatsAppDock} from "../whatsapp-dock.js";
import { scenarios, demoReply, demoWhatsAppPlan } from "./dialogue.js";
import { wechatContacts, whatsappContacts } from "./contacts.js";
import { isOwner } from "../mobile/navigation.js";

const byId = id => document.getElementById(id);
const panel = byId("simulator");
const tabs = [...document.querySelectorAll(".channel-tab")];
const items = {
  wechat: { image: "evelyne-1.jpg", name: "Mini Evelyne" },
  whatsapp: { image: "kelly-3.jpg", name: "Kelly 28" },
};
const asset = file => new URL("../../img/" + file, import.meta.url).href;
const timeFormat = new Intl.DateTimeFormat("zh-HK", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const threads = {};
let channel = "wechat";
const lastThread = { wechat: "wechat", whatsapp: "whatsapp" };
const queries = { wechat: "", whatsapp: "" };
const contacts = { wechat: wechatContacts, whatsapp: whatsappContacts };
const platformOf = key => Object.hasOwn(whatsappContacts, key) ? "whatsapp" : "wechat";
const contactFor = key => contacts[platformOf(key)][key];
const sceneFor = key => ({ ...scenarios[platformOf(key)], ...contactFor(key) });

panel.querySelector(".wx-inbox").before(createWhatsAppDock(asset("evelyne-2.jpg")));
const waViewButtons = [...panel.querySelectorAll("[data-wa-view]")];
const waEmpty = {
  通話: "暫無通話記錄", 動態: "暫無聯絡人動態",
  已加星號: "暫無已加星號的訊息", 已封存: "暫無已封存的對話",
};

function showWhatsAppView(view = "對話") {
  const chats = view === "對話";
  const section = byId("waSection");
  for (const button of waViewButtons) button.setAttribute("aria-pressed", String(button.dataset.waView === view));
  panel.querySelector(".wa-list-title h2").textContent = view;
  section.hidden = chats;
  byId("waCompose").hidden = !chats;
  panel.querySelector(".wx-search").hidden = !chats;
  byId("wxContacts").hidden = !chats;
  section.replaceChildren();
  if (view === "設定") {
    const fullscreen = element("button", "", document.fullscreenElement ? "退出全螢幕" : "全螢幕顯示聊天");
    fullscreen.onclick = () => byId("wxExpand").click();
    if (document.fullscreenEnabled) section.append(fullscreen);
    section.append(element("p", "", "客服回覆方式 · " + byId("mode").selectedOptions[0].textContent));
  } else if (view === "個人檔案") {
    const avatar = element("img", "");
    avatar.src = asset("evelyne-2.jpg");
    avatar.alt = "";
    section.append(avatar, element("strong", "", scenarios.whatsapp.customer));
  } else if (!chats) section.textContent = waEmpty[view];
  renderContacts();
}

function renderContacts() {
  const platform = platformOf(channel);
  const query = queries[platform].trim().toLowerCase();
  const matches = Object.entries(contacts[platform]).filter(([key, contact]) =>
    (contact.name + " " + threads[key].messages.at(-1).content).toLowerCase().includes(query));
  byId("wxNoResults").hidden = byId("wxContacts").hidden || matches.length !== 0;
  matches.sort(([a], [b]) => threads[b].messages.at(-1).time - threads[a].messages.at(-1).time);
  const rows = matches.map(([key, contact]) => {
    const last = threads[key].messages.at(-1);
    const row = element("button", "wx-row");
    row.type = "button";
    row.setAttribute("aria-pressed", String(key === channel));
    const img = element("img", "wx-thumb");
    img.src = asset(contact.avatar);
    img.alt = "";
    const copy = element("span", "wx-preview");
    copy.append(element("strong", "", contact.name), element("small", "", last.content));
    row.append(img, copy, element("time", "", timeFormat.format(last.time)));
    row.onclick = () => {
      selectChannel(key);
      byId("scrollbox").focus({ preventScroll: true });
    };
    return row;
  });
  byId("wxContacts").replaceChildren(...rows);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function turnElement(message, previous, fresh = false) {
  const user = message.role === "user";
  const row = element("div", "sim-turn " + message.role + (fresh ? " new-turn" : ""));
  const identity = user ? sceneFor(channel).customer : contactFor(channel).name;
  row.setAttribute("aria-label", identity);
  const face = element("img", "wx-face");
  face.alt = "";
  face.src = asset(user ? "evelyne-2.jpg" : contactFor(channel).avatar);
  const stack = element("div", "message-stack");
  if (message.attachment) {
    const photo = element("img", "attachment");
    photo.src = asset(items[channel].image);
    photo.alt = items[channel].name + " 商品參考相片";
    stack.append(photo);
  }
  const time = element("time", "", timeFormat.format(message.time));
  time.dateTime = message.time.toISOString();
  const meta = element("div", "turn-meta");
  if (!user) meta.append(element("span", "", { sample: "示例", demo: "情境模擬", live: "門店 AI" }[message.source]));
  meta.append(time);
  if (message.quote) {
    const quote = element("div", "sim-quote", message.quote);
    stack.append(quote);
  }
  if (message.sticker) {
    const sticker = element("div", "sim-sticker");
    sticker.setAttribute("aria-label", "表情包 " + message.sticker);
    sticker.textContent = ({ thanks: "😊", wait: "🙏", ok: "👍", love: "✨", sorry: "🙇" })[message.sticker] || "😊";
    stack.append(sticker, meta);
  } else {
    stack.append(element("div", "sim-bubble", message.content), meta);
  }
  row.append(face, stack);
  if (platformOf(channel) !== "whatsapp" && previous && message.time - previous.time >= 5 * 60000) {
    const segment = document.createDocumentFragment();
    segment.append(element("div", "day-label", timeFormat.format(message.time)), row);
    return segment;
  }
  return row;
}

function scrollToLatest() {
  const box = byId("scrollbox");
  box.scrollTop = box.scrollHeight;
}

function updateControls() {
  const thread = threads[channel];
  byId("typing").hidden = platformOf(channel) !== "whatsapp" || !thread.pending;
  byId("mode").disabled = thread.pending || byId("mode").options.length === 1;
  byId("send").disabled = thread.pending || !byId("draft").value.trim();
  byId("contactStatus").textContent = thread.mode === "live" ? "門店 AI 客服" : "模擬客服";
  byId("failure").hidden = !thread.error;
  byId("failure").querySelector("span").textContent = thread.error;
}

function selectChannel(next) {
  channel = next;
  const thread = threads[channel];
  const scene = sceneFor(channel);
  const platform = platformOf(channel);
  panel.dataset.channel = platform;
  panel.classList.remove("wx-list-open");
  lastThread[platform] = channel;
  byId("contactName").textContent = scene.name;
  panel.querySelector(".shop-face").src = asset(scene.avatar);
  byId("wxSearch").value = queries[platform];
  showWhatsAppView();
  byId("examples").open = false;
  for (const tab of tabs) tab.setAttribute("aria-pressed", String(tab.dataset.channel === platform));
  byId("mode").value = thread.mode;
  byId("draft").placeholder = "以 " + scene.customer + " 身分發訊息…";
  byId("draft").value = thread.draft;
  byId("scrollbox").querySelector(".day-label").textContent = platform === "wechat" ? timeFormat.format(thread.messages[0].time) : "今天";
  byId("messages").replaceChildren(...thread.messages.map((message, index) => turnElement(message, thread.messages[index - 1])));
  byId("prompts").replaceChildren(...scene.prompts.map(text => {
    const button = element("button", "", text);
    button.type = "button";
    button.onclick = () => {
      thread.draft = text;
      byId("draft").value = text;
      byId("examples").open = false;
      byId("draft").focus();
      updateControls();
    };
    return button;
  }));
  updateControls();
  scrollToLatest();
}

function addTurn(target, role, content, extra = {}) {
  const message = { role, content, time: new Date(), source: threads[target].mode, ...extra };
  threads[target].messages.push(message);
  if (platformOf(target) === platformOf(channel)) renderContacts();
  if (target === channel) {
    byId("messages").append(turnElement(message, threads[target].messages.at(-2), true));
    scrollToLatest();
  }
}

async function liveReply(target, messages) {
  const context = messages.slice(-19).map(({ role, content }) => ({ role, content: content.slice(0, 5000) }));
  if (context[0].role === "assistant") context.shift();
  const platform = platformOf(target) === "wechat" ? "微信" : "WhatsApp";
  context[0].content = `（${platform} · ${contactFor(target).name} 模擬私訊，顧客是 ${sceneFor(target).customer}。請在這段聊天內簡短回覆，貨況、報價和預約須由門市確認。）\n` + context[0].content;
  const response = await fetch("/api/admin/debug", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: context, channel: platformOf(target) === "whatsapp" ? "whatsapp" : "wechat" }),
  });
  if (response.status === 401) { window.staffSignIn(); throw new Error("請重新登入工作台。"); }
  const result = await response.json();
  if (!response.ok || result.status !== "completed" || !result.reply?.trim()) {
    throw new Error("門店 AI 暫時無法回覆，可重試或改用情境模擬。");
  }
  if (platformOf(target) === "whatsapp" && Array.isArray(result.messages) && result.messages.length) return result.messages;
  return [{ type: "text", text: result.reply.trim() }];
}

async function sendPlan(target, plan) {
  const latestUser = threads[target].messages.filter(message => message.role === "user").at(-1)?.content || "";
  for (const [index, item] of plan.entries()) {
    if (index) await new Promise(resolve => setTimeout(resolve, 520));
    if (item.type === "sticker") addTurn(target, "assistant", ({ thanks: "😊", wait: "🙏", ok: "👍", love: "✨", sorry: "🙇" })[item.sticker] || "😊", { sticker: item.sticker });
    else addTurn(target, "assistant", item.text, item.quote ? { quote: latestUser } : {});
  }
}

async function reply(target) {
  const thread = threads[target];
  if (thread.pending) return;
  thread.pending = true;
  thread.error = "";
  updateControls();
  scrollToLatest();
  try {
    let plan;
    if (thread.mode === "live") plan = await liveReply(target, thread.messages);
    else {
      if (platformOf(target) === "whatsapp") await new Promise(resolve => setTimeout(resolve, 650));
      plan = platformOf(target) === "whatsapp" ? demoWhatsAppPlan(thread.messages) : [{ type: "text", text: demoReply(thread.messages) }];
    }
    await sendPlan(target, plan);
  } catch (error) {
    thread.error = error instanceof TypeError ? "連線中斷，可重試或改用情境模擬。" : error.message;
  } finally {
    thread.pending = false;
    if (channel === target) updateControls();
  }
}

async function start() {
  const session = await window.workspaceSession;
  if (!session) {
    byId("notice").textContent = "未能讀取登入狀態，請重新整理。";
    return;
  }
  let connected = false;
  if (isOwner(session)) {
    try {
      const response = await fetch("/api/admin/settings", { cache: "no-store" });
      connected = response.ok && (await response.json()).connected === true;
    } catch { /* The local simulation also works when model settings are unavailable. */ }
  }
  if (connected) byId("mode").append(new Option("門店 AI", "live"));
  const now = Date.now();
  for (const [index, key] of [...Object.keys(wechatContacts), ...Object.keys(whatsappContacts)].entries()) {
    const scene = sceneFor(key);
    threads[key] = {
      draft: "", pending: false, error: "", mode: connected ? "live" : "demo",
      messages: scene.initial.map((message, i) => ({
        ...message, source: "sample", attachment: key === "whatsapp" && i === 0, time: new Date(now - (scene.initial.length - i + 34 * index) * 60000),
      })),
    };
  }
  for (const tab of tabs) {
    tab.onclick = () => selectChannel(lastThread[tab.dataset.channel]);
  }
  byId("wxSearch").oninput = event => {
    queries[platformOf(channel)] = event.target.value;
    renderContacts();
  };
  const showList = () => {
    panel.classList.add("wx-list-open");
    (byId("wxContacts").querySelector('[aria-pressed="true"]') || byId("wxSearch")).focus({ preventScroll: true });
  };
  for (const button of document.querySelectorAll("[data-show-list]")) button.onclick = showList;
  for (const button of waViewButtons) button.onclick = () => showWhatsAppView(button.dataset.waView);
  byId("waCompose").onclick = () => {
    byId("wxSearch").focus();
    byId("wxSearch").select();
  };
  matchMedia("(max-width: 800px)").addEventListener("change", () => showWhatsAppView());
  byId("wxSearchTool").onclick = () => byId("wxSearch").focus();
  byId("wxInfo").onclick = () => {
    const show = panel.classList.toggle("wx-show-meta");
    byId("wxInfo").setAttribute("aria-pressed", String(show));
  };
  byId("wxExpand").hidden = !document.fullscreenEnabled;
  byId("wxExpand").onclick = async () => {
    if (document.fullscreenElement === panel) await document.exitFullscreen();
    else await panel.requestFullscreen();
  };
  document.addEventListener("fullscreenchange", () => {
    const label = document.fullscreenElement ? "退出全螢幕" : "全螢幕顯示聊天";
    byId("wxExpand").setAttribute("aria-label", label);
    byId("wxExpand").title = label;
    if (!byId("waSection").hidden && panel.querySelector('[data-wa-view="設定"]').getAttribute("aria-pressed") === "true") showWhatsAppView("設定");
  });
  byId("wxPrompt").onclick = () => {
    byId("examples").open = !byId("examples").open;
    if (byId("examples").open) byId("prompts").querySelector("button").focus();
  };
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && byId("examples").open) {
      byId("examples").open = false;
      byId("draft").focus();
    }
  });
  byId("draft").oninput = () => {
    threads[channel].draft = byId("draft").value;
    updateControls();
  };
  byId("draft").onkeydown = event => {
    if (event.key !== "Enter" || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    byId("composer").requestSubmit();
  };
  byId("mode").onchange = () => {
    threads[channel].mode = byId("mode").value;
    updateControls();
  };
  byId("failure").querySelector("button").onclick = () => reply(channel);
  byId("composer").onsubmit = event => {
    event.preventDefault();
    const content = byId("draft").value.trim();
    if (!content || threads[channel].pending) return;
    threads[channel].draft = "";
    byId("draft").value = "";
    addTurn(channel, "user", content);
    void reply(channel);
  };
  byId("notice").textContent = "";
  panel.hidden = false;
  selectChannel(channel);
}
start();
