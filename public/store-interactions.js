// 顧客諮詢與直播共用同一套資料與互動，兩個入口各自控制版面與導覽。
const pagesPreview = document.documentElement.hasAttribute("data-pages-preview");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function initConcierge({ mobile = false, greetingDelay = 0 } = {}) {
  const stage = $("#concierge");
  const log = $("#chatLog");
  const form = $("#chatForm");
  const input = $("#chatInput");
  const sendBtn = $("#sendBtn");
  const chips = $("#chips");
  const resetBtn = $("#newChat");
  if (pagesPreview) {
    input.placeholder = "輸入想向門市查詢的問題…";
    input.dataset.short = "輸入門市查詢…";
    sendBtn.setAttribute("aria-label", "準備 WhatsApp 查詢");
    stage.setAttribute("aria-label", "1314 門市查詢");
    $(".stage__note").replaceChildren(mobile ? "此預覽會準備 WhatsApp 草稿，由你確認後發送給 " : "門市查詢經 ", $(".stage__note a"), mobile ? "。" : " 跟進。");
  }

  // 窄螢幕用較短的提示文字，避免換行被裁切
  const longHint = input.placeholder;
  const narrow = matchMedia("(max-width: 560px)");
  const syncHint = () => { input.placeholder = narrow.matches && input.dataset.short ? input.dataset.short : longHint; };
  narrow.addEventListener("change", syncHint);
  syncHint();

  const GREETING = pagesPreview
    ? "想睇手袋，定係查詢寄賣？"
    : "你好，我係 1314 門市顧問。想睇邊款手袋？😊";
  let history = [];
  let conversationId = null;
  let busy = false;

  function typeGreeting() {
    const typed = $("#greetingTyped");
    $("#greetingFull").textContent = GREETING;
    if (mobile || calm) {
      typed.textContent = GREETING;
      $("#greeting").classList.add("is-done");
      return;
    }
    let i = 0;
    const tick = () => {
      typed.textContent = GREETING.slice(0, ++i);
      if (i < GREETING.length) setTimeout(tick, /[，。？]/.test(GREETING[i - 1]) ? 260 : 55);
      else setTimeout(() => $("#greeting").classList.add("is-done"), 1400);
    };
    tick();
  }

  function addMsg(role, text = "") {
    const el = document.createElement("div");
    el.className = `msg msg--${role === "user" ? "user" : "bot"}`;
    el.textContent = text;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  // 用 View Transition 包住版面切換；若過渡被中止（例如分頁在背景），仍確保狀態已套用
  function transition(apply) {
    if (mobile || !document.startViewTransition || calm || document.hidden) return apply();
    let done = false;
    const run = () => { if (!done) { done = true; apply(); } };
    const vt = document.startViewTransition(run);
    vt.ready.catch(() => {});
    vt.updateCallbackDone.catch(run);
    vt.finished.catch(run);
  }

  function enterChat() {
    // 確保對話舞台完整在畫面內（導覽列不會遮住標題）
    if (!mobile && Math.abs(stage.getBoundingClientRect().top) > 4) {
      scrollTo({ top: stage.offsetTop, behavior: calm ? "auto" : "smooth" });
    }
    if (stage.classList.contains("is-chat")) return;
    const apply = () => {
      stage.classList.add("is-chat");
      log.hidden = false;
      resetBtn.hidden = false;
    };
    transition(apply); // 支援 View Transitions 的瀏覽器會有平滑的版面過渡
  }

  function resetChat() {
    if (busy) return;
    conversationId = null;
    history = [];
    log.innerHTML = "";
    const apply = () => {
      stage.classList.remove("is-chat");
      log.hidden = true;
      resetBtn.hidden = true;
    };
    transition(apply);
    if (!mobile) input.focus();
  }

  function setThinking(on) {
    stage.classList.toggle("is-thinking", on);
    resetBtn.disabled = on;
    window.fluid?.setEnergy?.(on ? 1 : 0);
  }

  async function send(text) {
    text = text.trim();
    if (!text || busy) return;
    if (pagesPreview) {
      enterChat();
      addMsg("user", text);
      const contact = $(".stage__note a").cloneNode(false);
      const destination = new URL(contact.href);
      destination.searchParams.set("text", text);
      contact.href = destination.href;
      contact.textContent = "前往 WhatsApp";
      addMsg("assistant", "查詢內容已準備好。你可以在 WhatsApp 確認後發送給門市。 ").append(contact);
      input.value = "";
      autoGrow();
      updateSend();
      return;
    }
    busy = true;
    updateSend();
    enterChat();

    const questionBubble = addMsg("user", text);
    history.push({ role: "user", content: text });
    input.value = "";
    autoGrow();

    const typing = document.createElement("div");
    typing.className = "msg msg--bot msg--typing";
    typing.setAttribute("aria-label", "小助手輸入中");
    typing.innerHTML = "<i></i><i></i><i></i>";
    log.appendChild(typing);
    log.scrollTop = log.scrollHeight;
    setThinking(true);

    let bubble = null;
    let reply = "";
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-20), conversationId }),
      });
      if (res.headers.get("X-Conversation-Id")) conversationId = res.headers.get("X-Conversation-Id");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const inquiryStatus = res.headers.get("X-Inquiry-Status");
      if (inquiryStatus) {
        const receipt = document.createElement("small");
        receipt.className = "inquiry-receipt";
        receipt.setAttribute("role","status");
        receipt.textContent = inquiryStatus === "registered" ? "門市已收到詢價" : "詢價等候登記";
        questionBubble.append(receipt);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        reply += decoder.decode(value, { stream: true });
        if (!bubble) {
          typing.remove();
          bubble = addMsg("assistant");
        }
        bubble.textContent = reply;
        log.scrollTop = log.scrollHeight;
      }
      reply += decoder.decode();
      if (!reply.trim()) throw new Error("Empty chat response");
      bubble.textContent = reply;
    } catch (err) {
      reply = "";
      bubble?.remove();
      addMsg("assistant", "網絡好似有啲問題，可以再試一次，或者直接 WhatsApp +852 9417 7866 搵我哋。");
      console.warn("[chat]", err);
    } finally {
      typing.remove();
      setThinking(false);
    }

    if (reply.trim()) history.push({ role: "assistant", content: reply.trim() });
    else history.pop(); // 保持 user / assistant 交替

    busy = false;
    updateSend();
    if (!mobile) input.focus({ preventScroll: true });
  }

  function autoGrow() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 140) + "px";
  }
  function updateSend() {
    sendBtn.disabled = busy || !input.value.trim();
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    send(input.value);
  });
  input.addEventListener("input", () => { autoGrow(); updateSend(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send(input.value);
    }
  });
  chips.addEventListener("click", (e) => {
    const button = e.target.closest("button");
    if (button) send(button.textContent);
  });
  resetBtn.addEventListener("click", resetChat);

  if (greetingDelay) setTimeout(typeGreeting, greetingDelay);
  else typeGreeting();
}

