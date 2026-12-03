export const pages = document.documentElement.hasAttribute("data-pages-preview");

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function button(text, className, action) {
  const control = element("button", className, text);
  control.type = "button";
  control.addEventListener("click", action);
  return control;
}

export function image(src, alt) {
  const img = new Image();
  img.alt = alt;
  img.draggable = false;
  img.src = src;
  return img;
}

export function photoSources(product) {
  return [...new Set([product.image, ...(product.images || [])].filter(Boolean))];
}

export function productName(product) {
  return [product.brand, product.name].filter(Boolean).join(" ");
}

export function canBook(product) {
  return ["在售", "預留"].includes(product.status);
}

export function contactLink(product) {
  const url = new URL(document.querySelector(".nav__wa").href);
  url.searchParams.set("text", "你好，我想查詢 " + productName(product) + "（貨號 " + product.sku + "）");
  return url.href;
}

const searchText = value => String(value || "").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

// Both storefronts use the same public feed, filter controls and stock refresh rules.
export function mountCatalog({ renderCard, onDisplay, onChange, canRefresh }) {
  const grid = document.getElementById("products");
  const filters = document.getElementById("catalogBrands");
  const search = document.getElementById("catalogSearch");
  const notice = document.getElementById("catalogNotice");
  const retry = document.getElementById("retryCatalog");
  let brand = "";
  let catalog = [];
  let ready = false;
  let loading = false;

  function renderList() {
    for (const control of filters.children) {
      control.setAttribute("aria-pressed", String(control.dataset.brand === brand));
    }
    const query = searchText(search.value.trim());
    const displayed = catalog.filter(item => (!brand || item.brand === brand) &&
      [item.sku, item.name, item.brand, item.details].some(value => searchText(value).includes(query)));
    grid.replaceChildren(...displayed.map(renderCard));
    grid.hidden = !displayed.length;
    onDisplay?.(displayed);
    if (!displayed.length) {
      notice.textContent = query || brand ? "找不到相符商品，請試試其他品牌或貨號。" : "暫時沒有已上架的商品。";
    } else if (pages) {
      notice.textContent = "公開樣例 · 補圖及預約請經 WhatsApp 聯絡門市。";
    } else {
      notice.textContent = query || brand ? "找到 " + displayed.length + " 件商品" : "";
    }
  }

  function applyCatalog(items, state) {
    catalog = items;
    const brands = [...new Set(catalog.map(item => item.brand).filter(Boolean))];
    if (!brands.includes(brand)) brand = "";
    filters.hidden = !brands.length;
    filters.replaceChildren(...["", ...brands].map(value => {
      const control = button(value || "全部", "catalog-brand", () => {
        brand = value;
        renderList();
      });
      control.dataset.brand = value;
      return control;
    }));
    renderList();
    onChange?.(items, state);
  }

  async function load() {
    if (loading) return;
    loading = true;
    let items;
    try {
      const url = pages ? new URL("./catalog.json", import.meta.url) : "/api/catalog";
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!Array.isArray(data.items)) throw Error();
      items = [];
      const seen = new Set();
      for (const item of data.items) {
        if (!item?.sku || item.status === "待整理") continue;
        const key = JSON.stringify([item.brand, item.name || item.sku].map(value => searchText(value).trim().replace(/\s+/g, " ")));
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(item);
        if (items.length === 4) break;
      }
    } catch {
      ready = false;
      applyCatalog([], "error");
      notice.textContent = "暫時無法查閱貨品，請重新載入或聯絡門市。";
      retry.hidden = false;
      return;
    } finally {
      loading = false;
    }
    // Keep the open product photo and keyboard focus if the feed hasn't changed.
    if (!ready || JSON.stringify(items) !== JSON.stringify(catalog)) applyCatalog(items, "ready");
    retry.hidden = true;
    ready = true;
  }

  retry.addEventListener("click", load);
  search.addEventListener("input", () => { if (ready) renderList(); });
  if (pages) {
    document.getElementById("checkRequests").hidden = true;
  } else {
    document.addEventListener("visibilitychange", () => { if (!document.hidden) void load(); });
    setInterval(() => { if (!document.hidden && canRefresh()) void load(); }, 60_000);
  }
  void load();
  return { reload: load };
}
