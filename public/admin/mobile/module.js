import { isOwner, mountNavigation, pageUrl, preview, sessionRequest } from "./navigation.js";

export async function installMobileModule(area) {
  const shell = document.querySelector(".workspace");
  let session;
  if (!preview) {
    try {
      session = area === "home" ? await sessionRequest("session") : await window.workspaceSession;
    } catch (error) {
      if (error.status === 401) window.staffSignIn();
    }
    if (!session) {
      const notice = document.querySelector("#notice, #updatedLabel");
      if (notice) notice.textContent = "暫時無法讀取登入狀態，請重新整理。";
      return false;
    }
    if (!isOwner(session) && area === "home") {
      location.replace(pageUrl("desk"));
      return false;
    }
  }
  const owner = preview || isOwner(session);
  const mast = document.createElement("header");
  mast.className = "staff-mast staff-module-head";
  const desk = document.createElement("a");
  desk.href = pageUrl("desk");
  desk.textContent = "‹  工作台";
  const brand = document.createElement("span");
  brand.className = "staff-brand";
  brand.innerHTML = "1314 <i>Luxury</i>";
  mast.append(desk, brand);
  shell.prepend(mast);
  const drawNav = () => mountNavigation(shell, area === "home" ? (location.hash === "#studio" ? "studio" : "conversations") : area, owner, session?.handoffsEnabled === true);
  drawNav();
  addEventListener("hashchange", drawNav);
  if (area === "patrol") {
    document.querySelector("#patrolMain h1").classList.remove("sr-only");
    const desk = document.querySelector("#quoteDesk");
    const back = document.createElement("button");
    back.type = "button";
    back.className = "staff-back";
    back.textContent = "‹  詢價個案";
    desk.prepend(back);
    const switchCase = detail => {
      desk.classList.toggle("staff-case-open", detail);
      (detail ? back : desk.querySelector('.flow-case[aria-current="true"]'))?.focus({ preventScroll: true });
      desk.scrollIntoView({block: "start"});
    };
    desk.addEventListener("click", event => {
      if (event.target.closest(".flow-case")) switchCase(true);
    });
    back.addEventListener("click", () => switchCase(false));
  }
  return true;
}
