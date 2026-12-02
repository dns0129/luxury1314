// 1314 Luxury — 桌面首頁
import { initConcierge, initLive } from "./store-interactions.js";

(() => {
  const pagesPreview = document.documentElement.hasAttribute("data-pages-preview");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  $("#year").textContent = new Date().getFullYear();

  /* ---------- 開場動畫：每個瀏覽階段只播一次 ---------- */
  let seen = false;
  try { seen = sessionStorage.getItem("intro") === "1"; sessionStorage.setItem("intro", "1"); } catch {}
  const introDelay = calm || seen ? 0 : 1900;
  setTimeout(() => document.body.classList.remove("is-loading"), introDelay);
  initConcierge({ greetingDelay: introDelay + (calm ? 0 : 1300) });

  /* ---------- 導覽列：捲動後變實色，向下捲時收起 ---------- */
  const nav = $("#nav");
  let lastY = scrollY;
  function onNav() {
    const y = scrollY;
    nav.classList.toggle("is-scrolled", y > 40);
    nav.classList.toggle("is-hidden", y > 400 && y > lastY + 4);
    if (y < lastY - 4 || y < 400) nav.classList.remove("is-hidden");
    // 捲過一半後，回彈露出的底色改成頁腳的深莓色
    document.documentElement.classList.toggle("at-end", y > (document.documentElement.scrollHeight - innerHeight) / 2);
    lastY = y;
  }

  /* ---------- 滾動顯現 ---------- */
  const revealer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("is-in");
      revealer.unobserve(e.target);
      const n = e.target.querySelector("[data-count]");
      if (n) countUp(n);
    }
  }, { rootMargin: "0px 0px -12% 0px" });
  // 同一組內的元素依序延遲出現
  for (const group of [".facts", ".service-list", ".steps"]) {
    $$(`${group} > [data-reveal]`).forEach((el, i) => el.style.setProperty("--d", `${i * 0.12}s`));
  }
  $$("[data-reveal]").forEach((el) => revealer.observe(el));

  function countUp(el) {
    const end = Number(el.dataset.count);
    if (calm) return;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 1600);
      el.textContent = Math.round(end * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------- 品牌宣言：隨捲動逐字點亮 ---------- */
  const manifesto = $("#manifesto");
  const accentFrom = manifesto.textContent.indexOf("奢侈品。", 12);
  let idx = 0;
  const chars = [];
  manifesto.innerHTML = manifesto.innerHTML
    .split(/(<br\s*\/?>)/)
    .map((part) => {
      if (part.startsWith("<br")) return part;
      return [...part].map((c) => {
        const accent = idx >= accentFrom && idx < accentFrom + 3;
        idx++;
        return `<span class="ch${accent ? " is-accent" : ""}">${c}</span>`;
      }).join("");
    })
    .join("");
  chars.push(...$$(".ch", manifesto));
  manifesto.setAttribute("aria-label", "不只是包包奢侈，而是讓你整個人變成奢侈品。");

  function onManifesto() {
    const r = manifesto.getBoundingClientRect();
    const start = innerHeight * 0.85, end = innerHeight * 0.3;
    const p = Math.min(1, Math.max(0, (start - r.top) / (start - end + r.height * 0.5)));
    const lit = Math.round(p * chars.length);
    chars.forEach((c, i) => c.classList.toggle("is-lit", i < lit));
  }

  /* ---------- 視差 ---------- */
  const parallax = $$("[data-parallax]");
  function onParallax() {
    for (const el of parallax) {
      const r = el.getBoundingClientRect();
      const offset = (r.top + r.height / 2 - innerHeight / 2) * Number(el.dataset.parallax);
      el.style.transform = `translate3d(0,${offset.toFixed(1)}px,0)`;
    }
  }

  let ticking = false;
  addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      onNav();
      onManifesto();
      if (!calm) onParallax();
      ticking = false;
    });
  }, { passive: true });
  onNav();
  onManifesto();

  const stage = $("#concierge");
  const input = $("#chatInput");
  new IntersectionObserver(([entry]) => {
    document.body.classList.toggle("at-catalog", entry.isIntersecting);
  }).observe($("#edit"));
  const launcher = $("#aiLauncher");
  if (pagesPreview) {
    launcher.setAttribute("aria-label", "聯絡門市");
    $(".fab__label", launcher).textContent = "聯絡門市";
  }
  // 浮動 AI 按鈕：離開首屏後出現，按下返回對話舞台
  new IntersectionObserver(([e]) => {
    document.body.classList.toggle("at-stage", e.intersectionRatio > 0.35);
  }, { threshold: [0, 0.35, 1] }).observe(stage);
  launcher.addEventListener("click", () => {
    stage.scrollIntoView({ behavior: calm ? "auto" : "smooth" });
    setTimeout(() => input.focus({ preventScroll: true }), calm ? 0 : 700);
  });

  new IntersectionObserver(([entry]) => {
    document.body.classList.toggle("at-live", entry.isIntersecting);
  }).observe($("#live"));
  initLive();
})();
