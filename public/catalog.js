import { openRequest } from "./catalog-requests.js";
import {
  button, canBook, contactLink, element, mountCatalog, pages, photoSources, productName,
} from "./catalog-data.js";
import { mountShowcase, productCard } from "./catalog-showcase.js";

const $ = selector => document.querySelector(selector);
const lightbox = $("#lightbox");
const view = $("#lbView");
const bigImage = $("#lbImg");
const dialog = $("#catalogDialog");
let galleryItem;
let galleryPhotos = [];
let lightboxIndex = 0;

function renderPhoto(index) {
  if (!galleryPhotos.length) return;
  lightboxIndex = (index + galleryPhotos.length) % galleryPhotos.length;
  view.classList.remove("is-zoomed");
  view.setAttribute("aria-pressed", "false");
  view.setAttribute("aria-label", "放大相片");
  bigImage.src = galleryPhotos[lightboxIndex];
  bigImage.alt = productName(galleryItem) + " · " + galleryItem.sku + " · 相片 " + (lightboxIndex + 1);
  $("#lbCount").textContent = (lightboxIndex + 1) + " / " + galleryPhotos.length;
}

function openProduct(product) {
  galleryItem = product;
  galleryPhotos = photoSources(product);
  view.hidden = !galleryPhotos.length;
  $("#lbEmpty").hidden = !!galleryPhotos.length;
  $(".piece-nav").hidden = galleryPhotos.length < 2;
  renderPhoto(0);
  $("#lbBrand").textContent = product.brand;
  $("#lbName").textContent = product.name;
  $("#lbSpec").textContent = product.details || "";
  $("#lbPrice").textContent = product.price || "詢價";
  const facts = $("#lbFacts");
  facts.replaceChildren();
  for (const [key, value] of [["貨號", product.sku], ["狀態", product.status], ["成色", product.condition], ["配件", product.accessories]]) {
    if (value) facts.append(element("dt", "", key), element("dd", "", value));
  }
  const contact = element("a", "piece-contact", "WhatsApp 查詢");
  contact.href = contactLink(product);
  contact.target = "_blank";
  contact.rel = "noopener noreferrer";
  const actions = $("#lbActions");
  actions.replaceChildren(contact);
  if (!pages) {
    actions.append(button("申請補圖", "", () => openRequest(product, "photo")));
    if (canBook(product)) actions.append(button("預約看貨", "", () => openRequest(product, "appointment")));
  }
  lightbox.showModal();
  lightbox.scrollTop = 0;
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
    const zoom = view.classList.toggle("is-zoomed");
    view.setAttribute("aria-pressed", String(zoom));
    view.setAttribute("aria-label", zoom ? "還原相片" : "放大相片");
  }
});
$("#lbPrev").addEventListener("click", () => renderPhoto(lightboxIndex - 1));
$("#lbNext").addEventListener("click", () => renderPhoto(lightboxIndex + 1));
$("#lbClose").addEventListener("click", () => lightbox.close());
lightbox.addEventListener("keydown", event => {
  if (event.key === "ArrowLeft") renderPhoto(lightboxIndex - 1);
  if (event.key === "ArrowRight") renderPhoto(lightboxIndex + 1);
});
lightbox.addEventListener("click", event => {
  if (event.target !== lightbox) return;
  const rect = lightbox.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) lightbox.close();
});
const updateShowcase = mountShowcase($("#catalogShowcase"), openProduct);
mountCatalog({
  renderCard: product => productCard(product, openProduct),
  onDisplay: updateShowcase,
  onChange() {
    if (lightbox.open) lightbox.close();
  },
  canRefresh: () => !dialog.open && !lightbox.open,
});
