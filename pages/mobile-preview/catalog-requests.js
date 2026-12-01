import { canBook, contactLink, element, pages, productName } from "./catalog-data.js";

const byId = id => document.getElementById(id);
const dialog = byId("catalogDialog");
const form = byId("requestForm");
const note = byId("requestNote");
const time = byId("requestTime");
const feedback = byId("requestFeedback");
const list = byId("requestList");
const refresh = byId("refreshRequests");
const submit = byId("submitRequest");
const statusNames = { pending: "待跟進", confirmed: "已確認", done: "已完成", cancelled: "已取消" };
const dateFormatter = new Intl.DateTimeFormat("zh-HK", {
  timeZone: "Asia/Hong_Kong", year: "numeric", month: "numeric", day: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
let selection;
let progressVersion = 0;
let pending = false;
let lastIntent;
let visitorReady = false;
const whatsApp = element("a", "line-link", "改用 WhatsApp 查詢");
whatsApp.target = "_blank";
whatsApp.rel = "noopener noreferrer";

function nextHongKongMinute() {
  const minute = Math.floor(Date.now() / 60000) * 60000 + 60000;
  return new Date(minute + 8 * 60 * 60000).toISOString().slice(0, 16);
}

function notice(text, focus = false) {
  feedback.textContent = text;
  feedback.hidden = !text;
  if (text && focus) feedback.focus();
}

function showDialog(title) {
  progressVersion++;
  byId("catalogDialogTitle").textContent = title;
  list.replaceChildren();
  notice("");
  refresh.hidden = true;
  if (!dialog.open) dialog.showModal();
}

export function openRequest(product, kind) {
  if (pages || pending || (kind === "appointment" && !canBook(product))) return;
  const appointment = kind === "appointment";
  selection = { product, kind };
  form.reset();
  form.hidden = false;
  time.disabled = !appointment;
  time.required = appointment;
  time.min = nextHongKongMinute();
  byId("timeField").hidden = !appointment;
  byId("requestProduct").hidden = false;
  byId("requestProduct").textContent = productName(product) + " · " + product.sku;
  byId("requestNoteLabel").textContent = appointment ? "備註（選填）" : "想看的細節（選填）";
  byId("requestHelp").textContent = (appointment ? "到店時間由門市確認。 " : "") +
    "提交後，可在此瀏覽器查看跟進結果。";
  updateContactLink();
  showDialog(appointment ? "預約看貨" : "申請補圖");
  (appointment ? time : note).focus();
}

function updateContactLink() {
  if (!selection) return;
  const { product, kind } = selection;
  const url = new URL(contactLink(product));
  const lines = ["你好，我想" + (kind === "photo" ? "申請補圖" : "預約看貨") +
    "：" + productName(product) + "（貨號 " + product.sku + "）"];
  if (kind === "appointment" && time.value) lines.push("期望到店時間（香港）：" + time.value.replace("T", " "));
  if (note.value.trim()) lines.push(note.value.trim());
  url.searchParams.set("text", lines.join("\n"));
  whatsApp.href = url.href;
}

function caseRow(item) {
  const name = item.kind === "photo" ? "補圖" : "預約看貨";
  const row = element("article", "request-entry");
  const title = element("h3", "", item.sku + " · " + name);
  row.append(title, element("p", "", statusNames[item.status] || "待確認"));
  if (item.note) row.append(element("p", "request-note", item.note));
  for (const [date, label] of [[item.createdAt, "提交"], [item.requestedAt, "期望到店"], [item.scheduledAt, "門市確認時間"]]) {
    if (date) row.append(element("p", "request-date", label + "（香港） · " + dateFormatter.format(new Date(date))));
  }
  if (item.hasPhoto) {
    const link = element("a", "line-link", "查看門市補圖");
    link.href = "/api/requests/" + encodeURIComponent(item.id) + "/photo";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    row.append(link);
  }
  return row;
}

async function fetchJSON(path, options = {}) {
  const response = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(15000), ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "服務暫時未能處理，請稍後再試。");
  return data;
}

async function showProgress() {
  if (pending) return;
  selection = null;
  form.hidden = true;
  byId("requestProduct").hidden = true;
  showDialog("補圖及預約進度");
  refresh.hidden = false;
  refresh.disabled = true;
  const version = progressVersion;
  notice("正在查閱進度…");
  try {
    const { items } = await fetchJSON("/api/requests");
    if (version !== progressVersion || !dialog.open) return;
    if (!Array.isArray(items)) throw Error("暫時未能讀取進度，請再試。");
    visitorReady = true;
    notice(items.length ? "" : "此瀏覽器暫時沒有補圖或預約記錄。");
    list.replaceChildren(...items.map(caseRow));
  } catch (error) {
    if (version === progressVersion && dialog.open) notice(error.message);
  } finally {
    if (version === progressVersion) refresh.disabled = false;
  }
}

function setBusy(value) {
  pending = value;
  submit.disabled = value;
  note.readOnly = value;
  if (selection?.kind === "appointment") time.readOnly = value;
  byId("closeCatalogDialog").disabled = value;
  submit.querySelector("span").textContent = value ? "正在提交…" : "提交申請";
}

async function submitRequest(event) {
  event.preventDefault();
  if (!selection || pending || pages) return;
  const { product, kind } = selection;
  const payload = { sku: product.sku, kind, note: note.value.trim() };
  if (kind === "appointment") {
    time.min = nextHongKongMinute();
    if (!time.reportValidity()) return;
    payload.requestedAt = new Date(time.value + "+08:00").toISOString();
  }
  // A lost response can be retried safely, even if the customer first closes this dialog.
  const signature = JSON.stringify(payload);
  if (lastIntent?.signature !== signature) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    lastIntent = { signature, id: Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("") };
  }
  setBusy(true);
  notice("");
  try {
    // Establish the visitor cookie before the first write so a lost POST can be retried.
    if (!visitorReady) {
      await fetchJSON("/api/requests");
      visitorReady = true;
    }
    const { item } = await fetchJSON("/api/requests", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, requestId: lastIntent.id }),
    });
    if (!item?.id) throw Error("未能確認是否已提交，請查看進度或重試。");
    lastIntent = null;
    form.hidden = true;
    byId("requestProduct").hidden = true;
    list.replaceChildren(caseRow(item));
    refresh.hidden = false;
    refresh.disabled = false;
    notice(kind === "appointment" ? "已提交預約，請留意門市確認時間。" : "已提交補圖申請。", true);
  } catch (error) {
    notice((error instanceof TypeError || error.name === "TimeoutError") ? "連線中斷，請查看進度或重試。" : error.message, true);
  } finally {
    setBusy(false);
  }
}

if (dialog && !pages) {
  form.append(whatsApp);
  form.addEventListener("input", updateContactLink);
  form.addEventListener("submit", submitRequest);
  byId("checkRequests").addEventListener("click", showProgress);
  refresh.addEventListener("click", showProgress);
  byId("closeCatalogDialog").addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (pending) event.preventDefault(); });
} else if (pages && byId("checkRequests")) {
  byId("checkRequests").hidden = true;
}
