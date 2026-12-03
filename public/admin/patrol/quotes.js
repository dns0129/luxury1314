import {openMessageSummary, openPatrolMessageChat, openDemoInquiryChat, closeMessageSummary} from "../message-summary.js";
const categoryNames = {inquiry:"詢價", received:"收到詢價", purchase_invite:"發出採購邀請"};
const priorityNames = {urgent:"緊急", high:"優先", normal:"一般"};
const sourceNames = {auto_demo:"AI 詢價演示",ai:"客戶 AI", manual:"店員手動", legacy:"歷史記錄"};
const priorityRank = {urgent:0, high:1, normal:2};
const caseNames = {waiting: "等貨", review: "核貨中", sent: "待客回覆", booked: "已約看", closed: "已結束"};
const examples = {
  offer: [
    "[01/12/2026, 11:15] May: Hermès Kelly 25 黑色銀扣，貨號 LK228，行家價 HK$137,800，四角輕微磨痕，附盒及塵袋，12月2日下午可約睇。",
    "[01/12/2026, 11:17] 唐生: 我呢隻係黑色金扣 Kelly 25，貨號 LK301，同行價 HK$140,000。",
  ],
  forwarded: ["[01/12/2026, 11:35] 阿朗: 代 May 轉發同一件貨：Hermès Kelly 25 黑色銀扣，貨號 LK228，同行 HK$137,800，附盒塵袋。"],
  price: ["[01/12/2026, 12:30] May: 更新：貨號 LK228 黑銀 Kelly 25 的行家價改為 HK$139,000，之前的報價取消。"],
  sold: ["[01/12/2026, 13:05] May: 貨號 LK228 黑銀 Kelly 25 已售出，不再安排睇袋。"],
};
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = new Intl.DateTimeFormat("zh-HK", {timeZone:"Asia/Hong_Kong", year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
const when = value => value && Number.isFinite(Date.parse(value)) ? fmt.format(new Date(value)) : String(value || "—");
const status = (key, names) => '<span class="flow-status" data-state="' + esc(key) + '">' + esc(names[key] || key) + '</span>';
const options = (items, value) => Object.entries(items).map(([id,label]) => '<option value="' + esc(id) + '"' + (id === value ? " selected" : "") + '>' + esc(label) + '</option>').join("");
const button = (label, action, style = "", attrs = "") => '<button type="button" class="button ' + style + '" data-action="' + action + '" ' + attrs + '>' + esc(label) + '</button>';
const field = (title, name, value = "", {type = "text", choices, multi = false, required = false, attrs = ""} = {}) => {
  const props = ' name="' + name + '"' + (required ? " required" : "") + " " + attrs;
  const control = choices ? '<select' + props + '>' + options(choices,value) + '</select>' :
    multi ? '<textarea rows="3"' + props + '>' + esc(value) + '</textarea>' :
    '<input type="' + type + '"' + props + ' value="' + esc(value) + '">';
  return '<label class="flow-field"><span>' + esc(title) + '</span>' + control + '</label>';
};
const summary = rows => '<dl class="flow-summary">' + rows.map(([k,v]) => '<div><dt>' + esc(k) + '</dt><dd>' + esc(v || "—") + '</dd></div>').join("") + '</dl>';
function dateInput(value) {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return value;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms + 8 * 3600000).toISOString().slice(0,16) : "";
}

export function setupQuoteDesk(api, {session, owner}) {
  const root = document.getElementById("flowRoot");
  let data, activeId = "", busy = false, note = "", noteError = false;
  const demoReplies = new Map();
  const filters = {owner:"", status:"", category:"", priority:"", source:""};
  let casePage = 0;
  const casesPerPage = 6;
  const matches = (c, ignored) => Object.entries(filters).every(([key,value]) => key === ignored || !value || c[key] === value);
  const visibleCases = () => data.cases.filter(c => matches(c)).sort((a,b) =>
    priorityRank[a.priority] - priorityRank[b.priority] || Date.parse(b.time) - Date.parse(a.time));
  const limited = () => !owner || data?.limited === true;
  const active = () => data?.cases.find(c => c.id === activeId);
  const dialog = document.createElement("dialog");
  dialog.id = "flowTask";
  dialog.className = "flow-dialog";
  dialog.setAttribute("aria-labelledby","flowDialogTitle");
  root.after(dialog);
  let dialogTask = null, newCasePending = false;

  function showNote(text, error = false) {
    note = text;
    noteError = error;
    const area = root.querySelector(".flow-feedback");
    if (area) {
      area.classList.toggle("is-error", error);
      area.setAttribute("role",error ? "alert" : "status");
      area.textContent = text;
    }
  }
  async function fetchState() {
    data = await api("/flow");
    for (const item of data.cases) {
      item.category ||= "inquiry";
      item.priority ||= "normal";
      item.source ||= "legacy";
    }
    if (!visibleCases().some(c => c.id === activeId)) activeId = visibleCases()[0]?.id || "";
  }
  function caseBadges(c) {
    return '<span class="flow-classification"><span class="flow-priority" data-priority="' + esc(c.priority) + '">' +
      esc(priorityNames[c.priority]) + '</span><span class="flow-kind">' + esc(categoryNames[c.category]) + '</span></span>';
  }
  function caseDetail(c) {
    const appointment = c.appointment ? when(c.appointment) : "";
    const report = !limited() && c.autoInquiry;
    const internal = report ? '<section class="flow-section"><div class="flow-heading"><h3>AI 詢價內部報告</h3>' +
      button("查看詢價及回覆","auto-chat","secondary") + '</div><small>模擬 WhatsApp · ' + esc(when(report.time)) +
      '</small><p>客戶需求：' + esc(c.request) + '</p><ul>' + report.lines.map(line=>'<li>'+esc(line)+'</li>').join("") +
      '</ul><p>' + esc(report.conclusion) + '</p></section>' : "";
    return '<div class="flow-case-overview"><div class="flow-heading"><div><p class="flow-muted">' + esc(c.customer) + ' · 負責人 ' + esc(c.owner || "待分配") +
      '</p><h2>' + esc(c.product) + '</h2></div>' + status(c.status,caseNames) + '</div>' + caseBadges(c) +
      '<div class="flow-actions">' + button("詢價摘要","request","secondary") + button("編輯標籤及跟進","follow","secondary") + '</div>' +
      summary([["登記來源",sourceNames[c.source]],["必要條件",c.required],["客戶偏好",c.preferences],...(appointment ? [["約看時間（香港）",appointment]] : [])]) +
      (c.notice ? '<p class="flow-notice">' + esc(c.notice) + '</p>' : "") + '</div>' + internal;
  }
  function classifyFields(c) {
    return '<div class="flow-classify-fields">' + field("業務標籤","category",c?.category || "inquiry",{choices:categoryNames}) +
      field("優先級","priority",c?.priority || "normal",{choices:priorityNames}) + '</div>';
  }
  function filterField(key, title, labels) {
    return field(title, "filter-" + key, filters[key], {choices:{"":"全部",...labels}});
  }
  function priorityFilter() {
    const counts = {urgent:0, high:0, normal:0};
    for (const c of data.cases) if (matches(c,"priority")) counts[c.priority]++;
    const total = counts.urgent + counts.high + counts.normal;
    return '<div class="flow-priority-filters" role="group" aria-label="按優先級篩選">' +
      Object.entries({"":"全部",...priorityNames}).map(([id,label]) => '<button type="button" data-action="priority" data-priority="' + id +
        '" aria-pressed="' + String(filters.priority === id) + '">' + label + ' <strong>' + (id ? counts[id] : total) + '</strong></button>').join("") + '</div>';
  }
  function filterChanged() {
    casePage = 0;
    const visible = visibleCases();
    if (!visible.some(c => c.id === activeId)) {
      activeId = visible[0]?.id || "";
    }
    showNote("");
    render();
  }
  function render() {
    if (!data) return;
    const cases = visibleCases();
    const c = cases.find(c => c.id === activeId);
    const chat = document.querySelector(".inquiry-chat");
    if (chat && chat.dataset.caseId !== c?.id) closeMessageSummary(false);
    const pages = Math.ceil(cases.length / casesPerPage);
    casePage = Math.min(casePage, Math.max(0, pages - 1));
    const visible = cases.slice(casePage * casesPerPage, (casePage + 1) * casesPerPage);
    const pager = pages > 1 ? '<nav class="flow-pager" aria-label="詢價個案分頁">' +
      button("上一頁","prev-cases","secondary",casePage ? "" : "disabled") +
      '<span>' + (casePage + 1) + ' ／ ' + pages + '</span>' +
      button("下一頁","next-cases","secondary",casePage + 1 < pages ? "" : "disabled") + '</nav>' : "";
    const owners = [...new Set(data.cases.map(c => c.owner).filter(Boolean))];
    root.innerHTML = '<div class="flow-shell"><div class="flow-toolbar"><h2>詢價案件</h2>' +
      (limited() ? "" : ('<div class="flow-actions"><select id="autoScenario" aria-label="自動詢價演示款式"><option value="gold">金棕 Lindy 26 · 比價</option><option value="grey">大象灰 Lindy 26 · 缺貨</option></select>' + button("演示 AI 自動詢價","auto-demo","primary") + button("匯入群聊","import","secondary") + '</div>')) + '</div>' +
      '<p class="flow-feedback' + (noteError ? " is-error" : "") + '" role="' + (noteError ? "alert" : "status") + '">' + esc(note) + '</p>' +
      priorityFilter() + '<div class="flow-layout"><aside class="flow-queue"><div class="flow-heading"><h3>案件列表</h3><span>' + cases.length + ' 宗</span></div>' +
      '<div class="flow-queue-filters">' + filterField("category","業務標籤",categoryNames) + filterField("status","跟進進度",caseNames) +
      filterField("source","登記來源",sourceNames) + (owner ? filterField("owner","負責人",Object.fromEntries(owners.map(name => [name,name]))) : "") +
      '</div><div class="flow-cases">' + visible.map(item => '<button type="button" class="flow-case" data-action="switch" data-id="' +
        esc(item.id) + '"' + (item.id === activeId ? ' aria-current="true"' : "") + '><strong>' + esc(item.customer) + '</strong>' +
        status(item.status,caseNames) + '<span>' + esc(item.product) + '</span>' + caseBadges(item) +
        (item.notice ? '<small>' + esc(item.notice) + '</small>' : "") + '</button>').join("") +
      '</div>' + pager + '</aside><article class="flow-main">' + (c ? caseDetail(c) : '<p class="flow-empty">' +
      (data.cases.length ? '這個篩選沒有符合的詢價。' : '尚未有詢價案件，可手動登記。') + '</p>') + '</article></div></div>';
  }
  function startDialog(action) {
    if (dialog.open) return;
    dialogTask = action;
    const c = active();
    let title, contents;
    if (action === "case") {
      title = "手動登記詢價";
      contents = classifyFields() + field("客戶稱呼","customer","",{required:true}) + field("款式","product","",{required:true}) +
        field("詢價原文","request","",{multi:true,required:true}) + field("必須符合","required","",{attrs:'placeholder="例如 黑色、銀扣、25 號"'}) +
        field("客戶偏好","preferences","",{attrs:'placeholder="例如 優先附盒及塵袋"'}) + field("負責人","owner",session.username,{required:true,attrs:owner ? "" : "readonly"});
    } else if (action === "import") {
      title = "匯入脫敏 WhatsApp 群聊";
      contents = '<div class="flow-actions">' + button("填入報價示例","sample","secondary",'data-id="offer"') + button("填入同貨轉發","sample","secondary",'data-id="forwarded"') + button("填入改價示例","sample","secondary",'data-id="price"') + button("填入售出示例","sample","secondary",'data-id="sold"') + '</div>' +
        field("群組名稱","group","",{required:true}) + field("選擇 WhatsApp 文字檔（可選）","file","",{type:"file",attrs:'accept=".txt,text/plain"'}) +
        field("群聊原文（香港時間，日／月／年）","text","",{multi:true,required:true,attrs:'placeholder="[01/12/2026, 11:15] May: 黑銀 Kelly 25，有盒及塵袋。"'});
    } else if (action === "follow") {
      title = "編輯標籤及跟進";
      const states = {...caseNames};
      if (limited() && c.status !== "sent") delete states.sent;
      contents = classifyFields(c) + field("負責人","owner",c.owner,{required:true,attrs:owner ? "" : "readonly"}) +
        field("進度","status",c.status,{choices:states}) +
        field("約看時間（香港）","appointment",dateInput(c.appointment),{type:"datetime-local"});
    }
    const submitName = {case:"建立詢價",import:"匯入群聊",follow:"儲存跟進"}[action];
    dialog.innerHTML = '<form class="flow-form"><div class="flow-heading"><h2 id="flowDialogTitle">' + esc(title) + '</h2>' + button("關閉","cancel","secondary") + '</div>' +
      contents + '<p class="flow-dialog-error" role="alert"></p><div class="flow-actions"><button type="submit" class="button primary">' + submitName + '</button></div></form>';
    syncFields();
    dialog.showModal();
  }
  function syncFields() {
    const form = dialog.querySelector("form");
    if (!form) return;
    const get = n => form.elements.namedItem(n);
    if (dialogTask === "follow") get("appointment").required = get("status").value === "booked";
  }

  async function run(message, work, inDialog = false) {
    if (busy) return;
    busy = true;
    if (!data) root.innerHTML = '<p class="flow-feedback" role="status"></p>';
    const controls = [...root.querySelectorAll("button:enabled, input:enabled, select:enabled"),
      ...(inDialog ? dialog.querySelectorAll("button:enabled, input:enabled, select:enabled, textarea:enabled") : [])];
    for (const control of controls) control.disabled = true;
    showNote(message);
    if (inDialog) dialog.querySelector(".flow-dialog-error").textContent = message;
    try {
      await work();
    } catch (error) {
      showNote(error.message, true);
      if (inDialog && dialog.open) dialog.querySelector(".flow-dialog-error").textContent = error.message;
      if (inDialog && /更新|重載|重新核對|重新載入/.test(error.message)) {
        try {
          await fetchState();
          render();
          if (dialog.open) dialog.querySelector(".flow-dialog-error").textContent = error.message + "。輸入內容已保留；關閉並重開可查看最新版本。";
        } catch { /* Leave the entered fields available while the server is offline. */ }
      }
      if (!inDialog) {
        try { await fetchState(); } catch { /* Preserve the operation error for retry. */ }
        render();
      }
    } finally {
      busy = false;
      for (const control of controls) control.disabled = false;
    }
  }
  root.addEventListener("click", e => {
    const el = e.target.closest("[data-action]");
    if (!el || busy) return;
    const {action,id} = el.dataset;
    if (action === "auto-demo") {
      const scenario = root.querySelector("#autoScenario").value;
      run("正在模擬詢價及整理同行回覆…",async () => {
        const result = await api("/flow/auto-demo",{scenario});
        for (const key of Object.keys(filters)) filters[key] = "";
        activeId = result.caseId;
        await fetchState();
        casePage = Math.floor(visibleCases().findIndex(c=>c.id===activeId)/casesPerPage);
        showNote(result.reused ? "已開啟此場景的演示報告。" : active().notice);
        render();
        root.closest("#quoteDesk").classList.add("staff-case-open");
        root.querySelector("#autoScenario").value = scenario;
        root.querySelector('[data-action="auto-chat"]').scrollIntoView({block:"nearest"});
      });
    } else if (action === "auto-chat") {
      const id = active().autoInquiry.sourceIds[0];
      const group = data.messages.find(m=>m.id===id)?.group || "同行詢價";
      openPatrolMessageChat({title:group,channel:"WhatsApp",
        load:() => api("/chats?messageId=" + encodeURIComponent(id))},el);
    } else if (action === "priority") {
      filters.priority = el.dataset.priority;
      filterChanged();
      root.querySelector('.flow-priority-filters [aria-pressed="true"]')?.focus({preventScroll:true});
    } else if (action === "prev-cases" || action === "next-cases") {
      casePage += action === "next-cases" ? 1 : -1;
      render();
      root.querySelector('.flow-pager button:enabled')?.focus({preventScroll:true});
    } else if (action === "request") {
      const c = active();
      if (!c) return;
      const customerChat = owner && c.conversationId ? () => {
        const url = new URL("../",location.href);
        url.hash = "conversations";
        url.searchParams.set("chat",c.conversationId);
        location.assign(url);
      } : undefined;
      if (data.demoChat === true) {
        if (!demoReplies.has(c.id)) demoReplies.set(c.id,[]);
        openDemoInquiryChat({item:c,replies:demoReplies.get(c.id),openFull:customerChat},el);
        return;
      }
      openMessageSummary({title:c.customer,subtitle:c.product,messages:[{author:c.customer,text:c.request,time:c.time}],
        facts:[["業務標籤",categoryNames[c.category]],["優先級",priorityNames[c.priority]],["登記來源",sourceNames[c.source]]],
        openFull:customerChat},el);
    } else if (action === "switch") {
      if (id === activeId) return;
      activeId = id;
      showNote("");
      render();
      root.querySelector('[aria-current="true"]')?.focus({preventScroll:true});
    } else if (["case","import","follow"].includes(action)) {
      startDialog(action);
    }
  });
  root.addEventListener("change", e => {
    if (e.target.name.startsWith("filter-")) {
      const filter = e.target.name.slice(7);
      if (Object.hasOwn(filters,filter)) {
        filters[filter] = e.target.value;
        filterChanged();
        root.querySelector('[name="filter-' + filter + '"]')?.focus({preventScroll:true});
      }
    }
  });
  dialog.addEventListener("cancel",e => { if (busy) e.preventDefault(); });
  dialog.addEventListener("click",e => {
    const el = e.target.closest("[data-action]");
    if (!el || busy) return;
    if (el.dataset.action === "cancel") dialog.close();
    if (el.dataset.action === "sample") {
      const fields = dialog.querySelector("form").elements;
      fields.group.value = el.dataset.id === "forwarded" ? "九龍寄賣轉發群" : "尖沙咀同行樣例群";
      fields.text.value = examples[el.dataset.id].join("\n");
    }
  });
  dialog.addEventListener("change", async e => {
    syncFields();
    if (e.target.name === "file" && e.target.files?.[0]) {
      const form = e.target.form;
      try {
        const file = e.target.files[0];
        if (file.size > 1024 * 1024) throw Error("請選擇 1 MB 以內的群聊文字檔。");
        form.elements.text.value = await file.text();
      } catch (err) { dialog.querySelector(".flow-dialog-error").textContent = err.message; }
    }
  });
  dialog.addEventListener("submit",e => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.target));
    let payload = values;
    const task = dialogTask;
    if (task === "import") payload = {group:values.group,text:values.text};
    if (task === "follow") payload = {...values,caseId:activeId,revision:active().revision,appointment:values.appointment ? values.appointment + ":00+08:00" : ""};
    run("正在儲存…",async () => {
      const result = await api("/flow/" + task,payload);
      if (task === "case") activeId = result.case.id;
      if (task === "case" || task === "follow") {
        for (const key of Object.keys(filters)) if (filters[key] && filters[key] !== result.case[key]) filters[key] = "";
      }
      dialog.close();
      await fetchState();
      if (task === "case" || task === "follow") casePage = Math.max(0, Math.floor(visibleCases().findIndex(c => c.id === activeId) / casesPerPage));
      showNote(({case:"新詢價已建立。",import:"已匯入 " + (result.added ?? 0) + " 則新訊息，略過 " + (result.duplicates ?? 0) + " 則重複。",follow:"跟進進度已更新。"})[task]);
      render();
      if (task === "case" && document.documentElement.classList.contains("staff-phone")) root.closest("#quoteDesk").classList.add("staff-case-open");
    },true);
  });
  return async function load(manual = false) {
    if (dialog.open) return;
    if (manual) newCasePending = true;
    if (busy) return;
    await run("正在讀取詢價工作台…",async () => {
      await fetchState();
      showNote("");
      render();
    });
    if (newCasePending && data && !noteError && !root.closest("#quoteDesk").hidden) startDialog("case");
    newCasePending = false;
    if (!data) {
      root.innerHTML = '<p class="flow-feedback is-error" role="alert">' + esc(note || "無法讀取詢價工作台，請重新整理。") + '</p>';
    }
  };
}
