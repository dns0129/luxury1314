import { openRequest } from "./catalog-requests.js";

import {
  button, canBook, contactLink, element, image, mountCatalog, pages, photoSources, productName,
} from "./catalog-data.js";

const $ = selector => document.querySelector(selector);
const lightbox = $("#lightbox");
const view = $("#lbView");
const bigImage = $("#lbImg");
const dialog = $("#catalogDialog");
let galleryItem;
let galleryPhotos = [];
let lightboxIndex = 0;

function card(product) {
  const row = element("article", "product");
  row.dataset.sku = product.sku;
  const imgs = photoSources(product);
  const media = button("", "product__media", () => openLightbox(product, imgs));
  if (imgs.length) {
    const cover = image(imgs[0], productName(product) + " · " + product.sku);
    cover.loading = "lazy";
    media.append(cover);
  }
  media.disabled = !imgs.length;
  media.setAttribute("aria-label", "放大睇 " + productName(product));
  if (!imgs.length) media.append("相片待補");
  if (imgs.length) {
    const zoomHint = element("span", "product__shots", imgs.length > 1 ? imgs.length + " 張相片" : "");
    zoomHint.setAttribute("aria-hidden", "true");
    media.append(zoomHint);
  }
  const info = element("div", "product__info");
  const meta = element("div", "product__meta");
  meta.append(element("span", "product__brand", product.brand));
  if (product.status) meta.append(element("span", "product__stock", product.status));
  info.append(meta, element("h3", "", product.name));
  if (product.details) info.append(element("p", "product__spec", product.details));
  const price = product.price || "詢價";
  const priceLine = element("p", "product__price", price);
  if (!/\d/.test(price)) priceLine.classList.add("is-ask");
  info.append(priceLine);
  const details = element("details", "product__details");
  details.append(element("summary", "", "詳情及查詢"));
  const specs = element("dl", "product__facts");
  for (const [key, value] of [["貨號", product.sku], ["成色", product.condition], ["配件", product.accessories]]) {
    if (value) specs.append(element("dt", "", key), element("dd", "", value));
  }
  details.append(specs);
  const actions = element("div", "catalog-actions");
  const wa = element("a", "product__ask", "WhatsApp 查詢");
  wa.href = contactLink(product);
  wa.target = "_blank";
  wa.rel = "noopener";
  actions.append(wa);
  if (!pages) {
    actions.append(button("申請補圖", "product__ask", () => openRequest(product, "photo")));
    if (canBook(product)) actions.append(button("預約看貨", "product__ask", () => openRequest(product, "appointment")));
  }
  details.append(actions);
  info.append(details);
  row.append(media, info);
  return row;
}

function renderLightbox(k) {
  const item = galleryItem;
  lightboxIndex = (k + galleryPhotos.length) % galleryPhotos.length;
  view.classList.remove("is-zoomed");
  view.setAttribute("aria-pressed", "false");
  bigImage.src = galleryPhotos[lightboxIndex];
  bigImage.alt = productName(item) + " · " + item.sku + " · 相片 " + (lightboxIndex + 1);
  $("#lbNo").textContent = item.sku + " · " + item.brand;
  $("#lbName").textContent = item.name;
  $("#lbSpec").textContent = item.details;
  $("#lbCount").textContent = (lightboxIndex + 1) + " / " + galleryPhotos.length;
  $("#lbAsk").href = contactLink(item);
}
function openLightbox(product, imgs) {
  if (!imgs.length) return;
  galleryItem = product;
  galleryPhotos = imgs;
  $(".lightbox__nav").hidden = imgs.length < 2;
  renderLightbox(0);
  lightbox.showModal();
}
let moved;
view.addEventListener("pointerdown", () => { moved = false; });
view.addEventListener("pointermove", event => {
  if (event.pointerType !== "mouse" && event.buttons) moved = true;
  const r = view.getBoundingClientRect();
  bigImage.style.transformOrigin = ((event.clientX - r.left) / r.width * 100) + "% " + ((event.clientY - r.top) / r.height * 100) + "%";
});
view.addEventListener("click", event => {
  if (!moved || !event.detail) {
    view.setAttribute("aria-pressed", String(view.classList.toggle("is-zoomed")));
  }
});
$("#lbPrev").addEventListener("click", () => renderLightbox(lightboxIndex - 1));
$("#lbNext").addEventListener("click", () => renderLightbox(lightboxIndex + 1));
$("#lbClose").addEventListener("click", () => lightbox.close());
lightbox.addEventListener("keydown", event => {
  if (event.key === "ArrowLeft") renderLightbox(lightboxIndex - 1);
  if (event.key === "ArrowRight") renderLightbox(lightboxIndex + 1);
});
mountCatalog({
  renderCard: card,
  onChange: () => { if (lightbox.open) lightbox.close(); },
  canRefresh: () => !dialog.open && !lightbox.open,
});
