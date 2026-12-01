import { labels, node, requestFacts, requestHistory, stateLabel } from "../requests/request-view.js";

function handoffRecord(item) {
  const record = node("article", "", "product-handoff");
  const heading = node("header", "", "product-handoff__heading");
  heading.append(node("h3", labels[item.kind]), node("span", stateLabel(item), "muted"));
  record.append(heading, requestFacts(item), node("h4", "處理紀錄"), requestHistory(item));
  return record;
}

export async function showProductHandoffs(container, product, { preview }) {
  if (preview) {
    container.replaceChildren(node("p", "交班紀錄只供已登入的門市同事查閱。", "muted"));
    return;
  }
  const message = node("p", "正在讀取交班紀錄…", "muted");
  message.setAttribute("role", "status");
  container.replaceChildren(message);
  try {
    const response = await fetch("/api/admin/requests?sku=" + encodeURIComponent(product.sku), {
      cache: "no-store", signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw Error(data.error || "暫時無法讀取交班紀錄。");
    }
    const { items } = await response.json();
    if (!message.isConnected) return;
    const records = items.filter(item => item.sku === product.sku);
    if (records.length) container.replaceChildren(...records.map(handoffRecord));
    else message.textContent = "此貨品暫無可查看的交班紀錄。";
  } catch (error) {
    if (!message.isConnected) return;
    message.textContent = error.name === "TypeError" || error.name === "TimeoutError"
      ? "未能連線，請重新載入交班紀錄。" : error.message;
    const retry = node("button", "重新載入", "button secondary");
    retry.type = "button";
    retry.onclick = () => showProductHandoffs(container, product, { preview });
    container.append(retry);
  }
}
