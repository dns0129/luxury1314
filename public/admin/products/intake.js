import { resizePhoto } from "../photo.js";

const $ = selector => document.querySelector(selector);
const quick = $("#quickIntake");
const form = $("#quickForm");
const record = $("#intakeRecord");
const categories = { product: "商品相片", invoice: "發票", chat: "聊天截圖", other: "其他文件" };
const types = { invoice_total: "發票總額", purchase_cost: "購貨成本", sale_amount: "銷售金額", expense: "費用", deposit: "訂金", refund: "退款" };
const states = { unprocessed: "尚待處理", queued: "等候 AI 辨識", processing: "AI 正在辨識", review: "待核對", empty: "未讀到明確金額", failed: "辨識未完成", confirmed: "已確認" };
const MiB = 1024 * 1024;
let files = [], requestId, onSaved, existingItem, submitting = false;

function make(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(label, action, className = "record-button") {
  const b = make("button", label, className);
  b.type = "button";
  b.onclick = action;
  return b;
}
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 15 | 64;
  bytes[8] = bytes[8] & 63 | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-");
}
async function api(path, data) {
  const options = data === undefined ? { cache: "no-store" } :
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
  let response;
  try { response = await fetch("/api/admin/products/" + path, options); }
  catch { throw Error("未能連線，請檢查網絡後重試。"); }
  if (response.status === 401) throw Error("登入已逾時，請在另一個分頁重新登入，再回來重試。");
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(result.error || "暫未能完成，請稍後重試。");
  return result;
}
function asData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error("讀取失敗，請重新選取檔案。"));
    reader.readAsDataURL(file);
  });
}
function removeFile(entry) {
  if (submitting) return;
  files = files.filter(file => file !== entry);
  if (entry.url) URL.revokeObjectURL(entry.url);
  showFiles();
}
function showFiles() {
  const photos = $("#productFiles"), docs = $("#privateFiles");
  photos.replaceChildren();
  docs.replaceChildren();
  files.forEach(entry => {
    const { file, kind } = entry;
    const remove = button("移除", () => removeFile(entry));
    remove.setAttribute("aria-label", "移除 " + file.name);
    if (kind === "product") {
      const tile = make("div", "", "photo-tile");
      const img = make("img");
      img.src = entry.url;
      img.alt = file.name;
      tile.append(img);
      if (!existingItem?.image && !photos.children.length) tile.append(make("small", "封面"));
      remove.className = "";
      remove.replaceChildren(make("span", "×"));
      tile.append(remove);
      photos.append(tile);
    } else {
      const li = make("li");
      li.append(make("span", categories[kind] + " · " + file.name), remove);
      docs.append(li);
    }
  });
  $("#quickMessage").textContent = "";
}
function addFiles(kind, list) {
  if (submitting) return;
  const incoming = [...list];
  const products = files.filter(f => f.kind === "product").length;
  let error = "";
  if (kind === "product" && (existingItem?.images?.length || 0) + products + incoming.length > 6) error = "最多可加入 6 張商品相片。";
  if (kind !== "product" && files.length - products + incoming.length > 8) error = "最多可加入 8 份店內憑證。";
  for (const file of incoming) {
    if (kind !== "product" && !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type)) error = "憑證請選 JPG、PNG、WebP 或 PDF。";
    if (!file.size || file.size > (kind === "product" ? 15 : 4) * MiB) error = file.name + " 超出檔案大小限制或為空檔。";
  }
  if (error) { $("#quickMessage").textContent = error; return; }
  files.push(...incoming.map(file => ({ kind, file, url: kind === "product" ? URL.createObjectURL(file) : null })));
  showFiles();
}
for (const [selector, kind] of [["#pickProduct","product"], ["#takeProduct","product"], ["#pickInvoice","invoice"], ["#pickChat","chat"], ["#pickOther","other"]]) {
  $(selector).onchange = event => { addFiles(kind, event.target.files); event.target.value = ""; };
}
quick.querySelector("[data-close]").onclick = () => quick.close();
quick.addEventListener("cancel", e => { if (submitting) e.preventDefault(); });
quick.addEventListener("close", () => {
  for (const entry of files) if (entry.url) URL.revokeObjectURL(entry.url);
  files = [];
  showFiles();
});
form.elements.published.onchange = () => {
  $("#quickSubmit").textContent = existingItem ? "儲存更新" : form.elements.published.checked ? "確認上架" : "儲存草稿";
};
export function openQuickIntake(aiAvailable, callback, existing = null) {
  if (submitting) return;
  existingItem = existing;
  requestId = uuid();
  onSaved = callback;
  form.reset();
  $("#quickTitle").textContent = existing ? "補充上架資料" : "快速上架";
  $("#publishHint").textContent = existing ? "選取後在品牌官網展示。店內憑證只供後台查看。" : "開啟後以「在售」展示商品資料及相片。關閉可存為店內草稿。";
  $("#uploadPhotoHint").textContent = existing?.images?.length ? "已有 " + existing.images.length + " 張商品相片，新相片會加入現有圖集。" : "首張為封面，可加入最多 6 張。";
  form.elements.sku.readOnly = !!existing;
  if (existing) {
    for (const key of ["brand","name","price","sku","details","accessories","condition"]) form.elements[key].value = existing[key] || "";
    form.elements.published.checked = existing.published;
  }
  form.querySelector("details").open = false;
  form.elements.extractFinance.checked = aiAvailable;
  form.elements.extractFinance.disabled = !aiAvailable;
  $("#quickAiHint").textContent = aiAvailable
    ? "儲存時將發票及聊天截圖交給已設定的 AI 服務。讀出的金額會放入後台待核對。"
    : "目前未設定辨識服務。憑證仍可保存，金額可在後台手動登記。";
  $("#quickMessage").textContent = "";
  form.elements.published.onchange();
  quick.showModal();
  quick.scrollTop = 0;
}
form.onsubmit = async event => {
  event.preventDefault();
  if (submitting) return;
  const published = form.elements.published.checked;
  const body = { requestId, published, status: published ? "在售" : "待整理", extractFinance: form.elements.extractFinance.checked };
  for (const key of ["brand", "name", "sku", "price", "condition", "accessories", "details"]) body[key] = form.elements[key].value.trim();
  if (existingItem) {
    body.revision = existingItem.revision;
    body.status = published && existingItem.status === "待整理" ? "在售" : existingItem.status;
  }
  const chosen = [...files];
  if (published && !existingItem?.image && !chosen.some(file => file.kind === "product")) {
    $("#quickMessage").textContent = "請先選取一張封面相片，或關閉官網展示以儲存草稿。";
    return;
  }
  const path = existingItem ? encodeURIComponent(existingItem.sku) + "/intake" : "intake";
  const afterSave = onSaved;
  const message = $("#quickMessage");
  submitting = true;
  const fields = [...form.querySelectorAll("fieldset,button")];
  fields.forEach(f => { f.disabled = true; });
  try {
    body.attachments = [];
    let size = 0;
    for (const [index, entry] of chosen.entries()) {
      message.textContent = "正在準備附件 " + (index + 1) + " / " + chosen.length;
      const data = entry.data ||= entry.kind === "product" ? await resizePhoto(entry.file) : await asData(entry.file);
      size += Math.floor((data.length - data.indexOf(",") - 1) * .75) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
      if (size > 12 * MiB) throw Error("本次附件合計超過 12 MB，請移除或縮小檔案。");
      body.attachments.push({ kind: entry.kind, name: entry.file.name, data });
    }
    message.textContent = "正在儲存貨品及附件…";
    const result = await api(path, body);
    quick.close();
    afterSave(result.item);
  } catch (error) { message.textContent = error.message; }
  finally {
    submitting = false;
    fields.forEach(f => { f.disabled = false; });
  }
};

