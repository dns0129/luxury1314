import {openSourceChat} from "../chat-drawer.js";
import {openMessageSummary, openDemoInquiryChat, closeMessageSummary} from "../message-summary.js";
const categoryNames = {inquiry:"詢價", received:"收到詢價", purchase_invite:"發出採購邀請"};
const priorityNames = {urgent:"緊急", high:"優先", normal:"一般"};
const sourceNames = {ai:"客戶 AI", manual:"店員手動", legacy:"歷史記錄"};
const priorityRank = {urgent:0, high:1, normal:2};
const caseNames = {waiting: "等貨", review: "核貨中", sent: "待客回覆", booked: "已約看", closed: "已結束"};
const stockNames = {pending: "待核實", available: "可約看", held: "已留貨", sold: "已售出"};
const priceNames = {unknown: "待確認", trade: "同行價", retail: "可直接報客"};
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
const amount = (value, currency) => Number(value) > 0 ? (currency || "") + " " + Number(value).toLocaleString("en-HK",{maximumFractionDigits:2}) : "待確認";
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
  let data, activeId = "", draft = null, busy = false, note = "", noteError = false;
  const selected = new Map();
  const demoReplies = new Map();
  const filters = {owner:"", status:"", category:"", priority:"", source:""};
  let casePage = 0;
  const casesPerPage = 6;
  const matches = (c, ignored) => Object.entries(filters).every(([key,value]) => key === ignored || !value || c[key] === value);
  const visibleCases = () => data.cases.filter(c => matches(c)).sort((a,b) =>
    priorityRank[a.priority] - priorityRank[b.priority] || Date.parse(b.time) - Date.parse(a.time));
  const limited = () => !owner || data?.limited === true;
  const active = () => data?.cases.find(c => c.id === activeId);
  const linked = lot => lot.caseIds?.includes(activeId);
  const eligible = lot => active()?.status !== "closed" && linked(lot) && lot.status === "available" && !lot.duplicateOf && !lot.suspectedDuplicateOf &&
    lot.pricedCaseId === activeId && Number(lot.clientAmount) > 0 && !!lot.verifiedAt;
  const dialog = document.createElement("dialog");
  dialog.id = "flowTask";
  dialog.className = "flow-dialog";
  dialog.setAttribute("aria-labelledby","flowDialogTitle");
  root.after(dialog);
  let dialogTask = null, dialogLot = null, newCasePending = false;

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
    for (const [id, rev] of selected) {
      const lot = data.lots.find(l => l.id === id);
      if (!lot || !eligible(lot) || lot.revision !== rev) {
        selected.delete(id);
        draft = null;
      }
    }
  }
  function sourceButton(lot, full = false) {
    return '<button type="button" class="chat-original" data-action="' + (full ? "chat" : "source-summary") +
      '" data-id="' + esc(lot.id) + '">' + (full ? "查看原聊天" : "來源摘要") + '</button>';
  }
  function caseBadges(c) {
    return '<span class="flow-classification"><span class="flow-priority" data-priority="' + esc(c.priority) + '">' +
      esc(priorityNames[c.priority]) + '</span><span class="flow-kind">' + esc(categoryNames[c.category]) + '</span></span>';
  }
  function lotHistory(lot) {
    const entries = lot.history || [];
    if (!entries.length) return "";
    return '<details class="flow-source"><summary>變更記錄（' + entries.length + '）</summary><ol class="flow-messages">' +
      entries.slice().reverse().map(v => '<li><time>' + esc(when(v.at)) + '</time><p>' + esc(v.reason) + '</p><small>變更前 · ' +
        esc(stockNames[v.status] || v.status) + ' · ' + esc(amount(v.tradeAmount,v.currency)) + '</small></li>').join("") + '</ol></details>';
  }
  function table() {
    const lots = data.lots.filter(linked);
    if (!lots.length) return '<p class="flow-empty">暫無匹配貨源。可匯入新群聊，再為這宗詢價巡查。</p>';
    return '<table class="flow-table"><caption class="sr-only">這宗詢價的候選貨源</caption><thead><tr><th scope="col">報客</th><th scope="col">款式及來源</th><th scope="col">貨況</th><th scope="col">同行報價</th><th scope="col">確認客價</th><th scope="col">操作</th></tr></thead><tbody>' +
      lots.map(l => {
        const raw = data.messages.filter(m => l.sourceIds.includes(m.id));
        const source = raw.slice().sort((a,b) => Date.parse(a.time)-Date.parse(b.time))[0];
        const history = lotHistory(l);
        const label = [l.product, l.stockRef].filter(Boolean).join(" · ");
        return '<tr><td data-label="報客"><input type="checkbox" class="flow-select" data-lot="' + esc(l.id) + '" aria-label="選擇' + esc(label) + '"' + (eligible(l) ? "" : " disabled") + (selected.has(l.id) ? " checked" : "") + '></td>' +
          '<td data-label="款式及來源"><strong>' + esc(label) + '</strong><small>' + esc(source ? source.group + " · " + source.author : "待核來源") + '</small>' + sourceButton(l) + history + '</td>' +
          '<td data-label="貨況">' + status(l.status,stockNames) + ((l.duplicateOf || l.suspectedDuplicateOf) ? '<small>' + (l.duplicateOf ? "店員已確認同貨" : "疑似同貨，待核實") + '</small>' : "") + '<small>最近核貨：' + esc(when(l.verifiedAt || l.history?.filter(v => v.reason?.startsWith("店員核貨")).at(-1)?.at)) + '</small></td>' +
          '<td data-label="同行報價">' + esc(amount(l.tradeAmount,l.currency)) + '<small>' + esc(priceNames[l.priceType] || "待確認") + '</small><small>原報價：' + esc(when(source?.time)) + '</small></td>' +
          '<td data-label="確認客價">' + esc(l.pricedCaseId === activeId ? amount(l.clientAmount,l.currency) : "待確認") + '</td>' +
          '<td data-label="操作">' + button("核貨","verify","secondary",'data-id="' + esc(l.id) + '" aria-label="核貨 ' + esc(label) + '"') + '</td></tr>';
      }).join("") + '</tbody></table>';
  }
  function reportPanel() {
    const c = active();
    const reports = data.reports.filter(r => r.caseId === c.id).slice().sort((a,b) => String(b.sentAt).localeCompare(String(a.sentAt)));
    return '<div class="flow-heading"><h3>客戶報價</h3><span class="flow-muted">收件人 · ' + esc(c.customer) + '</span></div>' +
      '<p class="flow-muted">' + (selected.size ? '已選 ' + selected.size + ' 件已核貨源。' : '請在上方選擇已核實、可約看及已確認客價的貨源。') + '</p>' +
      '<div class="flow-actions">' + button("預覽報價","preview","secondary",selected.size ? "" : "disabled") + button("用 Pi 整理報價","ai","secondary",selected.size ? "" : "disabled") + '</div>' +
      (draft ? '<div class="flow-draft"><h4>發送前核對 · ' + esc(c.customer) + '</h4><p class="report-text">' + esc(draft.text) + '</p>' + button("確認投遞模擬收件箱","send","primary") + '</div>' : "") +
      '<details class="flow-mailbox"><summary>模擬客戶收件箱（' + reports.length + '）</summary>' +
      (reports.length ? reports.map(r => '<article><small>' + esc(when(r.sentAt)) + (r.legacy ? " · 歷史報告" : "") + '</small><p class="report-text">' + esc(r.text) + '</p></article>').join("") : '<p class="flow-muted">這宗詢價暫未投遞報價。</p>') + '</details>';
  }
  function caseDetail(c) {
    const appointment = c.appointment ? when(c.appointment) : "";
    const stock = limited() ? "" :
      '<section class="flow-section"><div class="flow-heading"><h3>貨源核對</h3>' + button("用 Pi 巡查群聊","scan","primary",c.status === "closed" ? "disabled" : "") +
      '</div>' + table() + '</section><section id="flowReport" class="flow-section">' + reportPanel() + '</section>';
    return '<div class="flow-case-overview"><div class="flow-heading"><div><p class="flow-muted">' + esc(c.customer) + ' · 負責人 ' + esc(c.owner || "待分配") +
      '</p><h2>' + esc(c.product) + '</h2></div>' + status(c.status,caseNames) + '</div>' + caseBadges(c) +
      '<div class="flow-actions">' + button("詢價摘要","request","secondary") + button("編輯標籤及跟進","follow","secondary") + '</div>' +
      summary([["登記來源",sourceNames[c.source]],["必要條件",c.required],["客戶偏好",c.preferences],...(appointment ? [["約看時間（香港）",appointment]] : [])]) +
      (c.notice ? '<p class="flow-notice">' + esc(c.notice) + '</p>' : "") + '</div>' + stock;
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
      selected.clear();
      draft = null;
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
      (limited() ? "" : button("匯入群聊","import","secondary")) + '</div>' +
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
  function startDialog(action, id) {
    if (dialog.open) return;
    dialogTask = action;
    dialogLot = null;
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
    } else {
      const lot = data.lots.find(item => item.id === id);
      if (!lot || !linked(lot)) return;
      dialogLot = {id: lot.id, revision:lot.revision};
      title = "核實貨況及客價";
      const same = Object.fromEntries(data.lots.filter(item => item.id !== lot.id && !item.duplicateOf).map(item =>
        [item.id, [item.product,item.stockRef,data.messages.find(m => item.sourceIds.includes(m.id))?.group].filter(Boolean).join(" · ")]));
      contents = '<p class="flow-muted">報價給 ' + esc(c.customer) + ' · ' + esc(c.product) + '</p>' +
        sourceButton(lot,true) +
        '<fieldset class="flow-fieldset"><legend>內部核貨及採購條款</legend>' +
        field("貨品款式","product",lot.product,{required:true}) +
        field("貨況","status",lot.status,{choices:stockNames}) +
        field("報價幣種","currency",lot.currency || "",{attrs:'placeholder="HKD" maxlength="3" pattern="[A-Za-z]{3}"'}) +
        field("群內價格性質","priceType",lot.priceType || "unknown",{choices:priceNames}) +
        field("群內報價","tradeAmount",lot.tradeAmount,{type:"number",attrs:'min="0.01" step="0.01"'}) +
        field("內部核貨備註","evidence",lot.evidence,{multi:true}) +
        field("同貨參照","duplicateOf",lot.duplicateOf || lot.suspectedDuplicateOf || "",{choices:{"":"獨立貨源",...same}}) +
        '<label class="flow-duplicate"><input type="checkbox" name="duplicateConfirmed"' + (lot.duplicateOf ? ' checked' : '') + '> 店員已核實為同一件貨</label></fieldset>' +
        '<fieldset class="flow-fieldset"><legend>客戶可見的報價資料</legend>' +
        field("確認給此客戶的售價","clientAmount",lot.pricedCaseId === activeId ? lot.clientAmount : "",{type:"number",attrs:'min="0.01" step="0.01"'}) +
        field("成色、配件及瑕疵","condition",lot.condition,{multi:true}) +
        field("成色依據","verificationSource",lot.verificationSource || "peer",{choices:{peer:"同行描述",store:"門店核實"}}) +
        field("實拍及待補相片","photoNotes",lot.photoNotes,{multi:true}) +
        field("可約看日期及安排","availability",lot.availability,{attrs:'placeholder="請用具體日期及時間"'}) + '</fieldset>';
    }
    const submitName = {case:"建立詢價",import:"匯入群聊",verify:"儲存核貨結果",follow:"儲存跟進"}[action];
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
    if (dialogTask === "verify") {
      get("duplicateConfirmed").disabled = !get("duplicateOf").value;
      if (get("duplicateConfirmed").disabled) get("duplicateConfirmed").checked = false;
      const available = get("status").value === "available" && !get("duplicateOf").value;
      for (const n of ["currency","tradeAmount","clientAmount","condition","availability"]) get(n).required = available;
    }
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
        draft = null;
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
    if (action === "priority") {
      filters.priority = el.dataset.priority;
      filterChanged();
      root.querySelector('.flow-priority-filters [aria-pressed="true"]')?.focus({preventScroll:true});
    } else if (action === "source-summary") {
      const lot = data.lots.find(item => item.id === id);
      if (!lot) return;
      const raw = data.messages.filter(m => lot.sourceIds.includes(m.id)).sort((a,b) => Date.parse(b.time)-Date.parse(a.time));
      openMessageSummary({title:lot.product, subtitle:"貨源摘要", messages:raw.slice(0,3).map(m => ({author:m.author,text:m.text,time:m.time})),
        facts:[["群組",raw[0]?.group || "待核來源"],["貨況",stockNames[lot.status]]],openFull:() => openSourceChat(lot.sourceIds,el)},el);
    } else if (action === "chat") {
      const lot = data.lots.find(item => item.id === id);
      if (lot) openSourceChat(lot.sourceIds,el);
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
      selected.clear();
      draft = null;
      showNote("");
      render();
      root.querySelector('[aria-current="true"]')?.focus({preventScroll:true});
    } else if (["case","import","verify","follow"].includes(action)) {
      startDialog(action, id);
    } else if (action === "scan") {
      run("Pi 正在核對客戶要求與群聊記錄…", async () => {
        const result = await api("/flow/scan",{caseId:activeId});
        draft = null;
        await fetchState();
        showNote("巡查完成。匹配 " + (result.matched ?? 0) + " 件，新增 " + (result.added ?? 0) + " 件，更新 " + (result.updated ?? 0) + " 件。");
        render();
      });
    } else if (action === "preview" || action === "ai") {
      run(action === "ai" ? "Pi 正在整理對客報價…" : "正在準備客戶報價…", async () => {
        const lots = [...selected].map(([id,revision]) => ({id,revision}));
        const result = await api("/flow/preview",{caseId:activeId,lots,ai:action === "ai"});
        draft = result.draft;
        showNote("報價草稿已備妥，請核對收件人及內容。");
        render();
        root.querySelector(".flow-draft")?.scrollIntoView({block:"nearest"});
      });
    } else if (action === "send" && draft) {
      run("正在投遞模擬客戶收件箱…", async () => {
        const {added} = await api("/flow/send",{caseId:activeId,draftId:draft.id});
        selected.clear();
        draft = null;
        await fetchState();
        showNote(added === false ? "這份報價已在模擬收件箱內。" : "已投遞至" + active().customer + "的模擬收件箱。");
        render();
      });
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
      return;
    }
    if (!e.target.matches("[data-lot]")) return;
    const lot = data.lots.find(l => l.id === e.target.dataset.lot);
    if (!lot || !eligible(lot)) return;
    if (e.target.checked) selected.set(lot.id,lot.revision);
    else selected.delete(lot.id);
    draft = null;
    showNote("");
    root.querySelector("#flowReport").innerHTML = reportPanel();
  });
  dialog.addEventListener("cancel",e => { if (busy) e.preventDefault(); });
  dialog.addEventListener("click",e => {
    const el = e.target.closest("[data-action]");
    if (!el || busy) return;
    if (el.dataset.action === "chat" && dialogLot) {
      const lot = data.lots.find(item => item.id === dialogLot.id);
      if (lot) openSourceChat(lot.sourceIds,el);
    }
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
    if (task === "verify") payload = {...values,caseId:activeId,lotId:dialogLot.id,revision:dialogLot.revision,
      duplicateConfirmed:values.duplicateConfirmed === "on",currency:values.currency.trim().toUpperCase(),tradeAmount:values.tradeAmount ? Number(values.tradeAmount) : null,
      clientAmount:values.clientAmount ? Number(values.clientAmount) : null};
    run("正在儲存…",async () => {
      const result = await api("/flow/" + task,payload);
      if (task === "case") activeId = result.case.id;
      if (task === "case" || task === "follow") {
        for (const key of Object.keys(filters)) if (filters[key] && filters[key] !== result.case[key]) filters[key] = "";
      }
      draft = null;
      selected.clear();
      dialog.close();
      await fetchState();
      if (task === "case" || task === "follow") casePage = Math.max(0, Math.floor(visibleCases().findIndex(c => c.id === activeId) / casesPerPage));
      showNote(({case:"新詢價已建立。",import:"已匯入 " + (result.added ?? 0) + " 則新訊息，略過 " + (result.duplicates ?? 0) + " 則重複。可為客戶巡查群聊。",verify:"核貨結果已儲存。",follow:"跟進進度已更新。"})[task]);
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
