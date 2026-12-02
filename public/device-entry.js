// Run before the desktop styles load. Changing orientation during a task keeps it open.
(() => {
  const current = new URL(location.href);
  const requested = current.searchParams.get("view");
  let preference = null;
  try {
    if (requested === "mobile" || requested === "desktop") {
      sessionStorage.setItem("1314-site-view", requested);
    }
    preference = sessionStorage.getItem("1314-site-view");
  } catch { /* The current URL still works when browser storage is unavailable. */ }
  if (requested === "mobile" || requested === "desktop") preference = requested;
  window.useMobileSite = () => {
    if (preference) return preference === "mobile";
    return matchMedia("(max-width: 767px), (pointer: coarse) and (max-width: 960px) and (max-height: 540px)").matches;
  };
  const { mobile, keepHash = "" } = document.currentScript.dataset;
  if (!mobile || !window.useMobileSite()) return;
  if (current.hash && keepHash.split(/\s+/).includes(current.hash.slice(1))) return;
  const target = new URL(mobile, current);
  target.search = current.search;
  target.hash = current.hash;
  location.replace(target);
})();
