const ns = "http://www.w3.org/2000/svg";
function node(tag, cls, value) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value !== undefined) el.textContent = value;
  return el;
}

function shape(tag, attributes) {
  const el = document.createElementNS(ns, tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  return el;
}

function heading(label, caption) {
  const head = node("div", "chart-heading");
  head.append(node("h2", "", label), node("span", "", caption));
  return head;
}

function trend(id, label, days) {
  const root = document.getElementById(id);
  if (!root || !days?.length) return;
  const plot = node("div", "daily-chart");
  const graph = shape("svg", {viewBox:"0 0 600 80", preserveAspectRatio:"none", "aria-hidden":"true"});
  const high = Math.max(1, ...days.map(day => day.value));
  const points = days.map(({value}, i) => [600 * (i + 0.5) / days.length, 73 - 64 * value / high]);
  const line = points.map(point => point.join(",")).join(" ");
  graph.append(shape("polygon", {points:[points[0][0]+",74",line,points.at(-1)[0]+",74"].join(" "),class:"chart-fill"}),
    shape("polyline",{points:line,class:"chart-line","vector-effect":"non-scaling-stroke"}));
  plot.append(graph);
  const axis = node("ol", "chart-axis");
  axis.style.setProperty("--dates", days.length);
  for (const [i, {date, value}] of days.entries()) {
    const tick = node("li");
    tick.title = date + " · " + value;
    tick.setAttribute("aria-label", date + "，" + value + " 筆");
    const dot = node("span", "chart-dot");
    dot.style.top = points[i][1] / 80 * 100 + "%";
    tick.append(dot, node("strong", "", String(value)), node("time", "", date.slice(5).replace("-", "/")));
    axis.append(tick);
  }
  plot.append(axis);
  root.classList.add("data-chart");
  root.replaceChildren(heading(label, days[0].date + " — " + days.at(-1).date + " · 香港"), plot);
}

export const renderConversationTrend = days => trend("conversationTrend", "新對話趨勢", days);
export const renderPatrolTrend = days => trend("patrolTrend", "私訊記錄趨勢", days);

export function renderProductDistribution(products) {
  const root = document.getElementById("productDistribution");
  if (!root) return;
  const statuses = ["在售", "預留", "已售", "待核實", "待整理"];
  const counts = new Map(statuses.map(s => [s,0]));
  for (const product of products) counts.set(product.status, (counts.get(product.status) || 0) + 1);
  const list = node("ul", "inventory-distribution");
  const max = Math.max(1, ...counts.values());
  for (const [status, count] of counts) {
    const item = node("li");
    const track = node("span", "stock-track");
    const bar = node("span");
    bar.style.width = (100 * count / max) + "%";
    track.append(bar);
    item.append(node("span", "", status), track, node("strong", "", String(count)));
    list.append(item);
  }
  root.classList.add("data-chart");
  root.replaceChildren(heading("庫存狀態", "共 " + products.length + " 件"), list);
}
