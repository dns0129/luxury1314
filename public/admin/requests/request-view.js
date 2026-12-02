export const labels = { photo: "補圖", appointment: "到店預約" };
const events = { create: "建立工作單", assign: "分派工作", handoff: "交班", confirm: "確認預約", complete: "完成工作", cancel: "取消工作" };
export const dateFormat = new Intl.DateTimeFormat("zh-HK", {
  timeZone: "Asia/Hong_Kong", month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

export function stateLabel(item) {
  if (item.status === "pending") return item.kind === "photo" ? "待補圖" : "待確認預約";
  return {confirmed: "已確認預約", done: "已完成", cancelled: "已取消"}[item.status];
}

export function requestFacts(item) {
  const body = document.createDocumentFragment();
  if (item.note) body.append(node("p", item.note, "request-note"));
  const info = node("dl", "", "visitor-info");
  info.append(node("dt", "負責人"), node("dd", item.assignee || "待分派"));
  for (const [label, stamp] of [["跟進期限",item.dueAt],["期望到店",item.requestedAt],["確認到店",item.scheduledAt]]) {
    if (stamp) info.append(node("dt", label), node("dd", dateFormat.format(new Date(stamp)) + "（香港）"));
  }
  body.append(info);
  if (item.hasPhoto) {
    const photo = node("img", "", "request-photo");
    photo.alt = item.sku + " 工作單補圖";
    photo.loading = "lazy";
    photo.src = "/api/admin/requests/" + encodeURIComponent(item.id) + "/photo";
    body.append(photo);
  }
  return body;
}

export function requestHistory(item) {
  const history = node("ol", "", "request-history");
  for (const entry of [...item.history].reverse()) {
    const line = node("li");
    const actor = entry.actor === "visitor" ? "顧客" : entry.actor;
    const who = entry.action === "handoff" ? (entry.fromAssignee || "待分派") + " → " + entry.assignee : entry.assignee;
    line.append(node("strong", events[entry.action] || entry.action));
    if (who) line.append(document.createTextNode(" · " + who));
    line.append(node("time", dateFormat.format(new Date(entry.at)) + (actor ? " · " + actor : ""), "muted"));
    if (entry.note) line.append(node("p", entry.note));
    history.append(line);
  }
  return history;
}
