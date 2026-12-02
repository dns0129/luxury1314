const panel = document.querySelector("#teamPanel");
const options = document.createElement("datalist");
options.id = "teamNames";
document.body.append(options);

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function api(route, method, body) {
  const res = await fetch("/api/admin/" + route, {
    method, headers: body ? {"Content-Type":"application/json"} : {}, body: body && JSON.stringify(body),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "未能讀取店員名單");
  return result;
}

async function init() {
  const session = await api("session", "GET");
  let list;
  const notice = el("p", "", "muted");
  notice.setAttribute("role", "status");
  async function refresh() {
    const {items} = await api("team", "GET");
    options.replaceChildren(...items.filter(row => row.enabled).map(row => {
      const option = document.createElement("option"); option.value = row.username; return option;
    }));
    if (!list) return;
    list.replaceChildren();
    for (const row of items.filter(row => row.username !== session.username)) {
      const line = el("div", "", "team-member");
      const name = el("span", row.username + (row.enabled ? "" : "（已停用）"));
      const toggle = el("button", row.enabled ? "停用" : "啟用", "button secondary");
      toggle.type = "button";
      toggle.setAttribute("aria-label", toggle.textContent + " " + row.username);
      toggle.onclick = async () => {
        toggle.disabled = true;
        try {
          await api("team/" + encodeURIComponent(row.username), "PATCH", { enabled:!row.enabled });
          await refresh();
          notice.textContent = row.username + (row.enabled ? " 已停用，未完成工作仍可由店主轉派。" : " 已啟用。");
        } catch (err) { notice.textContent = err.message; } finally { toggle.disabled = false; }
      };
      line.append(name, toggle); list.append(line);
    }
  }

  if (session.role === "owner") {
    const group = el("details", "", "team-management");
    const form = el("form", "", "team-form");
    const account = el("input"); account.required = true; account.autocomplete = "off";
    account.pattern = "[a-z][a-z0-9_\\-]{1,31}"; account.placeholder = "例如 sales01";
    account.title = "2–32 位，以小寫英文字母開首，可用數字、底線及連字號";
    const password = el("input"); password.type = "password"; password.autocomplete = "new-password";
    password.required = true; password.minLength = 12; password.maxLength = 128; password.placeholder = "最少 12 字元";
    const accountLabel = el("label", "店員帳號"); accountLabel.append(account);
    const passwordLabel = el("label", "登入密碼"); passwordLabel.append(password);
    const save = el("button", "新增店員", "button primary"); save.type = "submit";
    form.append(accountLabel, passwordLabel, save);
    list = el("div", "", "team-list");
    group.append(el("summary", "管理交班店員"), list, form, notice);
    panel.append(group);
    form.onsubmit = async e => {
      e.preventDefault(); save.disabled = true;
      try {
        await api("team", "POST", {username:account.value.trim(),password:password.value});
        form.reset(); await refresh(); notice.textContent = "店員已可登入及接班。";
      } catch (err) { notice.textContent = err.message; } finally { save.disabled = false; }
    };
  }
  await refresh();
}
if (!document.documentElement.hasAttribute("data-pages-preview")) {
  init().catch(err => { panel.textContent = err.message; });
}
