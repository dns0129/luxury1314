const adminRoot = new URL("../", import.meta.url);
const routes = {
  desk: ["工作台", "門市工作台", "mobile/", '<path d="M3.5 10.5 12 3l8.5 7.5V20h-6v-6h-5v6h-6z"/>'],
  products: ["商品", "商品管理", "products/", '<path d="M5 8h14l1 12H4L5 8Zm4 0V6a3 3 0 0 1 6 0v2"/>'],
  source: ["原聊天", "原聊天", "patrol/?sourceChat=list", '<path d="M3 5h16v10H8l-5 4zM7 9h8"/>'],
  requests: ["交班", "門市交班", "requests/", '<path d="M3 8h16m-4-5 5 5-5 5M21 16H5m4-5-5 5 5 5"/>'],
  conversations: ["對話", "客戶對話", "#conversations", '<path d="M4 4h16v12H9l-5 4V4Zm4 5h8m-8 3h5"/>'],
  "chat-simulator": ["模擬聊天", "模擬聊天", "chat-simulator/", '<path d="M3 4h15v11H8l-5 4V4Zm7 14h5l5 3v-9"/>'],
  patrol: ["巡查", "訊息巡查員", "patrol/", '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>'],
  studio: ["AI", "AI 調試室", "#studio", '<path d="M3 7h9m5 0h4M3 17h3m5 0h10"/><circle cx="14" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>']
};
export const preview = document.documentElement.hasAttribute("data-pages-preview");
export const isOwner = session => session?.role === "owner" || (!session?.role && session?.username === "owner");
export function pageUrl(area) {
  const url = new URL(routes[area][2], adminRoot);
  if (window.useMobileSite?.() === false && document.querySelector(".staff-home")) url.searchParams.set("view", "mobile");
  return url;
}

export function resumeDestination(value, owner, handoffsEnabled = false) {
  if (!value) return null;
  let url;
  try { url = new URL(value, adminRoot); } catch { return null; }
  if (url.origin !== adminRoot.origin || !url.pathname.startsWith(adminRoot.pathname)) return null;
  const part = url.pathname.slice(adminRoot.pathname.length).replace(/index\.html$/, "").replace(/\/$/, "");
  if (part === "products" || part === "chat-simulator" || (part === "requests" && handoffsEnabled)) return url;
  if (part === "patrol") {
    if (!owner) { url.searchParams.delete("sourceChat"); if (url.hash !== "#new") url.hash = "quotes"; }
    return url;
  }
  if (owner && !part && ["#studio", "#conversations"].includes(url.hash)) return url;
  return null;
}

export function taskLink(area, compact = false) {
  const [label, name, , drawing] = routes[area];
  const anchor = document.createElement("a");
  anchor.href = pageUrl(area);
  anchor.dataset.task = area;
  anchor.setAttribute("aria-label", name);
  // All icon paths and text labels are fixed workspace navigation assets.
  anchor.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">' + drawing + "</svg><span>" + (compact ? label : name) + "</span>";
  return anchor;
}

export function mountNavigation(container, activeArea, owner, handoffsEnabled = false) {
  const nav = document.createElement("nav");
  nav.className = "staff-tabs";
  nav.setAttribute("aria-label", "手機工作台");
  const areas = ["desk", "products"];
  if (handoffsEnabled) areas.push("requests");
  if (activeArea === "chat-simulator") areas.push(activeArea);
  else if (owner) areas.push(["patrol", "studio"].includes(activeArea) ? activeArea : "conversations");
  else areas.push("patrol");
  for (const area of areas) {
    const link = taskLink(area, true);
    if (area === activeArea) link.setAttribute("aria-current", "page");
    nav.append(link);
  }
  container.querySelector(".staff-tabs")?.remove();
  container.append(nav);
}

export async function sessionRequest(path, credentials) {
  const options = { cache: "no-store" };
  if (credentials) Object.assign(options, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(credentials)
  });
  const response = await fetch("/api/admin/" + path, options);
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || "暫時無法連接工作台。"), { status: response.status });
  return data;
}
