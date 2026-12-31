"use strict";

const byId = id => document.getElementById(id);
const safe = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const shapes = {
  route: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="17.5" r="2.5"/><path d="M6 8.5v3a4 4 0 0 0 4 4h2.5a3 3 0 0 1 3 2"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>', back: '<path d="m14.5 5-7 7 7 7"/>',
  down: '<path d="m7 10 5 5 5-5"/>', next: '<path d="m10 6 6 6-6 6"/>',
  refresh: '<path d="M19 10a7.1 7.1 0 1 0 .1 4.5M19 4v6h-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12 4.5 4.5L19 7"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9.5h.2m3.6 0h.2m3.6 0h.2m3.6 0h.2M6 14h1m3 0h7"/>',
  wifi: '<path d="M2 8a16 16 0 0 1 20 0M5.5 12a11 11 0 0 1 13 0m-9.2 3.7a5 5 0 0 1 5.4 0"/><circle cx="12" cy="19" r=".8" fill="currentColor"/>',
  battery: '<rect x="1" y="7" width="20" height="10" rx="2.3"/><path d="M23 10v4M4 10h13v4H4z" fill="currentColor" stroke-width="1"/>',
  apple: '<path fill="currentColor" stroke="none" d="M16.4 5.7c.8-1 1.3-2.4 1.2-3.7-1.2.1-2.6.8-3.5 1.8-.7.8-1.4 2.2-1.2 3.4 1.3.1 2.6-.6 3.5-1.5ZM20 17.2c-.5 1.3-.8 1.8-1.5 2.9-1 1.5-2.3 3.2-3.9 2.6-1.7-.7-2.4-.7-4.1 0-1.5.6-2.7-.8-3.7-2.3C4.2 16.5 3.9 11.6 5.5 9c1.2-1.9 3.2-3 5.2-2.6 1 .2 1.9.9 2.7.9.7 0 2-.9 3.3-1 1.5-.1 3 .5 4.1 1.8-3.5 2.1-3.1 7 .1 8.4z"/>',
  api: '<path d="M9 4v4m6-4v4M6 8h12v2.5a6 6 0 0 1-12 0Zm6 8v4h4"/>',
  terminal: '<rect x="2.5" y="4" width="19" height="16" rx="3"/><path d="m6.5 9 3 3-3 3m6.5 0h4"/>',
  scan: '<path d="M4 9V5a1 1 0 0 1 1-1h4m6 0h4a1 1 0 0 1 1 1v4M4 15v4a1 1 0 0 0 1 1h4m6 0h4a1 1 0 0 0 1-1v-4M7 12h10"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  book: '<path d="M3 5c3.5-.8 6-.3 9 1.7 3-2 5.5-2.5 9-1.7v14c-3.7-.8-6-.2-9 1.7-3-1.9-5.3-2.5-9-1.7ZM12 6.7v14"/>',
  copy: '<rect x="8" y="7" width="12" height="15" rx="2"/><path d="M15 4.5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.6" fill="currentColor" stroke="none"/>',
  alert: '<path d="m10.4 4-8 14a1.7 1.7 0 0 0 1.5 2.5H20a1.7 1.7 0 0 0 1.5-2.5l-8-14a1.8 1.8 0 0 0-3.1 0Z"/><path d="M12 9v4m0 3v.3"/>'
};
const icon = name => Object.hasOwn(names, name) ? `<span class="agent-mark brand-${name}" aria-hidden="true"></span>` :
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[name] || ""}</svg>`;
const btn = (action, label, css = "soft", symbol = "", extra = "") =>
  `<button type="button" data-action="${action}" class="${css}" ${extra}>${symbol ? icon(symbol) : ""}${safe(label)}</button>`;
const glyph = (action, label, symbol, css = "iconbutton back") =>
  `<button type="button" data-action="${action}" class="${css}" title="${safe(label)}" aria-label="${safe(label)}">${icon(symbol)}</button>`;
const bar = (content, cls = "") => `<div class="actionstrip ${cls}">${content}</div>`;
const pane = (title, body, lead = "") => `<section class="screen-reader"><h2 tabindex="-1">${safe(title)}</h2>${lead ? `<p class="lead">${safe(lead)}</p>` : ""}${body}</section>`;
const announce = text => { byId("announcement").textContent = text; };
const names = { codex: "Codex", claude: "Claude Code", deepseek: "DeepSeek Harness", gemini: "Gemini CLI" };
const displayName = key => key === "gemini" ? "Gemini" : names[key];
const catalogs = {
  mixed: { codex: "ready", claude: "ready", deepseek: "failed", gemini: "ready" },
  all: Object.fromEntries(Object.keys(names).map(key => [key, "ready"])),
  both: { codex: "ready", claude: "ready" }, onlyClaude: { claude: "ready" }, onlyCodex: { codex: "ready" },
  none: {}, login: { claude: "login" }
};
const sampleDraft = "把这周的访谈整理成给产品组的一页周报，重点写用户卡在哪；没证据别下结论。";
const sourceBase = "https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/sharpen/SKILL.md#L";
const evidence = [
  { span: "从本周的访谈逐字稿或原始记录出发", title: "从一手材料出发", quote: "Name the rawest material they would start from instead of what has already been digested for me.", link: sourceBase + "10", line: 10, use: "把周报的起点从二手摘要换成访谈记录。" },
  { span: "附一句受访者原话或记录位置", title: "让结论可以核对", quote: "Say what, other than you or me, would show the result is right.", link: sourceBase + "12", line: 12, use: "让产品组能回到材料，核对每个卡点。" }
];
const sampleResult = "从本周的访谈逐字稿或原始记录出发，给产品组写一页周报，只回答：用户在哪一步卡住了？\n\n按卡点归类，每个卡点附一句受访者原话或记录位置。把观察和推断分开；材料不足的地方标成待核实，不补写结论。";
const defaultCombo = "⌃⌘P";
const initial = () => ({
  scene: "overview", view: "draft", open: true, menu: false, catalog: "mixed", scanning: false,
  scanned: false, detected: {}, checking: new Set(), loginTarget: "", lastAgent: "",
  current: "", selected: "", allowed: new Set(), remember: true, pendingSend: false,
  draft: "", busy: false, issue: "", output: "", citations: [], expanded: false, restoring: "",
  gateway: null, activeGateway: null, form: null, test: "idle", testMessage: "", testFails: false,
  forceUncited: false, failCopy: false, combo: defaultCombo, keyDraft: defaultCombo, recording: false, keyError: "",
  prefReturn: "draft", sendFails: false, copying: false
});
let state = initial();
const timers = {};
function clearTimer(name) { clearTimeout(timers[name]); delete timers[name]; }
function later(name, ms, callback) { clearTimer(name); timers[name] = setTimeout(callback, ms); }
function clearTimers() { Object.keys(timers).forEach(clearTimer); }
const agentStatus = key => state.detected[key] || catalogs[state.catalog]?.[key] || "missing";
const routeName = key => key === "api" ? state.activeGateway?.name || "API 网关" : names[key] || "选择连接";
const ready = key => key === "api" ? Boolean(state.gateway) : Boolean(names[key]) && !state.scanning && agentStatus(key) === "ready";
const grantId = () => state.current === "api" ? `api:${state.activeGateway.revision}` : state.current;
const routeText = (key, gateway = state.activeGateway) => key === "api" ? `${gateway.endpoint} · ${gateway.model}` : "使用 Agent 当前的账号、模型与推理设置";
const tile = key => `<span class="icon-tile" data-tone="${key}">${icon(key)}</span>`;
const views = {};

function fitField() {
  const field = byId("draft"), measure = byId("measure");
  if (!field || !field.clientWidth) return;
  measure.value = field.value;
  const height = Math.min(150, Math.max(25, measure.scrollHeight));
  field.style.height = `${height}px`;
  field.parentElement.style.setProperty("--field-target", `${height}px`);
}
function draw(focus = "") {
  const surface = byId("surface"), screen = byId("screen");
  const oldHeight = surface.getBoundingClientRect().height;
  screen.innerHTML = views[state.view]();
  byId("desktop").dataset.large = !["draft", "result"].includes(state.view) || state.expanded ? "true" : "false";
  byId("combo").textContent = byId("menu-combo").textContent = state.combo;
  byId("return-hint").querySelector("kbd").textContent = state.combo;
  const floater = surface.closest(".floater");
  floater.inert = !state.open; floater.dataset.open = String(state.open);
  byId("return-hint").hidden = state.open;
  byId("return-hint").querySelector("button").setAttribute("aria-label", `唤出 Dessein ${state.combo}`);
  document.querySelectorAll('.shortlink, #status-menu [data-action="connections"], #status-menu [data-action="shortcut"]').forEach(el => { el.disabled = state.busy; });
  fitField(); syncMenu();
  followView();
  surface.getAnimations().forEach(animation => animation.cancel());
  const newHeight = screen.offsetHeight;
  if (oldHeight && newHeight && state.open && Math.abs(oldHeight - newHeight) > 2 && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    surface.animate([{ height: `${oldHeight}px` }, { height: `${newHeight}px` }], { duration: 210, easing: "cubic-bezier(.22,.78,.22,1)" });
  }
  if (focus && state.open) {
    const target = screen.querySelector(focus);
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }
}
function showView(view, focus = "") {
  state.view = view; state.open = true; state.menu = false;
  draw(focus || (view === "draft" ? "#draft" : "h2"));
}
function syncMenu() {
  byId("status-item").setAttribute("aria-expanded", String(state.menu));
  byId("status-menu").dataset.open = String(state.menu);
  byId("status-menu").inert = !state.menu;
}
function closeWindow() {
  state.menu = false; state.open = false; state.recording = false;
  draw(); byId("status-item").focus({ preventScroll: true });
}
function specialNote(text, good = false) {
  return text ? `<div class="ribbon ${good ? "" : "bad"}" role="status">${icon(good ? "check" : "alert")}${safe(text)}</div>` : "";
}
