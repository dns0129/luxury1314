import { openRequest } from "../catalog-requests.js";
import {
  button, canBook, contactLink, element, image, mountCatalog, pages, photoSources, productName,
} from "../catalog-data.js";

function makeCard(product) {
  const link = element("a", "bag-card");
  link.href = "#item/" + encodeURIComponent(product.sku);
  link.dataset.sku = product.sku;
  const cover = element("div", "bag-card__photo");
  const [src] = photoSources(product);
  if (src) {
    const img = image(src, "");
    img.loading = "lazy";
    cover.append(img);
  } else {
    cover.textContent = "相片待補";
  }
  const info = element("div", "bag-card__info");
  info.append(
    element("span", "bag-card__brand", product.brand),
    element("h3", "bag-card__name", product.name),
    element("span", "bag-card__price", product.price || "詢價"),
  );
  if (product.status) info.append(element("span", "bag-card__status", product.status));
  link.append(cover, info);
  return link;
}

function createZoom() {
  const dialog = element("dialog", "bag-zoom");
  dialog.setAttribute("aria-label", "貨品細節大圖");
  const close = button("關閉", "bag-zoom__close", () => dialog.close());
  const frame = element("div", "bag-zoom__frame");
  frame.tabIndex = 0;
  frame.setAttribute("role", "region");
  frame.setAttribute("aria-label", "放大相片，可捲動查看細節");
  dialog.append(close, frame);
  document.body.append(dialog);
  dialog.addEventListener("close", () => frame.replaceChildren());
  return {
    dialog,
    open(src, alt) {
      const enlarged = image(src, alt);
      function centerImage() {
        if (!dialog.open || !enlarged.isConnected) return;
        frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) / 2;
        frame.scrollTop = (frame.scrollHeight - frame.clientHeight) / 2;
      }
      frame.replaceChildren(enlarged);
      dialog.showModal();
      if (enlarged.complete) centerImage();
      else enlarged.addEventListener("load", centerImage, { once: true });
    },
  };
}

function gallery(product, zoom) {
  const group = element("div", "bag-gallery");
  const photos = photoSources(product);
  if (!photos.length) {
    group.append(element("div", "bag-gallery__empty", "相片待補"));
    return group;
  }

  const track = element("div", "bag-gallery__track");
  const alt = productName(product);
  for (const [i, src] of photos.entries()) {
    const label = alt + " · 相片 " + (i + 1);
    const slide = button("", "bag-gallery__slide", () => zoom.open(src, label));
    slide.setAttribute("aria-label", "放大 " + label);
    const img = image(src, label);
    if (i > 0) img.loading = "lazy";
    slide.append(img);
    track.append(slide);
  }
  group.append(track);
  if (photos.length === 1) return group;

  const controls = element("div", "bag-gallery__controls");
  const count = element("span", "", "1 / " + photos.length);
  count.setAttribute("aria-live", "polite");
  count.setAttribute("aria-atomic", "true");
  let index = 0;
  const previous = button("←", "", () => move(index - 1));
  const next = button("→", "", () => move(index + 1));
  previous.setAttribute("aria-label", "上一張相片");
  next.setAttribute("aria-label", "下一張相片");

  function select(i) {
    index = i;
    previous.disabled = i === 0;
    next.disabled = i === photos.length - 1;
    count.textContent = (i + 1) + " / " + photos.length;
  }
  function move(i) {
    if (i < 0 || i >= photos.length) return;
    track.scrollTo({ left: i * track.clientWidth, behavior: "instant" });
    select(i);
  }
  track.addEventListener("scroll", () => {
    if (!track.clientWidth) return;
    const i = Math.min(photos.length - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)));
    if (i !== index) select(i);
  }, { passive: true });
  previous.disabled = true;
  controls.append(previous, count, next);
  group.append(controls);
  return group;
}

