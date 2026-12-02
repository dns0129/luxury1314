import { resizePhoto } from "../photo.js";
import { openQuickIntake, showIntakeRecord, hideIntakeRecord } from "./intake.js";
import { renderProductDistribution } from "../metrics-charts.js";

const $ = (selector) => document.querySelector(selector);
const preview = document.documentElement.hasAttribute("data-pages-preview");
const pageSize = 24;
let page = 1;
let products = [];
let canEdit = false;
let aiAvailable = false;
let snapshot = null;
const phone = document.documentElement.classList.contains("staff-phone");
let handoffsEnabled = false;
let loaded = false;
let navigationVersion = 0;

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value) node.textContent = value;
  if (className) node.className = className;
  return node;
}
function image(item, className) {
  if (!item.image) return element("span", "待補相片", className + " no-photo");
  const photo = element("img", "", className);
  photo.src = item.image;
  photo.alt = item.brand + " " + item.name;
  return photo;
}
async function api(options) {
  if (preview) {
    if (options) throw Error("公開預覽僅供瀏覽。");
    const response = await fetch("./sample-products.json");
    if (!response.ok) throw Error("無法載入示例商品。");
    return { items: await response.json(), demo: true };
  }
  const response = await fetch("/api/admin/products", options);
  if (response.status === 401) {
    if (window.staffSignIn) window.staffSignIn();
    else location.replace("/admin/");
    throw Error("請先登入");
  }
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "無法讀取商品");
  return data;
}
const money = new Intl.NumberFormat("en-HK", { maximumFractionDigits: 0 });
const hkd = value => "HK$" + money.format(value);
function searchable(value) {
  return String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[,，]/g, "");
}
const viewer = $("#photoViewer");
const viewerImage = $("#viewerImage");
viewer.addEventListener("click", event => {
  if (event.target === viewer) viewer.close();
});
$("#photoClose").onclick = () => viewer.close();
function openPhoto(photo) {
  viewerImage.src = photo.src;
  viewerImage.alt = photo.alt;
  $("#viewerCaption").textContent = photo.alt;
  viewer.showModal();
}

