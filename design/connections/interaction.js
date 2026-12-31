"use strict";

const chapterFor = { start: "start", draft: "compose", agents: "connections", coexist: "connections", both: "connections", mixed: "connections", all: "connections", onlyClaude: "connections", onlyCodex: "connections", none: "connections",
  login: "connections", consent: "compose", waiting: "compose", sendError: "compose", uncited: "result", copyError: "result", evidence: "result", testError: "gateway" };
const branchScenes = new Set(["coexist", "both", "mixed", "all", "onlyClaude", "onlyCodex", "none", "login", "sendError", "uncited", "copyError", "testError"]);
const reviewGateway = { preset: "custom", name: "工作网关", protocol: "chat", endpoint: "https://gateway.invalid/v1/chat/completions", model: "review-model", hasSecret: false };
function markChapter(chapter) {
  document.querySelectorAll("#chapters button").forEach(button => {
    if (button.dataset.scene === chapter) button.setAttribute("aria-current", "step"); else button.removeAttribute("aria-current");
  });
}
function followView() {
  if (state.scene === "overview") return;
  const chapter = { draft: state.current || state.busy ? "compose" : "start", connections: "connections", agents: "connections", login: "connections",
    gateway: "gateway", api: "gateway", consent: "compose", shortcut: "shortcut", result: "result" }[state.view];
  markChapter(chapter);
}
function fixtureRoute() {
  if (!ready(state.current)) { state.catalog = "mixed"; state.current = "codex"; }
  if (state.current !== "api") state.lastAgent = state.current;
  if (!state.draft) state.draft = sampleDraft;
}
function go(scene, updateURL = true) {
  if (scene === "restart") scene = "start";
  if (!["overview", "start", "connections", "gateway", "compose", "result", "shortcut", ...Object.keys(chapterFor)].includes(scene)) scene = "overview";
  clearTimers();
  state.checking.clear();
  if (scene === "start" || branchScenes.has(scene)) state = initial();
  if (state.form) discardForm();
  Object.assign(state, { scene, open: true, menu: false, pendingSend: false, scanning: false, busy: false, recording: false,
    issue: "", testFails: false, sendFails: false, forceUncited: false, failCopy: false, expanded: false, restoring: "draft" });
  if (updateURL && location.hash.slice(1) !== scene) history.replaceState(null, "", `#${scene}`);
  byId("branch").value = branchScenes.has(scene) ? scene : "";
  byId("overview").hidden = scene !== "overview"; byId("desktop").hidden = scene === "overview";
  markChapter(chapterFor[scene] || scene);
  if (scene === "overview") return;
  if (scene === "start") { state.view = "draft"; showView("draft"); scan(); byId("draft").focus(); return; }
  if (["connections", "agents", "coexist"].includes(scene) || Object.hasOwn(catalogs, scene)) {
    if (Object.hasOwn(catalogs, scene)) state.catalog = scene;
    if (scene === "coexist") {
      state.gateway = { ...reviewGateway, revision: 1 }; state.current = state.lastAgent = "codex";
    }
    state.view = "draft"; openConnections();
    if (scene === "agents" || Object.hasOwn(catalogs, scene)) openAgents();
    return;
  }
  if (["gateway", "testError"].includes(scene)) {
    state.view = "draft"; openConnections(); openApi();
    if (scene === "testError") { Object.assign(state.form, reviewGateway); state.testFails = true; testGateway(); }
    return;
  }
  if (scene === "shortcut") {
    state.view = "draft"; state.open = false; state.menu = true; draw();
    byId("status-menu").querySelector('[data-action="shortcut"]').focus(); return;
  }
  fixtureRoute();
  if (scene === "compose") { showView("draft"); return; }
  if (scene === "consent") { state.allowed.delete(grantId()); requestRun(); return; }
  if (scene === "waiting") { startRun(); return; }
  if (scene === "sendError") { state.sendFails = true; state.allowed.add(grantId()); startRun(); return; }
  state.forceUncited = scene === "uncited"; state.failCopy = scene === "copyError";
  fillResult(); state.expanded = scene === "evidence";
  showView("result", "#paper");
}
function leaveList() {
  state.pendingSend = false; showView(state.restoring || "draft");
}
function escapeAction() {
  if (state.menu) { state.menu = false; syncMenu(); byId("status-item").focus(); return; }
  if (state.view === "shortcut") { closeShortcut(false); return; }
  if (state.view === "gateway") { leaveGateway(); return; }
  if (state.view === "login") { showView("agents", `[data-id="${state.loginTarget}"]`); return; }
  if (state.view === "agents" || state.view === "api") { showView("connections", `[data-action="${state.view}"]`); return; }
  if (state.view === "connections") { leaveList(); return; }
  if (state.view === "consent") { showView("draft"); return; }
  if (state.view === "result" && state.expanded) { state.expanded = false; draw('[data-action="evidence"]'); return; }
  closeWindow();
}
const actions = {
  menu() { state.menu = !state.menu; syncMenu(); if (state.menu) byId("status-menu").querySelector("button").focus(); },
  show() { state.menu = false; state.open = true; showView(state.view, state.view === "result" ? "#paper" : ""); },
  quit() { clearTimers(); const combo = state.combo; state = initial(); state.combo = combo; go("overview"); },
  escape: escapeAction, connections: () => openConnections(), agents: openAgents, api: openApi, scan,
  pick(button) {
    if (!ready(button.dataset.id)) return;
    state.selected = button.dataset.id; draw(`[data-id="${state.selected}"]`);
  },
  "use-agent": () => useRoute(state.selected), "use-api": () => useRoute("api"), "list-back": leaveList,
  "agents-back": escapeAction, "api-back": escapeAction, list: escapeAction,
  "login-help"(button) { state.loginTarget = button.dataset.id; showView("login"); },
  "login-rescan"() { state.detected[state.loginTarget] = "ready"; showView("agents"); scan(); },
  "retry-agent"(button) { retryAgent(button.dataset.id); },
  gateway: openGateway, "gateway-back": leaveGateway,
  test: testGateway, "save-gateway": saveGateway, "consent-back": () => showView("draft"),
  send() { if (state.remember) state.allowed.add(grantId()); startRun(); },
  run: requestRun, stop: stopRun, "back-draft"() { state.expanded = false; state.issue = ""; showView("draft"); },
  evidence() { state.expanded = !state.expanded; draw('[data-action="evidence"]'); },
  copy: copyAndReturn, shortcut: openShortcut, "cancel-shortcut": () => closeShortcut(false), "save-key": () => closeShortcut(true),
  record() { state.recording = !state.recording; state.keyError = ""; draw('[data-action="record"]'); },
  "default-key"() { state.keyDraft = defaultCombo; state.recording = false; state.keyError = ""; draw('[data-action="record"]'); }
};
document.querySelectorAll("[data-icon]").forEach(el => { el.outerHTML = icon(el.dataset.icon); });
document.addEventListener("click", event => {
  const target = event.target.closest("[data-scene], [data-action]");
  if (target?.dataset.scene) { go(target.dataset.scene); return; }
  if (target?.dataset.action && !target.disabled) { actions[target.dataset.action]?.(target); return; }
  if (state.menu && !event.target.closest("#status-menu")) { state.menu = false; syncMenu(); }
});
document.addEventListener("input", event => {
  const target = event.target;
  if (target.id === "draft") { state.draft = target.value; fitField(); syncDraftControls(); return; }
  if (target.dataset.field && target.tagName === "INPUT") updateGateway(target.dataset.field, target.value);
});
document.addEventListener("change", event => {
  const target = event.target;
  if (target.id === "branch" && target.value) go(target.value);
  else if (target.id === "remember") state.remember = target.checked;
  else if (target.dataset.field && target.tagName === "SELECT") updateGateway(target.dataset.field, target.value);
});
document.addEventListener("keydown", event => {
  if (event.isComposing || event.keyCode === 229 || event.repeat) return;
  const node = event.target.closest("#journey [data-scene]");
  if (node && ["Enter", " "].includes(event.key)) { event.preventDefault(); go(node.dataset.scene); return; }
  if (state.scene === "overview") return;
  if (state.recording) { recordKey(event); return; }
  if (comboOf(event) === state.combo) {
    event.preventDefault(); if (state.open) closeWindow(); else actions.show(); return;
  }
  if (event.key === "Escape" && (state.open || state.menu)) { event.preventDefault(); escapeAction(); return; }
  if (event.key === "Enter" && !event.shiftKey && !event.altKey && event.target.id === "draft") { event.preventDefault(); requestRun(); }
  if (state.menu && ["ArrowUp", "ArrowDown"].includes(event.key)) {
    event.preventDefault(); const items = [...byId("status-menu").querySelectorAll("button:not(:disabled)")];
    const index = items.indexOf(document.activeElement);
    items[(index + (event.key === "ArrowUp" ? items.length - 1 : 1)) % items.length].focus();
  }
});
window.addEventListener("resize", fitField);
window.addEventListener("hashchange", () => go(location.hash.slice(1) || "overview", false));
go(location.hash.slice(1) || "connections", false);