function productInfo(product) {
  const info = element("div", "bag-detail__info");
  info.append(element("p", "bag-detail__brand", product.brand), element("h1", "bag-detail__name", product.name));
  if (product.details) info.append(element("p", "bag-detail__description", product.details));
  info.append(element("p", "bag-detail__price", product.price || "詢價"));
  if (product.status) info.append(element("span", "bag-detail__status", product.status));

  const facts = element("dl", "bag-detail__facts");
  for (const [key, value] of [["貨號", product.sku], ["成色", product.condition], ["配件", product.accessories]]) {
    if (value) facts.append(element("dt", "", key), element("dd", "", value));
  }
  info.append(facts, element("p", "bag-detail__note", (pages ? "公開樣例。補圖及預約請經 WhatsApp 聯絡門市。" : "") + "價錢及現貨以門市確認為準。"));
  const actions = element("div", "bag-detail__actions");
  const contact = element("a", "bag-detail__ask", "WhatsApp 查詢");
  contact.href = contactLink(product);
  contact.target = "_blank";
  contact.rel = "noopener noreferrer";
  actions.append(contact);
  if (!pages) {
    actions.append(button("申請補圖", "", () => openRequest(product, "photo")));
    if (canBook(product)) actions.append(button("預約看貨", "", () => openRequest(product, "appointment")));
  }
  info.append(actions);
  return info;
}

export function initCollection({ onCatalogChange } = {}) {
  const home = document.getElementById("homeProducts");
  const detail = document.getElementById("mobileDetail");
  const requestDialog = document.getElementById("catalogDialog");
  const closeRequest = document.getElementById("closeCatalogDialog");
  const zoom = createZoom();
  let catalog = [];
  let state = "loading";
  let selectedSku;
  let renderedProduct;

  function dismissRequest() {
    if (requestDialog.open && !closeRequest.disabled) requestDialog.close();
  }

  function renderDetail() {
    if (!selectedSku) return;
    const item = catalog.find(product => product.sku === selectedSku);
    if (item && renderedProduct && JSON.stringify(item) === JSON.stringify(renderedProduct)) return;
    if (zoom.dialog.open) zoom.dialog.close();
    dismissRequest();
    renderedProduct = item;
    if (item) {
      detail.replaceChildren(gallery(item, zoom), productInfo(item));
      return;
    }
    const shell = element("div", "bag-detail__info");
    const heading = state === "loading" ? "正在讀取貨品…" :
      state === "error" ? "暫時無法查閱貨品" : "這件貨品暫未上架";
    shell.append(element("h1", "bag-detail__name", heading));
    if (state !== "loading") {
      const actions = element("div", "bag-detail__actions");
      actions.append(button("重新載入", "", async event => {
        const control = event.currentTarget;
        control.disabled = true;
        control.textContent = "正在讀取…";
        try { await feed.reload(); }
        finally {
          control.disabled = false;
          control.textContent = "重新載入";
        }
      }));
      shell.append(actions);
    }
    detail.replaceChildren(shell);
  }

  const feed = mountCatalog({
    renderCard: makeCard,
    canRefresh: () => !requestDialog.open && !zoom.dialog.open,
    onChange(items, nextState) {
      catalog = items;
      state = nextState;
      if (items.length) {
        home.replaceChildren(...items.slice(0, 4).map(makeCard));
      } else {
        home.replaceChildren(element("p", "bag-list__empty", state === "error" ? "暫時無法查閱貨品。" : "暫時沒有已上架的商品。"));
        if (state === "error") home.append(button("重新載入", "catalog-brand", () => feed.reload()));
      }
      renderDetail();
      onCatalogChange?.(items);
    },
  });

  return {
    showProduct(sku) {
      if (selectedSku && selectedSku !== sku) dismissRequest();
      selectedSku = sku || null;
      if (selectedSku) {
        renderDetail();
      } else {
        renderedProduct = null;
        if (zoom.dialog.open) zoom.dialog.close();
        detail.replaceChildren();
      }
    },
  };
}