function productUrl(sku) {
  const url = new URL(location.href);
  url.hash = "";
  if (sku) url.searchParams.set("sku", sku);
  else url.searchParams.delete("sku");
  return url;
}
function selectedSku() {
  const value = new URLSearchParams(location.search).get("sku");
  return value === null ? null : value.trim().toUpperCase();
}
function prices(item) {
  const dl = element("dl", "", "stock-prices");
  const rows = [];
  if (item.demoPrices) {
    rows.push(["進價（演示）", hkd(item.demoPrices.cost)]);
    if (item.demoPrices.sale != null) rows.push(["售價（演示）", hkd(item.demoPrices.sale)]);
  }
  rows.push(["公開標價", item.price || "未標價"]);
  for (const [label, value] of rows) {
    const pair = element("div");
    pair.append(element("dt", label), element("dd", value));
    dl.append(pair);
  }
  return dl;
}
function productCard(item) {
  const link = element("a", "", "stock-card");
  link.href = productUrl(item.sku);
  link.dataset.sku = item.sku;
  const cover = element("div", "", "stock-cover");
  const photo = image(item, "product-photo");
  if (photo.tagName === "IMG") { photo.alt = ""; photo.loading = "lazy"; }
  cover.append(photo, element("span", item.status, "stock-status"));
  const body = element("div", "", "stock-copy");
  const ref = element("p", item.brand + " · " + item.sku, "stock-ref");
  const name = element("h2", item.name);
  body.append(ref, name, prices(item), element("p", item.status + " · " + (item.price || "未標價"), "stock-mobile-summary"));
  const arrow = element("span", "›", "stock-chevron");
  arrow.setAttribute("aria-hidden", "true");
  link.append(cover, body, arrow);
  return link;
}
function gallery(item) {
  const group = element("div", "", "product-gallery");
  const photos = [...new Set([item.image, ...(item.images || [])].filter(Boolean))];
  if (!photos.length) {
    group.append(image(item, "detail-photo"));
    return group;
  }
  const photo = element("img", "", "detail-photo");
  const label = item.brand + " " + item.name;
  const expand = element("button", "", "expand-photo");
  expand.type = "button";
  expand.append(photo);
  expand.onclick = () => openPhoto(photo);
  group.append(expand);
  const choices = element("div", "", "photo-choices");
  function select(index) {
    photo.src = photos[index];
    photo.alt = label + " · 相片 " + (index + 1);
    expand.setAttribute("aria-label", "放大查看 " + photo.alt);
    Array.from(choices.children).forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
  }
  if (photos.length > 1) {
    choices.setAttribute("role", "group");
    choices.setAttribute("aria-label", "商品相片");
    photos.forEach((src, index) => {
      const choice = element("button");
      choice.type = "button";
      choice.setAttribute("aria-label", "相片 " + (index + 1));
      const thumb = element("img");
      thumb.alt = "";
      thumb.src = src;
      choice.append(thumb);
      choice.onclick = () => select(index);
      choices.append(choice);
    });
    group.append(choices);
  }
  select(0);
  return group;
}
function productFacts(item) {
  const info = element("section", "", "product-info");
  const dl = element("dl", "", "stock-facts");
  const visible = item.published === true && item.status !== "待整理";
  for (const [label, value] of [
    ["商品狀態", item.status], ["品牌官網", visible ? "已展示" : "未展示"],
    ["規格", item.details], ["成色", item.condition], ["配件與單據", item.accessories],
  ]) {
    dl.append(element("dt", label), element("dd", value || "待補"));
  }
  info.append(element("h2", "商品資料"), prices(item), dl);
  return info;
}
async function showHandoffs(item) {
  const queue = new URL("../requests/", location.href);
  queue.searchParams.set("sku", item.sku);
  const actions = $("#handoffActions");
  actions.replaceChildren();
  if (!preview) {
    for (const [kind, label] of [["", "管理交班紀錄"], ["photo", "開補圖單"], ["appointment", "登記預約"]]) {
      if (kind === "appointment" && !["在售", "預留"].includes(item.status)) continue;
      const target = new URL(queue);
      if (kind) target.searchParams.set("new", kind);
      const link = element("a", label, "button secondary");
      link.href = target;
      actions.append(link);
    }
  }
  const records = element("div");
  $("#handoffRecords").replaceChildren(records);
  const { showProductHandoffs } = await import("./handoffs.js");
  if (records.isConnected) showProductHandoffs(records, item, { preview });
}
function renderList() {
  const terms = searchable($("#search").value.trim()).split(/\s+/);
  const status = $("#filter").value;
  const items = products.filter(item => (!status || item.status === status) &&
    terms.every(term => searchable([item.sku, item.name, item.brand, item.details,
      item.condition, item.accessories, item.price, ...Object.values(item.demoPrices || {}).map(hkd)]
      .join(" ")).includes(term)));
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  page = Math.min(page, pages);
  const visible = items.slice((page - 1) * pageSize, page * pageSize);
  $("#catalogPager").hidden = pages <= 1;
  $("#productPage").textContent = "第 " + page + " / " + pages + " 頁";
  $("#prevProducts").disabled = page === 1;
  $("#nextProducts").disabled = page === pages;
  $("#count").textContent = items.length + " / " + products.length + " 件商品";
  const empty = !products.length && canEdit ? "尚未有商品，可按「快速上架」開始。" :
    products.length ? "找不到符合條件的商品。" : "尚未有商品。";
  $("#list").replaceChildren(...(items.length ? visible.map(productCard) : [element("p", empty, "list-empty")]));
}
let renderedSku;
function render() {
  const sku = selectedSku();
  renderedSku = sku;
  const detail = sku !== null;
  $("#catalogView").hidden = detail;
  $("#productView").hidden = !detail;
  if (!detail) {
    hideIntakeRecord();
    $("#handoffRecords").replaceChildren();
    document.title = "1314 Luxury · 商品管理";
    if (loaded) renderList();
    return;
  }
  const item = products.find(product => product.sku === sku);
  $("#backToProducts").href = productUrl(null);
  $("#productName").textContent = item?.name || (loaded ? "找不到這件商品" : "商品詳情");
  $("#productRef").textContent = item ? item.brand + " · " + item.sku : sku;
  document.title = [item?.name || "商品詳情", sku, "1314 Luxury"].filter(Boolean).join(" · ");
  $("#editProduct").hidden = $("#addFiles").hidden = !item || !canEdit;
  $("#productOverview").hidden = !item;
  $("#handoffs").hidden = !item || !handoffsEnabled;
  if (!item) {
    hideIntakeRecord();
    $("#productOverview").replaceChildren();
    $("#handoffRecords").replaceChildren();
    $("#detailMessage").textContent = loaded ? "請確認貨號，或返回商品列表重新選擇。" : "正在讀取商品…";
    return;
  }
  $("#productOverview").replaceChildren(gallery(item), productFacts(item));
  if (canEdit) showIntakeRecord(item);
  else hideIntakeRecord();
  if (handoffsEnabled) void showHandoffs(item);
}
function listState(sku) {
  return { search: $("#search").value, status: $("#filter").value, page, y: scrollY, sku };
}
function restoreList() {
  const state = history.state?.catalogList;
  if (!state) return;
  page = state.page || 1;
  $("#search").value = state.search;
  $("#filter").value = state.status;
}
function focusListEntry() {
  const state = history.state?.catalogList;
  if (!state) return;
  scrollTo(0, state.y);
  if (state.sku) document.querySelector('.stock-card[data-sku="' + CSS.escape(state.sku) + '"]')?.focus({ preventScroll: true });
}
function openProduct(sku) {
  if (selectedSku() === null) {
    navigationVersion++;
    history.replaceState({ ...history.state, catalogList: listState(sku) }, "");
    history.pushState({ fromProductList: true }, "", productUrl(sku));
  }
  $("#detailMessage").textContent = "";
  render();
  scrollTo(0, 0);
  $("#productName").focus({ preventScroll: true });
}
function ordinaryClick(event) {
  return event.button === 0 && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
}
$("#list").addEventListener("click", event => {
  const link = event.target.closest("a[data-sku]");
  if (!link || !ordinaryClick(event)) return;
  event.preventDefault();
  openProduct(link.dataset.sku);
});
$("#backToProducts").addEventListener("click", event => {
  if (!ordinaryClick(event) || !history.state?.fromProductList) return;
  event.preventDefault();
  history.back();
});
addEventListener("popstate", () => {
  // Source-chat navigation keeps the current product and any open intake draft.
  if (selectedSku() === renderedSku) return;
  navigationVersion++;
  for (const dialog of document.querySelectorAll("dialog[open]")) dialog.close();
  $("#detailMessage").textContent = "";
  $("#catalogMessage").textContent = "";
  restoreList();
  render();
  if (selectedSku() === null) focusListEntry();
  else { scrollTo(0, 0); $("#productName").focus({ preventScroll: true }); }
});
$("#editProduct").onclick = () => editProduct(products.find(item => item.sku === selectedSku()));
$("#addFiles").onclick = () => startQuick(products.find(item => item.sku === selectedSku()));