let current, generation = 0, timer, editing = false;
function recordPath(suffix) { return encodeURIComponent(current.sku) + "/" + suffix; }
export function hideIntakeRecord() {
  clearTimeout(timer);
  generation++;
  current = null;
  editing = false;
  record.hidden = true;
  $("#recordBody").replaceChildren();
  $("#recordMessage").textContent = "";
}
export function showIntakeRecord(item) {
  if (current?.sku === item.sku &&
      (editing || (current.revision === item.revision && current.hasIntake === item.hasIntake))) return;
  hideIntakeRecord();
  current = item;
  record.hidden = false;
  if (!item.hasIntake) {
    $("#recordBody").append(make("p", "此貨品沒有店內憑證。", "record-empty"));
    return;
  }
  $("#recordBody").textContent = "正在讀取憑證…";
  refresh();
}
async function refresh() {
  clearTimeout(timer);
  const view = ++generation;
  try {
    const data = await api(recordPath("intake"));
    if (view !== generation) return;
    renderRecord(data);
  } catch (error) {
    if (view !== generation) return;
    $("#recordBody").replaceChildren(make("p", error.message), button("重新載入", refresh));
  }
}
function sourceLink(source) {
  const link = make("a", source.mime === "application/pdf" ? "下載原件 ↓" : "查看原件 ↗", "record-source");
  link.href = "/api/admin/products/" + recordPath("media/" + encodeURIComponent(source.id));
  link.target = "_blank";
  link.rel = "noopener";
  return link;
}
function renderRecord(data) {
  clearTimeout(timer);
  const body = $("#recordBody");
  const parts = [];
  for (const source of data.attachments.filter(f => f.kind !== "product")) {
    const row = data.finance.find(f => f.attachmentId === source.id);
    const block = make("section", "", "record-file");
    const head = make("div", "", "record-row"), label = make("div");
    const status = [categories[source.kind], states[row?.status]].filter(Boolean).join(" · ");
    label.append(make("h3", source.name), make("small", status, "record-state"));
    head.append(label, sourceLink(source));
    block.append(head);
    parts.push(block);
    if (!row) continue;
    if (row.error && row.status === "failed") block.append(make("p", row.error, "record-state"));
    for (const entry of row.entries || []) {
      const line = make("div", "", "entry-summary");
      line.append(make("strong", types[entry.type] + " · " + entry.currency + " " + entry.amount), make("p", entry.evidence, "record-state"));
      block.append(line);
    }
    if (row.status === "confirmed") {
      if (row.aiEntries?.length && JSON.stringify(row.aiEntries) !== JSON.stringify(row.entries)) {
        const history = make("details", "", "extra-fields");
        history.append(make("summary", "查看 AI 原始辨識"));
        for (const entry of row.aiEntries) history.append(make("p", types[entry.type] + " · " + entry.currency + " " + entry.amount + " · " + entry.evidence, "record-state"));
        block.append(history);
      }
      const time = new Date(row.confirmedAt).toLocaleString("zh-HK", {timeZone:"Asia/Hong_Kong"});
      block.append(make("p", "由 " + row.confirmedBy + " 於 " + time + " 核對", "record-state"));
    } else if (!["processing", "queued"].includes(row.status)) {
      const actions = make("div", "", "record-actions");
      if (data.aiAvailable && row.status !== "review") actions.append(button("AI 辨識", async event => {
        clearTimeout(timer);
        const view = ++generation;
        event.currentTarget.disabled = true;
        try {
          await api(recordPath("finance/" + source.id + "/extract"), {});
          if (generation === view) await refresh();
        } catch (error) {
          if (generation === view) { $("#recordMessage").textContent = error.message; await refresh(); }
        }
      }));
      actions.append(button(row.status === "review" ? "核對金額" : "手動登記", () => editFinance(source, row, data)));
      block.append(actions);
    }
  }
  if (!parts.length) parts.push(make("p", "此貨品沒有店內憑證。", "record-empty"));
  body.replaceChildren(...parts);
  if (data.finance.some(row => ["queued","processing"].includes(row.status))) timer = setTimeout(refresh, 1800);
}

