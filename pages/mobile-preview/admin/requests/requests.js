import { dateFormat, labels, node, requestFacts, requestHistory, stateLabel } from "./request-view.js";
import { resizePhoto } from "../photo.js";

const $ = (selector) => document.querySelector(selector);
const preview = document.documentElement.hasAttribute("data-pages-preview");
const form = $("#form");
const editor = $("#editor");
const fields = form.elements;
const params = new URLSearchParams(location.search);
let skuScope = params.get("sku")?.trim().toUpperCase() || "";
let items = [];
let session;
let selected = "";
let editing;
let latestLoad = 0;
let submitting = false;

function button(text, className, handler) {
  const el = node("button", text, className);
  el.type = "button";
  el.addEventListener("click", handler);
  return el;
}
function active(item) {
  return item.status === "pending" || item.status === "confirmed";
}
function matchesStatus(item, filter) {
  if (filter === "active") return active(item);
  if (filter === "unassigned") return active(item) && !item.assignee;
  if (filter === "handoff") return item.history.some(entry => entry.action === "handoff");
  return !filter || item.status === filter;
}
async function api(path, options) {
  if (preview) throw Error("公開預覽只供查閱。");
  const response = await fetch(path, {cache: "no-store", ...options});
  if (response.status === 401) {
    if (window.staffSignIn) window.staffSignIn();
    else location.replace("../");
    throw Error("請先登入工作台。");
  }
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "未能讀取工作單。");
  return data;
}
async function reload() {
  const ticket = ++latestLoad;
  const result = await api("/api/admin/requests");
  if (ticket !== latestLoad) return;
  items = result.items;
  render();
}
function row(item) {
  const control = button("", "conversation-row", () => {
    selected = item.id;
    render();
    $("#inbox").classList.add("has-selection");
    if (document.documentElement.classList.contains("staff-phone") || matchMedia("(max-width:650px)").matches) $("#detail .mobile-back").focus({preventScroll: true});
    else $("#list .selected")?.focus({preventScroll: true});
  });
  const chosen = selected === item.id;
  control.classList.toggle("selected", chosen);
  control.setAttribute("aria-pressed", String(chosen));
  const avatar = node("span", item.kind === "photo" ? "圖" : "約", "visitor-avatar");
  avatar.setAttribute("aria-hidden", "true");
  const body = node("div", "", "row-body");
  const top = node("div", "", "row-top");
  top.append(node("strong", item.sku), node("time", dateFormat.format(new Date(item.updatedAt))));
  body.append(top, node("p", item.note || labels[item.kind], "row-title"), node("p", item.assignee || "待分派", "row-preview"), node("span", stateLabel(item), "row-tag"));
  control.append(avatar, body);
  return control;
}
function render() {
  const query = $("#search").value.trim().toLowerCase();
  const list = items.filter(item =>
    (!skuScope || item.sku === skuScope) &&
    (!$("#kindFilter").value || item.kind === $("#kindFilter").value) &&
    matchesStatus(item, $("#statusFilter").value) &&
    [item.sku, item.assignee, item.note].some(value => (value || "").toLowerCase().includes(query)));
  const current = list.find(item => item.id === selected) || list[0];
  selected = current?.id || "";
  $("#list").replaceChildren(...(list.length ? list.map(row) : [node("p", "沒有符合條件的工作單", "list-empty")]));
  $("#count").textContent = list.length + " / " + items.length + " 張";
  $("#photoMetric").textContent = items.filter(item => item.kind === "photo" && item.status === "pending").length;
  $("#pendingMetric").textContent = items.filter(item => item.kind === "appointment" && item.status === "pending").length;
  $("#confirmedMetric").textContent = items.filter(item => item.status === "confirmed").length;
  $("#unassignedMetric").textContent = items.filter(item => active(item) && !item.assignee).length;
  renderDetail(current);
}
function renderDetail(item) {
  const detail = $("#detail");
  if (!item) {
    $("#inbox").classList.remove("has-selection");
    detail.replaceChildren(node("p", preview ? "公開預覽不顯示門市工作單。" : "選擇工作單，查看進度及交班紀錄。", "list-empty"));
    return;
  }
  const content = node("div", "", "detail-content");
  const head = node("header", "", "detail-header");
  const identity = node("div", "", "detail-person");
  const back = button("←", "mobile-back icon-button", () => {
    $("#inbox").classList.remove("has-selection");
    $("#list .selected")?.focus({preventScroll:true});
  });
  back.setAttribute("aria-label", "返回工作列表");
  const title = node("div");
  title.append(node("h2", labels[item.kind]), node("p", stateLabel(item), "muted"));
  identity.append(back, title);
  const link = node("a", item.sku + " · 查貨", "request-link");
  link.href = "../products/?sku=" + encodeURIComponent(item.sku);
  head.append(identity, link);
  const body = node("div", "", "request-body");
  body.append(requestFacts(item));
  if (session && active(item)) {
    const actions = node("div", "", "request-actions");
    const action = (label, code, primary = false) => actions.append(button(label, "button " + (primary ? "primary" : "secondary"), () => openEditor(code, item)));
    if (!item.assignee) action(session.role === "staff" ? "認領工作" : "分派工作", "assign");
    if (session.role === "owner" || item.assignee === session.username) {
      if (item.kind === "photo") action("上傳補圖", "complete", true);
      else {
        action(item.status === "confirmed" ? "更改到店時間" : "確認預約", "confirm", true);
        if (item.status === "confirmed") action("登記已到店", "complete");
      }
      if (item.assignee) action("交給下一班", "handoff");
      action("取消工作單", "cancel");
    }
    body.append(actions);
  }
  body.append(node("h3", "處理紀錄"), requestHistory(item));
  content.append(head, body);
  detail.replaceChildren(content);
}
function localTime(iso) {
  return iso ? new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0,16) : "";
}
function isoTime(input) {
  return input ? new Date(input + ":00+08:00").toISOString() : "";
}
function showField(name, visible, required = false) {
  const input = fields.namedItem(name);
  input.closest("label").hidden = !visible;
  input.disabled = !visible;
  input.required = visible && required;
}
function configureForm() {
  const {action, item} = editing;
  const create = action === "create";
  const assign = action === "assign";
  const handoff = action === "handoff";
  const photo = action === "complete" && item.kind === "photo";
  showField("sku", create, true);
  showField("kind", create, true);
  showField("requestedAt", create && fields.kind.value === "appointment", true);
  showField("scheduledAt", action === "confirm", true);
  showField("assignee", create || assign || handoff, assign || handoff);
  fields.assignee.readOnly = session.role === "staff" && (assign || create);
  showField("dueAt", create || assign || handoff);
  showField("photo", photo, true);
  showField("note", true, handoff);
  $("#noteLabel").textContent = handoff ? "交班說明" : create ? "工作內容" : "內部備註（選填）";
}
function openEditor(action, item, sku = "", kind = "photo") {
  if (!session || preview || editor.open) return;
  form.reset();
  editing = {action, item, requestId: action === "create" ? crypto.randomUUID() : ""};
  fields.sku.value = sku;
  fields.kind.value = kind;
  fields.assignee.value = session.role === "staff" && ["create","assign"].includes(action) ? session.username : "";
  fields.dueAt.value = localTime(item?.dueAt);
  fields.scheduledAt.value = localTime(item?.scheduledAt || item?.requestedAt);
  const names = {create:"新增工作單", assign: session.role === "staff" ? "認領工作" : "分派工作", handoff:"交給下一班", confirm:"確認到店時間", complete:item?.kind === "photo" ? "上傳補圖" : "登記已到店", cancel:"取消工作單"};
  $("#editTitle").textContent = names[action];
  $("#context").textContent = item ? item.sku + " · " + labels[item.kind] : "";
  $("#save").textContent = action === "cancel" ? "確認取消" : names[action];
  $("#error").textContent = "";
  configureForm();
  editor.showModal();
  form.querySelector("input:enabled:not([readonly]), select:enabled, textarea:enabled")?.focus();
  if (action === "create" && !$("#skuList").childElementCount) {
    api("/api/admin/products").then(({items}) => {
      $("#skuList").replaceChildren(...items.map(product => new Option(product.name, product.sku)));
    }).catch(() => {});
  }
}
function payload() {
  const {action, item, requestId} = editing;
  const note = fields.note.value.trim();
  if (action === "create") return {sku:fields.sku.value.trim().toUpperCase(), kind:fields.kind.value, note, requestedAt:fields.requestedAt.disabled ? "" : isoTime(fields.requestedAt.value), assignee:fields.assignee.value.trim(), dueAt:isoTime(fields.dueAt.value), requestId};
  const patch = {action, revision:item.revision, note};
  if (action === "assign" || action === "handoff") {
    patch.assignee = fields.assignee.value.trim();
    patch.dueAt = isoTime(fields.dueAt.value);
  }
  if (action === "confirm") patch.scheduledAt = isoTime(fields.scheduledAt.value);
  return patch;
}
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (submitting || preview || !session) return;
  submitting = true;
  $("#save").disabled = $("#close").disabled = true;
  $("#error").textContent = "";
  const create = editing.action === "create";
  try {
    const data = payload();
    if (!fields.photo.disabled) data.image = await resizePhoto(fields.photo.files[0]);
    const url = "/api/admin/requests" + (create ? "" : "/" + encodeURIComponent(editing.item.id));
    const {item} = await api(url,{method:create ? "POST" : "PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data)});
    ++latestLoad;
    items = items.filter(old => old.id !== item.id);
    const visible = session.role === "owner" || !item.assignee || item.assignee === session.username;
    if (visible) {
      items.unshift(item);
      selected = item.id;
      if (!matchesStatus(item, $("#statusFilter").value)) $("#statusFilter").value = "";
      if (create) {
        $("#kindFilter").value = "";
        skuScope = item.sku;
        $("#search").value = item.sku;
      }
    }
    editor.close();
    render();
    if (visible) $("#inbox").classList.add("has-selection");
    $("#notice").textContent = editing.action === "handoff" ? "已交給 " + item.assignee : "工作單已儲存。";
  } catch (error) {
    $("#error").textContent = error.message;
    $("#error").focus();
  } finally {
    submitting = false;
    $("#save").disabled = $("#close").disabled = false;
  }
});
fields.kind.addEventListener("change", configureForm);
$("#close").onclick = () => editor.close();
editor.addEventListener("cancel", event => { if (submitting) event.preventDefault(); });
$("#create").onclick = () => openEditor("create", null);
$("#refresh").onclick = async () => {
  $("#refresh").disabled = true;
  try { await reload(); $("#notice").textContent = "已重新整理。"; }
  catch (error) { $("#notice").textContent = error.message; }
  finally { $("#refresh").disabled = false; }
};
$("#search").addEventListener("input", () => {
  skuScope = "";
  render();
});
$("#kindFilter").addEventListener("change", render);
$("#statusFilter").addEventListener("change", render);
if (skuScope) {
  $("#search").value = skuScope;
  $("#statusFilter").value = "";
}
if (preview) {
  $("#notice").textContent = "交班紀錄只供門市同事在正式工作台查閱。";
  $("#refresh").hidden = $("#create").hidden = true;
  render();
} else {
  try {
    session = await (window.workspaceSession || api("/api/admin/session"));
    if (!session) throw Error("登入狀態未能確認，請重新載入。");
    await reload();
    $("#create").disabled = false;
    const kind = params.get("new");
    if (["photo","appointment"].includes(kind)) {
      const clean = new URL(location.href);
      clean.searchParams.delete("new");
      history.replaceState(null, "", clean);
      openEditor("create", null, params.get("sku") || "", kind);
    }
  } catch (error) {
    $("#notice").textContent = error.message;
  }
}