function editProduct(item = null) {
  if ($("#save").disabled) return;
  snapshot = item;
  const form = $("#form");
  form.reset();
  for (const key of [
    "sku",
    "status",
    "brand",
    "name",
    "details",
    "condition",
    "accessories",
    "price",
  ]) {
    form.elements[key].value =
      item?.[key] || (key === "status" ? "待整理" : "");
  }
  form.elements.published.checked = item?.published === true;
  syncPublication();
  form.elements.sku.readOnly = Boolean(item);
  $("#editTitle").textContent = item ? "編輯商品" : "新增商品";
  $("#formError").textContent = "";
  $("#editor").showModal();
}
function syncPublication() {
  const fields = $("#form").elements;
  fields.published.disabled = fields.status.value === "待整理";
  if (fields.published.disabled) fields.published.checked = false;
}
$("#form").elements.status.addEventListener("change", syncPublication);
function updateItem(item) {
  const index = products.findIndex(row => row.sku === item.sku);
  if (index >= 0) products[index] = { ...products[index], ...item };
  else products.unshift(item);
  renderProductDistribution(products);
}
function startQuick(existing = null) {
  const origin = navigationVersion;
  openQuickIntake(aiAvailable, item => {
    updateItem(item);
    if (navigationVersion === origin) {
      openProduct(item.sku);
      $("#detailMessage").textContent = item.sku + (item.published ? " 已儲存，可在品牌官網查閱。" : " 已儲存，僅供店內查閱。");
    } else if (selectedSku() === null) {
      renderList();
    } else if (selectedSku() === item.sku) {
      render();
    }
  }, existing);
}
$("#create").addEventListener("click", () => startQuick());
$("#cancel").addEventListener("click", () => $("#editor").close());
$("#editor").addEventListener("cancel", (event) => {
  if ($("#save").disabled) event.preventDefault();
});
function showPage(number) {
  page = number;
  renderList();
  history.replaceState({ ...history.state, catalogList: listState(null) }, "");
}
$("#search").addEventListener("input", () => showPage(1));
$("#filter").addEventListener("change", () => showPage(1));
$("#prevProducts").onclick = () => showPage(page - 1);
$("#nextProducts").onclick = () => showPage(page + 1);
$("#form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = $("#save");
  const original = snapshot;
  submit.disabled = true;
  $("#cancel").disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form));
    data.published = !form.elements.published.disabled && form.elements.published.checked;
    const photo = data.photo;
    delete data.photo;
    data.image = photo.size ? await resizePhoto(photo) : original?.image || "";
    if (original) data.revision = original.revision;
    const result = await api({
      method: original ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    updateItem(result.item);
    $("#editor").close();
    if (selectedSku() === result.item.sku) {
      $("#detailMessage").textContent = result.item.sku + " 已儲存";
      render();
    } else if (selectedSku() === null) {
      renderList();
    }
  } catch (error) {
    $("#formError").textContent = error.message;
  } finally {
    submit.disabled = false;
    $("#cancel").disabled = false;
  }
});
async function loadProducts() {
  const message = selectedSku() === null ? $("#catalogMessage") : $("#detailMessage");
  message.textContent = "正在讀取商品…";
  try {
    const [data, session] = await Promise.all([api(), window.workspaceSession]);
    handoffsEnabled = !preview && session?.handoffsEnabled === true;
    products = data.items;
    renderProductDistribution(products);
    loaded = true;
    aiAvailable = data.aiAvailable === true;
    canEdit = !preview && data.canEdit === true;
    $("#mode").textContent = $("#detailMode").textContent = data.demo ? "示例商品資料" : "門市商品資料";
    $("#create").disabled = !canEdit;
    $("#create").hidden = !canEdit && (phone || !preview);
    message.textContent = "";
    render();
    if (selectedSku() === null) focusListEntry();
  } catch (error) {
    const retry = element("button", "重新載入", "button secondary");
    retry.type = "button";
    retry.onclick = loadProducts;
    message.replaceChildren(document.createTextNode(error.message + " "), retry);
  }
}
restoreList();
render();
void loadProducts();
