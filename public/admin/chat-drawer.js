import {createWhatsAppDock} from "./whatsapp-dock.js";
import {appendChatText,circleMessage} from "./patrol/chat-annotation.js";
import {keyPassages} from "./patrol/message-importance.js";
const clock = new Intl.DateTimeFormat("zh-HK", {timeZone:"Asia/Hong_Kong", hour:"2-digit", minute:"2-digit", hour12:false});
const calendar = new Intl.DateTimeFormat("zh-HK", {timeZone:"Asia/Hong_Kong", year:"numeric", month:"long", day:"numeric"});
const channels = {whatsapp:"WhatsApp", instagram:"Instagram", wechat:"微信", peer:"同行私訊"};
const narrow = matchMedia("(max-width: 767px)");
let drawer;

function element(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function control(text, cls, label) {
  const el = element("button", cls, text);
  el.type = "button";
  if (label) el.setAttribute("aria-label", label);
  return el;
}
const paths = {
  search: '<circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/>',
  back: '<path d="m14 5-7 7 7 7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  group: '<circle cx="9" cy="9" r="3"/><path d="M3 19v-1a6 6 0 0 1 12 0v1zm12-13a3 3 0 0 1 0 6m2 2a5 5 0 0 1 4 5"/>',
  lock: '<rect x="6" y="10" width="12" height="11" rx="2"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/>',
};
function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
}
const palette = [["#d9f0e8","#167455"],["#e6e0f6","#7250a0"],["#f8e1d0","#96551c"],["#d9eaf9","#2b6394"],["#f9dfe8","#a0446b"]];
function colors(name) {
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.codePointAt(0)) >>> 0;
  return palette[hash % palette.length];
}
function avatar(thread) {
  const el = element("span", "chat-avatar");
  const [bg, fg] = colors(thread.name);
  el.style.backgroundColor = bg;
  el.style.color = fg;
  el.setAttribute("aria-hidden","true");
  if (thread.isGroup) el.innerHTML = icon("group");
  else el.textContent = Array.from(thread.name)[0];
  return el;
}
// A history entry opens a full-viewport chat page without unloading a form on the dashboard.
export function mountChatDrawer() {
  if (drawer) return;
  const workspace = document.querySelector(".workspace");
  if (!workspace || workspace.hidden || document.documentElement.hasAttribute("data-pages-preview")) return;
  const tab = createEntry("nav-item");
  tab.id = "sourceChatTab";
  workspace.querySelector(".side-nav").append(tab);
  const editorEntries = [...document.querySelectorAll("#quickIntake .sheet-head, #editor .form-heading")].map(head => {
    const entry = createEntry("source-editor-link");
    head.lastElementChild.before(entry);
    return entry;
  });
  let mobileEntry;
  function addMobileEntry() {
    const mast = document.querySelector(".staff-module-head");
    if (mast && drawer && !mobileEntry) {
      mobileEntry = createEntry("source-chat-link");
      mast.append(mobileEntry);
    }
  }
  const panel = element("dialog","source-chats");
  panel.id = "sourceChats";
  panel.setAttribute("aria-labelledby","sourceChatsTitle");
  panel.innerHTML = '<aside class="chat-rail" aria-label="聊天列表" hidden></aside><header class="source-chat-head"><button type="button" class="chat-back" aria-label="返回聊天列表"></button><span class="chat-portrait"></span><div class="chat-heading"><h1 id="sourceChatsTitle">原聊天</h1><p class="chat-caption"></p></div><button type="button" class="chat-fold">返回看板</button></header><div class="chat-body"></div>';
  const dock = createWhatsAppDock(new URL("../img/ai-mark.svg", import.meta.url).href);
  panel.prepend(dock);
  document.body.append(panel);
  const title = panel.querySelector("h1"), caption = panel.querySelector(".chat-caption"),
    body = panel.querySelector(".chat-body"), portrait = panel.querySelector(".chat-portrait"),
    rail = panel.querySelector(".chat-rail"), back = panel.querySelector(".chat-back"),
    fold = panel.querySelector(".chat-fold");
  back.innerHTML = icon("back");
  let threads = [], current = "", sources = [], sourceIndex = 0;
  let listFilter = "all", filter = "", origin, ticket = 0;

  function routeUrl(value, channel) {
    const url = new URL(location.href);
    url.searchParams.set("sourceChat",value);
    if (channel === "whatsapp") url.searchParams.set("sourceChannel",channel);
    else url.searchParams.delete("sourceChannel");
    if (!url.hash && workspace.querySelector('[data-workspace="home"]')) url.hash = "conversations";
    return url;
  }
  function createEntry(cls) {
    const link = element("a",cls);
    if (cls === "nav-item") link.innerHTML = '<span class="nav-icon" aria-hidden="true">▤</span>原聊天';
    else link.textContent = "原聊天";
    link.href = routeUrl("list");
    link.addEventListener("focus", () => { link.href = routeUrl("list"); });
    link.onclick = event => {
      link.href = routeUrl("list");
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      open([],link);
    };
    return link;
  }
  function navigate(value, ids, depth, replace = false, index = 0, channel = panel.dataset.channel) {
    const state = {...history.state, sourcePage: {depth,ids,index}};
    history[replace ? "replaceState" : "pushState"](state,"",routeUrl(value,channel));
  }
  function close() {
    if (history.state?.sourcePage?.depth > 0) {
      history.go(-history.state.sourcePage.depth);
    } else {
      const url = new URL(location.href);
      url.searchParams.delete("sourceChat");
      url.searchParams.delete("sourceChannel");
      const state = {...history.state};
      delete state.sourcePage;
      history.replaceState(state,"",url);
      sync();
    }
  }
  function open(ids = [], from = tab, channel = "") {
    filter = "";
    listFilter = "all";
    origin = from;
    navigate("list",ids,1,false,0,channel);
    return sync();
  }
  function resetHeader() {
    title.textContent = "原聊天";
    portrait.replaceChildren();
    caption.textContent = "";
    back.hidden = true;
  }
  function drawRoute() {
    const url = new URL(location.href);
    const value = url.searchParams.get("sourceChat");
    if (value === null || !panel.open) return;
    panel.dataset.channel = url.searchParams.get("sourceChannel") === "whatsapp" ? "whatsapp" : "";
    const scopedThreads = panel.dataset.channel ? threads.filter(t => t.channel === panel.dataset.channel) : threads;
    const ids = history.state?.sourcePage?.ids || [];
    const wanted = new Set(ids);
    sources = [];
    if (ids.length) {
      for (const t of scopedThreads) for (const m of t.messages) {
        if (wanted.has(m.id) || m.sourceIds.some(id => wanted.has(id))) sources.push({thread:t.id,id:m.id,time:m.time});
      }
      sources.sort((a,b) => Date.parse(a.time) - Date.parse(b.time));
    }
    sourceIndex = Math.min(history.state?.sourcePage?.index || 0, Math.max(0,sources.length-1));
    const source = sources[sourceIndex];
    const thread = source ? threads.find(t => t.id === source.thread) : scopedThreads.find(t => t.routeId === value);
    const showRail = !narrow.matches && scopedThreads.length > 0;
    rail.hidden = !showRail;
    if (!showRail) rail.replaceChildren();
    if (thread) {
      if (value !== thread.routeId) navigate(thread.routeId,ids,history.state?.sourcePage?.depth || 0,true,sourceIndex);
      current = thread.id;
      showThread(source?.id);
      return;
    }
    current = "";
    resetHeader();
    if (showRail) drawList(rail);
    if (ids.length || value !== "list") {
      back.hidden = false;
      body.replaceChildren(element("p","chat-empty","找不到這則原訊息，可返回聊天列表查閱其他對話。"));
    } else if (showRail) {
      body.replaceChildren(element("p","chat-empty chat-select","選擇對話以查看原文"));
    } else {
      drawList(body);
    }
  }
  async function sync() {
    const version = ++ticket;
    if (!new URL(location.href).searchParams.has("sourceChat")) {
      if (panel.open) {
        panel.close();
        const target = origin?.isConnected ? origin : mobileEntry || tab;
        target.focus({preventScroll:true});
      }
      return;
    }
    if (!panel.open) {
      threads = [];
      rail.hidden = true;
      rail.replaceChildren();
      resetHeader();
      panel.showModal();
      fold.focus({preventScroll:true});
    }
    if (threads.length) { drawRoute(); return; }
    body.replaceChildren(element("p","chat-empty","正在讀取聊天記錄…"));
    try {
      const res = await fetch("/api/admin/patrol/chats",{cache:"no-store"});
      if (version !== ticket) return;
      if (res.status === 401) { location.replace("/admin/"); return; }
      if (!res.ok) throw Error();
      const data = await res.json();
      if (version !== ticket) return;
      threads = data.threads;
      drawRoute();
    } catch {
      if (version !== ticket) return;
      const retry = control("重新讀取","chat-step");
      retry.onclick = sync;
      body.replaceChildren(element("p","chat-empty","暫時無法讀取原聊天。"),retry);
    }
  }
  function showThread(scrollId) {
    const thread = threads.find(t => t.id === current);
    if (!thread) return;
    title.textContent = thread.name;
    const authors = [...new Set(thread.messages.map(m => m.author).filter(Boolean))];
    caption.textContent = thread.isGroup ? authors.join("、") : channels[thread.channel] || thread.channel;
    if (panel.dataset.channel === "whatsapp") caption.textContent = "WhatsApp · " + (workspace.querySelector("#messageDesk")?.dataset.demo === "true" ? "模擬對話" : "聊天記錄");
    caption.title = caption.textContent;
    portrait.replaceChildren(avatar(thread));
    back.hidden = !narrow.matches;
    if (!rail.hidden) drawList(rail);
    body.replaceChildren();
    const scroll = element("div","chat-timeline");
    scroll.setAttribute("role","region");
    scroll.setAttribute("aria-label","聊天原文");
    scroll.tabIndex = 0;
    let lastDay = "", target, lastAuthor = null, lastOutgoing;
    for (const m of thread.messages) {
      const date = new Date(m.time);
      const day = calendar.format(date);
      if (day !== lastDay) { scroll.append(element("p","chat-day",day)); lastAuthor = null; }
      lastDay = day;
      const bubble = element("article","source-bubble" + (m.outgoing ? " from-shop" : ""));
      const startsRun = lastAuthor !== m.author || lastOutgoing !== m.outgoing;
      bubble.classList.toggle("first-bubble", startsRun);
      if (panel.dataset.channel === "whatsapp" || (thread.isGroup && !m.outgoing && startsRun)) {
        const author = element("strong","chat-author",m.author || thread.name);
        author.style.color = colors(author.textContent)[1];
        bubble.append(author);
      }
      lastAuthor = m.author;
      lastOutgoing = m.outgoing;
      const original = element("span","chat-verbatim");
      const parts = keyPassages(m);
      appendChatText(original,m.text,parts);
      bubble.append(original);
      const time = element("time","chat-time",clock.format(date));
      time.dateTime = m.time;
      bubble.append(time);
      if (m.id === scrollId) {
        bubble.classList.add("source-match");
        bubble.setAttribute("aria-label","來源訊息");
        target = bubble;
      }
      scroll.append(circleMessage(bubble,parts));
    }
    body.append(scroll);
    const footer = element("footer","chat-readbar");
    footer.innerHTML = icon("lock");
    const channel = channels[thread.channel];
    footer.append(element("span",null,(channel ? channel + " · " : "") + "匯入的聊天記錄 · 唯讀"));

    if (sources.length) {
      const nav = element("div","chat-source-nav");
      nav.append(element("span",null,"來源訊息 " + (sourceIndex + 1) + " / " + sources.length));
      if (sources.length > 1) {
        for (const [delta,label] of [[-1,"上一則"],[1,"下一則"]]) {
          const move = control(label,"chat-step");
          move.disabled = !sources[sourceIndex + delta];
          move.onclick = () => locate(sourceIndex + delta);
          nav.append(move);
        }
      }
      body.append(nav);
    }
    body.append(footer);
    requestAnimationFrame(() => {
      if (!scroll.isConnected || !panel.open) return;
      if (target) scroll.scrollTop += target.getBoundingClientRect().top - scroll.getBoundingClientRect().top - (scroll.clientHeight - target.offsetHeight) / 2;
      else scroll.scrollTop = scroll.scrollHeight;
    });
  }
  function locate(index) {
    const state = history.state?.sourcePage;
    const thread = threads.find(t => t.id === sources[index]?.thread);
    if (!thread) return;
    navigate(thread.routeId,state?.ids || [],state?.depth || 0,true,index);
    drawRoute();
  }
  function drawList(container) {
    const searchBox = element("label","chat-searchbox");
    searchBox.innerHTML = icon("search");
    const search = element("input","chat-search");
    search.type = "search";
    search.placeholder = "搜尋聊天";
    search.setAttribute("aria-label","搜尋群組或聯絡人");
    search.value = filter;
    searchBox.append(search);
    const tabs = element("div","chat-filters");
    const list = element("div","chat-threads");
    container.replaceChildren();
    for (const button of dock.querySelectorAll("button")) button.setAttribute("aria-pressed",String(button.dataset.waView === "對話"));
    if (container === rail) container.append(element("h3","chat-rail-heading",panel.dataset.channel === "whatsapp" ? "對話" : "聊天"));
    container.append(searchBox,tabs,list);
    for (const [value,label] of [["all","全部"],["group","群組"],["private","私訊"]]) {
      const choice = control(label,"chat-filter");
      choice.value = value;
      choice.onclick = () => { listFilter = value; update(); };
      tabs.append(choice);
    }
    function update() {
      for (const choice of tabs.children) choice.setAttribute("aria-pressed",String(choice.value === listFilter));
      list.replaceChildren();
      for (const t of threads) {
        if (panel.dataset.channel && t.channel !== panel.dataset.channel) continue;
        if (!t.name.toLowerCase().includes(filter.trim().toLowerCase())) continue;
        if ((listFilter === "group" && !t.isGroup) || (listFilter === "private" && t.isGroup)) continue;
        const last = t.messages.at(-1);
        const row = control(null,"chat-thread");
        row.setAttribute("aria-pressed",String(t.id === current));
        const info = element("span","chat-thread-info"), top = element("span","chat-thread-top");
        const date = last && new Date(last.time);
        const stamp = date && (calendar.format(date) === calendar.format(new Date()) ? clock.format(date) : date.toLocaleDateString("zh-HK",{timeZone:"Asia/Hong_Kong",month:"numeric",day:"numeric"}));
        top.append(element("strong",null,t.name),element("time",null,stamp));
        const snippet = (last?.outgoing ? "你：" : t.isGroup && last?.author ? last.author + "：" : "") + (last?.text || "");
        info.append(top,element("small",null,snippet));
        row.append(avatar(t),info);
        row.onclick = () => {
          const onList = new URL(location.href).searchParams.get("sourceChat") === "list";
          const depth = history.state?.sourcePage?.depth || 0;
          const addEntry = onList && depth > 0;
          navigate(t.routeId,[],addEntry ? depth + 1 : depth,!addEntry);
          drawRoute();
          (narrow.matches ? back : rail.querySelector('.chat-thread[aria-pressed="true"]'))?.focus({preventScroll:true});
        };
        list.append(row);
      }
      if (!list.childElementCount) list.append(element("p","chat-empty","沒有符合的對話。"));
    }
    search.oninput = () => { filter = search.value; update(); };
    update();
  }
  dock.onclick = event => {
    const selected = event.target.closest("button[data-wa-view]");
    if (!selected) return;
    const view = selected.dataset.waView;
    if (view === "對話") { drawList(rail); return; }
    for (const button of dock.querySelectorAll("button")) button.setAttribute("aria-pressed",String(button === selected));
    const info = {
      通話:"聊天記錄未提供通話資料。", 動態:"聊天記錄未提供動態。", 已加星號:"聊天記錄未提供星號資料。",
      已封存:"聊天記錄未提供封存狀態。", 設定:"原聊天以唯讀方式顯示。", 個人檔案:"聊天記錄未提供 WhatsApp 個人檔案。",
    };
    rail.replaceChildren(element("h3","chat-rail-heading",view),element("p","chat-empty",info[view]));
  };
  back.onclick = () => {
    const depth = history.state?.sourcePage?.depth || 0;
    if (depth > 1) history.back();
    else {
      navigate("list",[],depth,true);
      drawRoute();
    }
  };
  fold.onclick = close;
  panel.addEventListener("cancel", event => { event.preventDefault(); close(); });
  window.addEventListener("popstate",sync);
  narrow.addEventListener("change",drawRoute);
  drawer = {open, destroy() {
    ticket++;
    window.removeEventListener("popstate",sync);
    narrow.removeEventListener("change",drawRoute);
    if (panel.open) panel.close();
    for (const entry of editorEntries) entry.remove();
    mobileEntry?.remove(); tab.remove(); panel.remove();
  }};
  addMobileEntry();
  window.mobileShellReady?.then(addMobileEntry);
  sync();
}
export function openSourceChat(ids, from, channel) {
  mountChatDrawer();
  return drawer?.open(ids, from, channel);
}
export function resetChatDrawer() {
  drawer?.destroy();
  drawer = undefined;
}
