import { isOwner, mountNavigation, pageUrl, preview, resumeDestination, sessionRequest, taskLink } from "./navigation.js";

const byId = id => document.getElementById(id);
const status = byId("connectionStatus");
const form = byId("staffForm");

function showLogin(error = "") {
  byId("staffLogin").hidden = false;
  byId("staffDesk").hidden = true;
  byId("identity").textContent = "";
  byId("staffError").textContent = error;
  byId("staffPassword").value = "";
  status.hidden = true;
  document.querySelector(".staff-tabs")?.remove();
}

function showDesk(session) {
  const owner = preview || isOwner(session);
  const handoffsEnabled = !preview && session?.handoffsEnabled === true;
  const hashTarget = ["#conversations", "#studio"].includes(location.hash) ? pageUrl(location.hash.slice(1)).href : "";
  const next = resumeDestination(new URLSearchParams(location.search).get("next") || hashTarget, owner, handoffsEnabled);
  if (next) { location.replace(next); return; }
  status.hidden = true;
  byId("staffLogin").hidden = true;
  byId("staffDesk").hidden = false;
  byId("identity").textContent = preview ? "公開唯讀預覽" : session.username + " · " + (owner ? "店主" : "店員");
  byId("dailyTasks").replaceChildren(taskLink("products"));
  if (!preview) byId("dailyTasks").append(taskLink("chat-simulator"));
  if (!owner) byId("dailyTasks").append(taskLink("patrol"));
  if (handoffsEnabled) byId("dailyTasks").append(taskLink("requests"));
  const menu = byId("ownerTasks");
  menu.hidden = !owner;
  if (owner) {
    const areas = ["conversations", "patrol", "studio"];
    if (!preview) areas.splice(2, 0, "source");
    menu.replaceChildren(...areas.map(area => taskLink(area)));
  }
  byId("staffLogout").hidden = preview;
  mountNavigation(document.body, "desk", owner, handoffsEnabled);
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (preview) return;
  byId("staffSubmit").disabled = true;
  byId("staffError").textContent = "";
  try {
    await sessionRequest("login", Object.fromEntries(new FormData(form)));
    byId("staffPassword").value = "";
    showDesk(await sessionRequest("session"));
  } catch (error) {
    byId("staffError").textContent = error.message;
  } finally { byId("staffSubmit").disabled = false; }
});
byId("staffLogout").addEventListener("click", async () => {
  if (preview) return;
  byId("staffLogout").disabled = true;
  try {
    await sessionRequest("logout", {});
    location.replace(pageUrl("desk"));
  } catch (error) {
    if (error.status === 401) { location.replace(pageUrl("desk")); return; }
    status.hidden = false;
    status.textContent = error.message;
    byId("staffLogout").disabled = false;
  }
});
if (preview) showDesk(null);
else {
  try { showDesk(await sessionRequest("session")); }
  catch (error) { showLogin(error.status === 401 ? "" : "無法讀取登入狀態，請重新登入。"); }
}
