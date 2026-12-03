(() => {
  const sidebar = document.querySelector(".sidebar[data-workspace]");
  if (!sidebar) return;
  sidebar.innerHTML = `<a href="/" class="side-brand" aria-label="1314 Luxury 主網站"
          ><img src="/img/ai-mark.svg" alt="" /><span
            >1314 <i>Luxury</i></span
          ></a
        >
        <nav class="side-nav" aria-label="後台選單">
          <button
            data-view="conversations"
            class="nav-item active"
            aria-current="page"
          >
            <span class="nav-icon" aria-hidden="true">▤</span>客戶對話<span
              id="navUnread"
              class="nav-count"
              hidden
              >0</span
            >
          </button>
          <a href="/admin/products/" data-area="products" class="nav-item" aria-label="商品管理"><span class="nav-icon" aria-hidden="true">▦</span>商品管理</a>
          <a href="/admin/requests/" hidden data-area="requests" class="nav-item" aria-label="門市交班"><span class="nav-icon" aria-hidden="true">⇄</span>門市交班</a>
          <a href="/admin/patrol/" data-area="patrol" class="nav-item" aria-label="訊息巡查員"><span class="nav-icon" aria-hidden="true">◎</span>訊息巡查員</a>
          <a href="/admin/chat-simulator/" data-area="chat-simulator" class="nav-item"><span class="nav-icon" aria-hidden="true">◌</span>模擬聊天</a>
          <button data-view="studio" class="nav-item">
            <span class="nav-icon" aria-hidden="true">✧</span>AI 調試室
          </button>
        </nav>
        <div class="side-bottom">
          <div class="side-service">
            <span class="status-dot" id="sideDot"></span>
            <div>
              <strong id="sideStatus">正在連線</strong
              ><span id="sideModel">讀取 AI 狀態</span>
            </div>
          </div>
          <a href="/" target="_blank" rel="noopener" class="side-link"
            >查看品牌網站 <span aria-hidden="true">↗</span></a
          >
          <div class="owner">
            <span class="owner-avatar">K</span>
            <div><strong>店舖管理員</strong><small>店主</small></div>
            <button id="logoutBtn" aria-label="登出" title="登出">↪</button>
          </div>
        </div>`;
  window.setWorkspaceHandoffs = enabled => {
    sidebar.querySelector('[data-area="requests"]').hidden = enabled !== true;
  };
  const area = sidebar.dataset.workspace;
  const phone = window.useMobileSite?.() === true;
  const shellUrl = document.currentScript.src;
  if (phone) {
    document.documentElement.classList.add("staff-phone");
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = new URL("mobile/mobile.css", shellUrl);
    document.head.append(stylesheet);
  }
  if (phone || ["products", "patrol", "chat-simulator"].includes(area)) {
    window.staffSignIn = () => {
      const url = new URL(phone ? "mobile/" : "./", shellUrl);
      url.searchParams.set("next", location.pathname + location.search + location.hash);
      location.replace(url);
    };
  }
  const preview = document.documentElement.hasAttribute("data-pages-preview");
  if (!preview && area !== "home") {
    window.workspaceSession = fetch("/api/admin/session", { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          if (window.staffSignIn) window.staffSignIn();
          else location.replace("/admin/");
        }
        if (!response.ok) return null;
        const session = await response.json();
        window.setWorkspaceHandoffs(session.handoffsEnabled);
        sidebar.querySelector(".owner strong").textContent = session.username;
        if (session.role === "staff") {
          sidebar.querySelector(".owner small").textContent = "店員";
          sidebar.querySelector(".owner-avatar").textContent = session.username.slice(0, 1).toUpperCase();
          for (const selector of ['[data-view="conversations"]', '[data-view="studio"]']) {
            sidebar.querySelector(selector)?.remove();
          }
        }
        if (session.role === "owner" || (!session.role && session.username === "owner")) {
          const {mountChatDrawer} = await import("./chat-drawer.js");
          mountChatDrawer();
        }
        return session;
      })
      .catch(() => null);
  }
  if (preview) {
    sidebar.querySelector('[data-area="chat-simulator"]').remove();
    sidebar.querySelector(".owner").remove();
    sidebar.querySelector(".side-service").remove();
    for (const actions of document.querySelectorAll(".page-heading .heading-actions")) {
      const status = document.createElement("span");
      status.className = "preview-status";
      status.textContent = "公開唯讀預覽";
      actions.prepend(status);
    }
  }
  if (phone) {
    window.mobileShellReady = import("./mobile/module.js").then(module => module.installMobileModule(area));
  }
  if (area === "home") return;
  for (const button of sidebar.querySelectorAll("button[data-view]")) {
    const link = document.createElement("a");
    link.href = "/admin/#" + button.dataset.view;
    link.dataset.view = button.dataset.view;
    link.className = "nav-item";
    link.innerHTML = button.innerHTML;
    sidebar.querySelector("#navUnread")?.remove();
    link.querySelector("#navUnread")?.remove();
    button.replaceWith(link);
  }
  const current = sidebar.querySelector(`[data-area="${area}"]`);
  current.classList.add("active");
  current.setAttribute("aria-current", "page");
  sidebar.querySelector(".side-service")?.remove();
  if (preview) return;
  sidebar.querySelector("#logoutBtn").onclick = async () => {
    try {
      const response = await fetch("/api/admin/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!response.ok && response.status !== 401) throw Error();
      location.replace("/admin/");
    } catch {
      document.querySelector("#notice").textContent = "未能登出，請再試一次。";
    }
  };
})();
