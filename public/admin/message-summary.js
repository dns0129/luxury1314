import {appendChatText,circleMessage} from "./patrol/chat-annotation.js";
import {keyPassages} from "./patrol/message-importance.js";

// A non-modal inspector: the record list and the workspace navigation stay interactive.
let panel, opener;
const formatTime = new Intl.DateTimeFormat("zh-HK", {timeZone:"Asia/Hong_Kong",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function closeOnKey(event) {
  if (event.key === "Escape" && !document.querySelector("dialog:modal")) {
    event.preventDefault();
    closeMessageSummary();
  }
}
function onNavigation(event) {
  if (event.target.closest(".side-nav,.staff-tabs,.staff-module-head,.staff-back,#logoutBtn,#sourceChatTab,dialog")) closeMessageSummary(false);
}
export function closeMessageSummary(restoreFocus = true) {
  if (!panel) return;
  panel.remove(); panel = null;
  document.body.classList.remove("summary-open");
  document.removeEventListener("keydown",closeOnKey);
  document.removeEventListener("click",onNavigation,true);
  window.removeEventListener("popstate",leave);
  window.removeEventListener("hashchange",leave);
  if (restoreFocus) {
    const row = opener?.dataset.chatId && document.querySelector('.recent-row[data-chat-id="' + CSS.escape(opener.dataset.chatId) + '"]');
    (opener?.isConnected ? opener : row)?.focus({preventScroll:true});
  }
  opener = null;
}
function leave() { closeMessageSummary(false); }

function openSummaryPanel({title,subtitle}, trigger) {
  closeMessageSummary(false);
  opener = trigger || document.activeElement;
  panel = el("aside",null,"message-summary");
  panel.setAttribute("aria-labelledby","messageSummaryTitle");
  const head = el("header");
  const label = el("div");
  if (subtitle) label.append(el("p",subtitle,"summary-subtitle"));
  const heading = el("h2",title || "訊息摘要");
  heading.id = "messageSummaryTitle";
  label.append(heading);
  const close = el("button","×","summary-close");
  close.type = "button";
  close.setAttribute("aria-label","關閉摘要");
  close.onclick = () => closeMessageSummary();
  head.append(label,close);
  const content = el("div",null,"summary-scroll");
  panel.append(head,content);
  document.body.append(panel);
  document.body.classList.add("summary-open");
  document.addEventListener("keydown",closeOnKey);
  document.addEventListener("click",onNavigation,true);
  window.addEventListener("popstate",leave);
  window.addEventListener("hashchange",leave);
  close.focus({preventScroll:true});
  return {panel,content,head};
}

export function openMessageSummary({title,subtitle,messages = [],facts = [],openFull}, trigger) {
  const {panel,content} = openSummaryPanel({title,subtitle},trigger);
  for (const message of messages) {
    const entry = el("article");
    const meta = el("div",null,"summary-byline");
    if (message.author) meta.append(el("strong",message.author));
    if (message.time && Number.isFinite(Date.parse(message.time))) {
      const stamp = el("time",formatTime.format(new Date(message.time)));
      stamp.dateTime = message.time;
      meta.append(stamp);
    }
    entry.append(meta,el("p",message.text));
    content.append(entry);
  }
  if (facts.length) {
    const dl = el("dl");
    for (const [key,value] of facts) if (value != null && value !== "") dl.append(el("dt",key),el("dd",value));
    content.append(dl);
  }
  if (openFull) {
    const foot = el("footer");
    const full = el("button","查看完整對話","button secondary");
    full.type = "button";
    full.onclick = () => { closeMessageSummary(false); openFull(); };
    foot.append(full); panel.append(foot);
  }

}

function openChatPanel(title,subtitle,trigger) {
  const view = openSummaryPanel({title,subtitle},trigger);
  const {panel,head} = view;
  panel.classList.add("inquiry-chat");
  const avatar = el("span",Array.from(title || "客")[0],"chat-avatar inquiry-avatar");
  avatar.setAttribute("aria-hidden","true");
  head.prepend(avatar);
  head.querySelector(".summary-close").setAttribute("aria-label","關閉聊天");
  return view;
}

function addBubble(log,{role,text,time},author) {
  const bubble = el("div",null,"source-bubble first-bubble" + (role === "user" ? "" : " from-shop"));
  bubble.append(el("small",author,"inquiry-chat-author"),el("p",text));
  if (time && Number.isFinite(Date.parse(time))) {
    const stamp = el("time",formatTime.format(new Date(time)));
    stamp.dateTime = time;
    bubble.append(stamp);
  }
  log.append(bubble);
  return bubble;
}

export function openDemoInquiryChat({item, replies, openFull}, trigger) {
  const {panel,content,head} = openChatPanel(item.customer,"WhatsApp · 模擬對話",trigger);
  panel.dataset.caseId = item.id;
  const context = el("div",null,"inquiry-chat-context");
  context.append(el("strong",item.product));
  if (openFull) {
    const full = el("button","查看完整對話","chat-original");
    full.type = "button";
    full.onclick = () => { closeMessageSummary(false); openFull(); };
    context.append(full);
  }
  head.after(context);
  const log = el("div",null,"inquiry-chat-log");
  log.setAttribute("role","log");
  log.setAttribute("aria-label","詢價聊天訊息");
  const excerpt = item.chatExcerpt?.length ? item.chatExcerpt : [{role:"user",text:item.request,time:item.time}];
  const source = item.source === "ai" ? "官網 AI 詢價" : item.source === "manual" ? "店員登記原文" : "詢價記錄";
  content.append(el("p",source,"inquiry-chat-source"),log);
  for (const message of excerpt) if (message.text) addBubble(log,message,message.role === "assistant" ? "AI 客服" : item.customer);
  addDemoComposer(panel,content,log,replies);
  if (replies.length) content.scrollTop = content.scrollHeight;
}

function addDemoComposer(panel,content,log,replies) {
  for (const reply of replies) addBubble(log,reply,"門市 · 試發");
  const foot = el("footer");
  const form = el("form",null,"inquiry-chat-compose");
  const input = el("input");
  input.type = "text";
  input.maxLength = 1500;
  input.placeholder = "輸入模擬訊息…";
  input.setAttribute("aria-label","輸入模擬訊息");
  const send = el("button","試發");
  send.type = "submit";
  send.disabled = true;
  input.addEventListener("input",() => { send.disabled = !input.value.trim(); });
  form.onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    const reply = {role:"shop",text,time:new Date().toISOString()};
    replies.push(reply);
    addBubble(log,reply,"門市 · 試發");
    input.value = "";
    send.disabled = true;
    content.scrollTop = content.scrollHeight;
    input.focus();
  };
  form.append(input,send);
  foot.append(form,el("small","僅本頁模擬，重新整理後清除。","inquiry-chat-hint"));
  panel.append(foot);
}

export async function openPatrolMessageChat({title,channel,channelId,load},trigger) {
  const {panel,content,head} = openChatPanel(title,channel,trigger);
  panel.classList.add("patrol-message-chat");
  panel.dataset.channel = channelId || "";
  const status = el("p","正在讀取聊天記錄…","inquiry-chat-source");
  status.setAttribute("role","status");
  content.append(status);
  try {
    const {thread,demo,focusId} = await load();
    if (!panel.isConnected) return;
    panel.dataset.channel = thread.channel || channelId || "";
    head.querySelector(".summary-subtitle").textContent = channel + (demo ? " · 模擬對話" : " · 聊天記錄");
    const log = el("div",null,"inquiry-chat-log");
    log.setAttribute("role","region");
    log.setAttribute("aria-label","完整聊天記錄");
    let target;
    for (const message of thread.messages) {
      const bubble = addBubble(log,{role:message.outgoing ? "shop" : "user",time:message.time},message.author);
      const parts = keyPassages(message);
      appendChatText(bubble.querySelector("p"),message.text,parts);
      const entry = parts.length ? circleMessage(bubble,parts) : bubble;
      if (panel.dataset.channel === "wechat") {
        const row = el("div",null,"wechat-turn");
        row.classList.toggle("sent",message.outgoing === true);
        const face = el("span",Array.from(message.author || title || "客")[0],"wechat-face");
        face.setAttribute("aria-hidden","true");
        row.append(face,entry);
        log.append(row);
      } else if (parts.length) log.append(entry);
      if (message.id === focusId) target = bubble;
    }
    content.replaceChildren(log);
    if (target) content.scrollTop = target.getBoundingClientRect().top - content.getBoundingClientRect().top -
      (content.clientHeight - target.offsetHeight)/2;
  } catch (error) {
    if (!panel.isConnected) return;
    status.textContent = error.message;
    const retry = el("button","重新讀取","button secondary");
    retry.onclick = () => openPatrolMessageChat({title,channel,channelId,load},trigger);
    content.append(retry);
  }
}
