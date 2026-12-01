import { initConcierge, initLive } from "../store-interactions.js";
import { initCollection } from "./collection.js";

const panels = new Map([...document.querySelectorAll("[data-screen]")].map(panel => [panel.dataset.screen, panel]));
const tabs = document.querySelectorAll("[data-tab]");
const pagesPreview = document.documentElement.hasAttribute("data-pages-preview");
if (pagesPreview) {
  document.getElementById("chatTitle").textContent = "門市查詢";
  const label = document.createElement("p");
  label.className = "fine sample-note";
  label.textContent = "公開樣例 · 價錢及現貨請向門市確認。";
  document.getElementById("homeProducts").before(label);
}
initConcierge({ mobile: true });
const stopLive = initLive();
const collection = initCollection();

const titles = { top: "手機選物店", edit: "手袋目錄", item: "商品詳情", concierge: pagesPreview ? "門市查詢" : "門市小助手",
  boutique: "尖沙咀門市", services: "寄賣與門市服務", maison: "關於我們", live: "門市直播" };
const parentTab = { item: "edit", services: "boutique", maison: "boutique", live: "top" };
const positions = new Map();
let active = "";
if ("scrollRestoration" in history) history.scrollRestoration = "manual";

function readRoute() {
  const hash = location.hash.slice(1) || "top";
  if (hash.startsWith("item/")) {
    let sku = "";
    try { sku = decodeURIComponent(hash.slice(5)); } catch { /* An invalid link shows the unavailable product view. */ }
    return { name: "item", key: hash, sku: sku || "?" };
  }
  const name = panels.has(hash) && hash !== "item" ? hash : "top";
  return { name, key: name };
}

function renderRoute(restore = false) {
  const route = readRoute();
  if (active === route.key) return;
  const previous = active;
  active = route.key;
  if (previous === "live") stopLive();
  const panel = panels.get(route.name);
  for (const other of panels.values()) other.hidden = other !== panel;
  for (const tab of tabs) {
    if (tab.dataset.tab === (parentTab[route.name] || route.name)) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  collection.showProduct(route.sku || null);
  document.title = (route.sku ? route.sku + " · " : "") + titles[route.name] + "｜1314 Luxury";
  if (previous) {
    const previousCard = restore && previous.startsWith("item/") && panel.querySelector(
      'a[href="' + CSS.escape("#" + previous) + '"]'
    );
    const focus = previousCard || panel;
    if (focus === panel) panel.tabIndex = -1;
    focus.focus({ preventScroll: true });
  }
  window.scrollTo(0, restore ? positions.get(route.key) || 0 : 0);
}

document.addEventListener("click", event => {
  const link = event.target.closest("a[href^='#']");
  if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  positions.set(active, window.scrollY);
  if (link.id === "backToBags" && ["top", "edit"].includes(history.state?.bagOrigin)) {
    history.back();
    return;
  }
  if (link.hash === location.hash) { window.scrollTo(0, 0); return; }
  history.pushState({ bagOrigin: link.hash.startsWith("#item/") ? active : null }, "", link.hash);
  renderRoute();
});
window.addEventListener("popstate", () => { positions.set(active, window.scrollY); renderRoute(true); });
window.addEventListener("hashchange", () => renderRoute(true));
renderRoute();
