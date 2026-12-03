import { button, element, image, photoSources, productName } from "./catalog-data.js";

// Mobile product links participate in its history. Desktop opens the in-page product view.
function productControl(product, className, openProduct) {
  if (openProduct) return button("", className, () => openProduct(product));
  const link = element("a", className);
  link.href = "#item/" + encodeURIComponent(product.sku);
  return link;
}

export function productCard(product, openProduct) {
  const card = element("article", "collection-card");
  card.dataset.sku = product.sku;
  const link = productControl(product, "collection-card__link", openProduct);
  const media = element("span", "collection-card__media");
  const [src] = photoSources(product);
  if (src) {
    const cover = image(src, "");
    cover.loading = "lazy";
    media.append(cover);
  } else {
    media.textContent = "相片待補";
  }
  const caption = element("span", "collection-card__caption");
  const meta = element("span", "collection-card__meta");
  meta.append(element("span", "", product.brand));
  if (product.status) meta.append(element("span", "collection-card__stock", product.status));
  caption.append(meta, element("span", "collection-card__name", product.name));
  if (product.details) caption.append(element("span", "collection-card__spec", product.details));
  caption.append(element("span", "collection-card__price", product.price || "詢價"));
  link.append(media, caption);
  card.append(link);
  return card;
}

export function mountShowcase(frame, openProduct) {
  const panel = element("div", "showcase__panel");
  const copy = element("div", "showcase__copy");
  const visual = element("div", "showcase__visual");
  const controls = element("div", "showcase__controls");
  const count = element("span", "showcase__count");
  const previous = button("←", "", () => select(index - 1));
  const next = button("→", "", () => select(index + 1));
  previous.setAttribute("aria-label", "上一款精選");
  next.setAttribute("aria-label", "下一款精選");
  copy.setAttribute("aria-live", "polite");
  copy.setAttribute("aria-atomic", "true");
  controls.append(previous, count, next);
  panel.append(copy, controls);
  frame.append(panel, visual);
  let items = [];
  let index = 0;

  function select(position) {
    index = (position + items.length) % items.length;
    const item = items[index];
    const photos = photoSources(item);
    const action = productControl(item, "showcase__action", openProduct);
    action.textContent = "查看這款手袋";
    action.setAttribute("aria-label", "查看 " + productName(item));
    copy.replaceChildren(element("p", "showcase__brand", item.brand),
      element("p", "showcase__name", item.name), action);
    const cover = productControl(item, "showcase__photo", openProduct);
    cover.setAttribute("aria-label", "查看 " + productName(item));
    cover.append(image(photos[0], ""));
    const detail = element("div", "showcase__crop");
    detail.setAttribute("aria-hidden", "true");
    detail.append(image(photos[1] || photos[0], ""));
    visual.replaceChildren(cover, detail);
    controls.hidden = items.length < 2;
    count.textContent = String(index + 1).padStart(2, "0") + " / " + String(items.length).padStart(2, "0");
  }

  return products => {
    const sku = items[index]?.sku;
    items = products.filter(item => photoSources(item).length);
    frame.hidden = !items.length;
    if (items.length) select(Math.max(0, items.findIndex(item => item.sku === sku)));
  };
}
