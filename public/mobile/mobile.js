import { initConcierge, initLive } from "../store-interactions.js";
import { initCollection } from "./collection.js";

const panels = new Map([...document.querySelectorAll("[data-screen]")].map(panel => [panel.dataset.screen, panel]));
const tabs = document.querySelectorAll("[data-tab]");
const pagesPreview = document.documentElement.hasAttribute("data-pages-preview");
if (pagesPreview) {
  document.getElementById("chatTitle").textContent = "AI 顧問預覽";
  const label = document.createElement("p");
  label.className = "fine sample-note";
  label.textContent = "公開樣例 · 價錢及現貨請向門市確認。";
  document.getElementById("homeProducts").before(label);
}
initConcierge({ mobile: true });
const stopLive = initLive();
const collection = initCollection();

const titles = { top: "手機選物店", edit: "手袋目錄", item: "商品詳情",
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
const advisor = document.getElementById("concierge");
const launcher = document.getElementById("advisorLauncher");
const viewport = window.visualViewport;
let dismissing = false;

function fitAdvisor() {
  if (!viewport) return;
  advisor.style.setProperty("--advisor-viewport", viewport.height + "px");
  const keyboard = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
  advisor.style.setProperty("--advisor-keyboard", keyboard + "px");
}

function showAdvisor() {
  if (advisor.open) return;
  fitAdvisor();
  advisor.showModal();
  launcher.setAttribute("aria-expanded", "true");
  const log = document.getElementById("chatLog");
  log.scrollTop = log.scrollHeight;
  viewport?.addEventListener("resize", fitAdvisor);
  viewport?.addEventListener("scroll", fitAdvisor);
}

function openAdvisor() {
  if (advisor.open) return;
  history.pushState({ ...history.state, advisorOpen: true }, "");
  showAdvisor();
}

function dismissAdvisor() {
  if (dismissing || !advisor.open) return;
  dismissing = true;
  history.back();
}

function syncLocation(restore = false) {
  // Old enquiry links now open the window above the current screen.
  if (location.hash === "#concierge") {
    if (advisor.open) {
      // Discard a duplicate legacy link above the already-open window.
      if (!dismissing) {
        dismissing = true;
        history.back();
      }
      return;
    }
    history.replaceState(null, "", "#" + (active || "top"));
    renderRoute(restore);
    openAdvisor();
    return;
  }
  dismissing = false;
  if (!history.state?.advisorOpen && advisor.open) {
    advisor.close();
    launcher.setAttribute("aria-expanded", "false");
    viewport?.removeEventListener("resize", fitAdvisor);
    viewport?.removeEventListener("scroll", fitAdvisor);
  }
  renderRoute(restore);
  if (history.state?.advisorOpen) showAdvisor();
}

launcher.addEventListener("click", openAdvisor);
document.getElementById("closeAdvisor").addEventListener("click", dismissAdvisor);
advisor.addEventListener("cancel", event => { event.preventDefault(); dismissAdvisor(); });
advisor.addEventListener("click", event => {
  if (event.target !== advisor) return;
  const bounds = advisor.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) dismissAdvisor();
});
window.addEventListener("popstate", () => { positions.set(active, window.scrollY); syncLocation(true); });
window.addEventListener("hashchange", () => syncLocation(true));
syncLocation();
