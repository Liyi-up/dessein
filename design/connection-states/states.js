"use strict";

const byId = id => document.getElementById(id);
const screen = byId("screen");
const shell = byId("window");
const names = { codex: "Codex", claude: "Claude Code", deepseek: "DeepSeek Harness", gemini: "Gemini", magpie: "Magpie" };
const localAvailability = { codex: true, claude: true, deepseek: false, gemini: false };
const scenes = { routes: ["routes", "claude"], pending: ["agents", "claude"], gateway: ["routes", "magpie"], blank: ["routes", null], issues: ["agents", null] };
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const linked = `<span class="live-badge" aria-hidden="true">${icon("link")}</span>`;
const back = '<button class="back" data-action="back" aria-label="返回">' + icon("back") + "</button>";
const brand = id => byId("brands").content.querySelector(`[data-id="${id}"]`).getAttribute("src");
let scene, page, active, picked, pendingScan, emptyGateway;

function available(id) {
  return id === "magpie" || (scene !== "issues" && localAvailability[id] === true);
}

function reset(id) {
  clearTimeout(pendingScan);
  pendingScan = null;
  scene = Object.hasOwn(scenes, id) ? id : "routes";
  [page, active] = scenes[scene];
  picked = scene === "pending" ? "codex" : active;
  emptyGateway = scene === "blank";
  shell.inert = false;
  byId("announce").textContent = "";
  render();
}

function route(target, label, glyph, status, current, activeBrand = null) {
  return `<button class="route" data-page="${target}"${current ? ' aria-current="true"' : ""} aria-label="${[label, status, current && "当前连接"].filter(Boolean).join("，")}">
    <span class="tile">${activeBrand ? `<img class="brand" src="${brand(activeBrand)}" alt="">` : icon(glyph)}</span><span class="copy"><b>${label}</b>${status ? `<small>${status}</small>` : ""}</span>
    ${current ? linked : ""}${icon("next")}</button>`;
}

function routes() {
  const local = active && active !== "magpie";
  return `<div class="pane"><div class="heading"><h1>连接方式</h1></div><div class="routes">
    ${route("agents", "本地 Agent", "terminal", local ? names[active] : "", local, local ? active : null)}
    ${route("api", "自定义 API 网关", "api", emptyGateway ? "未配置" : "Magpie", active === "magpie")}
    </div></div><footer>${back}</footer>`;
}

function card(id) {
  const enabled = available(id), current = active === id;
  const mark = !enabled ? "minus" : current ? "link" : "check";
  const hint = !enabled ? "不可用" : current ? "当前连接" : "";
  return `<label class="card" data-id="${id}"${hint ? ` title="${hint}"` : ""}>
    <input type="radio" name="candidate" value="${id}" ${enabled ? "" : "disabled"} ${enabled && picked === id ? "checked" : ""}
      ${current ? 'aria-current="true"' : ""} aria-label="${names[id]}，${enabled ? "可用" : "不可用"}">
    <span class="mark" aria-hidden="true">${icon(mark)}</span>
    <img class="logo" src="${brand(id)}" alt=""><b class="name">${names[id]}</b></label>`;
}

function canApply() {
  return picked !== active && available(picked);
}

function picker() {
  const gateway = page === "api";
  const title = gateway ? "自定义 API 网关" : "本地 Agent";
  return `<div class="pane"><div class="heading"><h1>${title}</h1>${gateway ? "" :
    `<button type="button" class="refresh" data-action="scan" aria-label="重新检测" title="重新检测"${pendingScan ? ' aria-disabled="true"' : ""}>${icon("refresh")}</button>`}</div>
    <fieldset class="cards"><legend class="sr">选择${title}</legend>${(gateway ? ["magpie"] : Object.keys(localAvailability)).map(card).join("")}</fieldset>
    </div><footer>${back}<button class="save" data-action="apply" ${canApply() ? "" : "disabled"}>应用</button></footer>`;
}

function render() {
  screen.innerHTML = page === "routes" ? routes() : picker();
  document.querySelectorAll(".scenes a").forEach(anchor => {
    if (anchor.hash === `#${scene}`) anchor.setAttribute("aria-current", "true");
    else anchor.removeAttribute("aria-current");
  });
}

function enter(target) {
  page = target;
  picked = page === "api" ? "magpie" : active !== "magpie" && available(active) ? active : null;
  render();
  const control = page === "routes" ? screen.querySelector(".route[aria-current]") || screen.querySelector(".route") :
    screen.querySelector("input:checked") || screen.querySelector("input:enabled") || screen.querySelector(".refresh");
  control?.focus({ preventScroll: true });
}

function goBack() {
  if (page === "routes") { shell.inert = true; byId("summon").focus({ preventScroll: true }); }
  else enter("routes");
}

screen.addEventListener("change", event => {
  if (event.target.matches("input[name=candidate]:enabled")) {
    picked = event.target.value;
    screen.querySelector(".save").disabled = !canApply();
  }
});
screen.addEventListener("click", event => {
  const button = event.target.closest("button:enabled");
  if (!button) return;
  if (button.dataset.page) { enter(button.dataset.page); return; }
  if (button.dataset.action === "back") { goBack(); return; }
  if (button.dataset.action === "apply" && canApply()) {
    active = picked; if (active === "magpie") emptyGateway = false;
    byId("announce").textContent = `已切换至 ${names[active]}`; enter("routes");
  }
  if (button.dataset.action === "scan" && !pendingScan) {
    button.setAttribute("aria-disabled", "true");
    byId("announce").textContent = "正在检测";
    pendingScan = setTimeout(() => {
      pendingScan = null;
      screen.querySelector(".refresh")?.removeAttribute("aria-disabled");
      byId("announce").textContent = "检测完成";
    }, 900);
  }
});
byId("esc").addEventListener("click", () => { shell.inert = true; byId("summon").focus(); });
byId("summon").addEventListener("click", () => { shell.inert = !shell.inert; if (!shell.inert) byId("esc").focus(); });
document.addEventListener("keydown", event => { if (event.key === "Escape" && !shell.inert) goBack(); });
document.querySelector(".scenes").addEventListener("click", event => {
  const anchor = event.target.closest("a");
  if (anchor?.hash === location.hash) reset(anchor.hash.slice(1));
});
window.addEventListener("hashchange", () => reset(location.hash.slice(1)));
reset(location.hash.slice(1));
new ResizeObserver(([entry]) => { shell.style.height = `${Math.ceil(entry.contentRect.height)}px`; }).observe(byId("content"));