function labelled(text, control) {
  const label = make("label", text);
  label.append(control);
  return label;
}
function entryFields(entry, remove) {
  const panel = make("div", "", "finance-fields");
  const kind = make("select");
  kind.name = "type";
  for (const [key, label] of Object.entries(types)) kind.add(new Option(label, key));
  kind.value = entry?.type || "invoice_total";
  const amount = make("input"), currency = make("input"), evidence = make("textarea");
  amount.name = "amount"; amount.inputMode = "decimal"; amount.required = true; amount.maxLength = 20;
  amount.placeholder = "0.00"; amount.value = entry?.amount || "";
  currency.name = "currency"; currency.required = true; currency.maxLength = 3;
  currency.autocapitalize = "characters"; currency.placeholder = "例如 HKD"; currency.value = entry?.currency || "";
  evidence.name = "evidence"; evidence.required = true; evidence.rows = 2; evidence.maxLength = 400;
  evidence.value = entry?.evidence || ""; evidence.placeholder = "抄錄或描述原件中對應此筆金額的內容";
  const pair = make("div", "", "quick-fields");
  pair.append(labelled("幣種", currency), labelled("金額", amount));
  panel.append(labelled("金額類型", kind), pair, labelled("憑證依據", evidence), button("移除此項", () => remove(panel)));
  return panel;
}
function editFinance(source, row, data) {
  clearTimeout(timer); generation++; editing = true;
  const view = generation;
  const body = $("#recordBody"), editor = make("form", "", "record-file");
  const list = make("div"), actions = make("div", "", "record-actions");
  const original = sourceLink(source);
  const error = make("p", "", "record-state");
  error.setAttribute("role", "alert");
  function add(entry) {
    if (list.children.length >= 12) return;
    list.append(entryFields(entry, panel => {
      if (list.children.length > 1) panel.remove();
      else error.textContent = "請保留至少一項金額，或返回憑證。";
    }));
  }
  (row.entries?.length ? row.entries : [null]).forEach(add);
  const save = make("button", "確認並儲存", "button primary");
  const back = button("返回憑證", () => { editing = false; renderRecord(data); refresh(); });
  actions.append(save, back);
  editor.append(make("h3", source.name), original, list, button("＋ 加入金額", () => add(null)), actions, error);
  body.replaceChildren(editor);
  editor.querySelector("select").focus();
  editor.onsubmit = async event => {
    event.preventDefault(); if (save.disabled) return;
    const entries = [...list.children].map(panel => {
      const entry = Object.fromEntries([...panel.querySelectorAll("[name]")].map(field => [field.name, field.value.trim()]));
      entry.currency = entry.currency.toUpperCase();
      return entry;
    });
    save.disabled = back.disabled = true;
    try {
      const updated = await api(recordPath("finance/" + source.id + "/confirm"), { revision: row.revision, entries });
      if (view !== generation) return;
      editing = false; renderRecord(updated); $("#recordMessage").textContent = "已儲存核對金額。";
    } catch (e) { if (view === generation) error.textContent = e.message; }
    finally { save.disabled = back.disabled = false; }
  };
}