export function initLive() {
  const pad = (n) => String(n).padStart(2, "0");
  const player = $("#player");
  const replayList = $("#replays");
  const FB_PAGE = "https://www.facebook.com/1314LuxuryForLady/live_videos";
  let liveState = { live: false, liveUrl: "", pageUrl: FB_PAGE, replays: [] };
  let playing = "";

  const isFb = (u) => { try { const x = new URL(u); return x.protocol === "https:" && /(^|\.)facebook\.com$/.test(x.hostname); } catch { return false; } };

  // 按下才載入 Facebook 播放器：未睇片的客人不會被第三方追蹤，首屏亦更快
  function play(url) {
    if (!isFb(url)) return;
    playing = url;
    const f = document.createElement("iframe");
    f.src = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false&autoplay=true&mute=0`;
    f.title = "1314 Luxury Facebook 直播";
    f.allow = "autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share";
    f.allowFullscreen = true;
    f.referrerPolicy = "origin-when-cross-origin";
    player.querySelector("iframe")?.remove();
    player.appendChild(f);
    $("#playerPoster").hidden = true;
    $$("a", replayList).forEach((a) => a.classList.toggle("is-playing", a.href === url));
  }

  function renderLive(d) {
    liveState = d;
    document.body.classList.toggle("is-live", d.live);
    const navLabel = $("#navLive span");
    if (navLabel) navLabel.textContent = d.live ? "直播中" : "直播";
    const hasReplay = d.replays.length > 0;
    $("#liveStatus span").textContent = d.live ? "直播進行中 · 立即收睇" : (hasReplay ? "目前未開播 · 可重溫最近直播" : "目前未開播");
    $("#playerLabel").textContent = d.live ? "直播進行中 — 立即收睇" : (hasReplay ? "播放最近一場直播重溫" : "進入 Facebook 直播間");
    $("#liveGo").href = d.live ? d.liveUrl : d.pageUrl;
    $("#liveGo span").textContent = d.live ? "去 Facebook 留言互動" : "進入 Facebook 直播間";
    const toast = $("#liveToast");
    if (toast) {
      toast.hidden = !d.live || toast.dataset.seen === d.liveUrl;
      toast.href = "#live";
    }

    replayList.innerHTML = "";
    d.replays.forEach((v, i) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = v.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.innerHTML = `<span>N°${pad(i + 1)}</span><b></b><em></em><i aria-hidden="true">觀看</i>`;
      $("b", a).textContent = v.title || "直播重溫";
      $("em", a).textContent = v.duration || "";
      a.classList.toggle("is-playing", v.url === playing);
      a.addEventListener("click", (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return; // 保留「新分頁開啟」
        e.preventDefault();
        play(v.url);
        player.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" });
      });
      li.appendChild(a);
      replayList.appendChild(li);
    });
  }

  $("#playerPoster").addEventListener("click", () => {
    const url = liveState.live ? liveState.liveUrl : liveState.replays[0]?.url;
    url ? play(url) : window.open(liveState.pageUrl, "_blank", "noopener");
  });
  $("#liveToast")?.addEventListener("click", (e) => {
    e.currentTarget.dataset.seen = liveState.liveUrl;
    e.currentTarget.hidden = true;
  });

  let lastResponse;
  let polling = false;
  async function pollLive() {
    if (document.hidden || polling) return;
    polling = true;
    try {
      const r = await fetch(pagesPreview ? new URL("./live.json", import.meta.url) : "/api/live");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      const snapshot = JSON.stringify(d);
      if (snapshot !== lastResponse) {
        renderLive(d);
        lastResponse = snapshot;
      }
    } catch (err) {
      console.warn("[live]", err);
    } finally {
      polling = false;
    }
  }
  void pollLive();
  if (!pagesPreview) {
    setInterval(pollLive, 90_000);
    document.addEventListener("visibilitychange", pollLive);
  }
  return function stopPlayback() {
    if (!playing) return;
    playing = "";
    player.querySelector("iframe")?.remove();
    $("#playerPoster").hidden = false;
    $$("a.is-playing", replayList).forEach(link => link.classList.remove("is-playing"));
  };
}
