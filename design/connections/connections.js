"use strict";

const presets = { custom: "自定义", magpie: "Magpie" };
const protocols = { responses: "OpenAI Responses", messages: "Anthropic Messages", chat: "OpenAI Chat Completions" };
const optionTag = (value, text, current) => `<option value="${value}" ${current === value ? "selected" : ""}>${safe(text)}</option>`;
const availableAgents = () => Object.keys(names).filter(ready);
function localSummary() {
  if (state.scanning) return "探测中…";
  if (state.lastAgent) {
    const status = !ready(state.lastAgent) ? "暂不可用" : state.current === state.lastAgent ? "使用中" : "可用";
    return `${displayName(state.lastAgent)} · ${status}`;
  }
  const count = availableAgents().length;
  return count ? `${count} 个可用` : "未发现可用 Agent";
}
function refreshScanView() {
  if (state.view === "connections") byId("agents-status").textContent = localSummary();
  if (state.view === "agents") draw();
}
function suggestAgent() {
  const available = availableAgents();
  return ready(state.lastAgent) ? state.lastAgent : available.length === 1 ? available[0] : "";
}
function scan() {
  state.scanning = true;
  state.checking.forEach(key => clearTimer(`probe-${key}`)); state.checking.clear();
  refreshScanView();
  later("scan", 1000, () => {
    state.scanning = false; state.scanned = true;
    const available = availableAgents();
    if (state.view === "agents" && !ready(state.selected)) state.selected = suggestAgent();
    refreshScanView();
    announce(available.length ? `发现 ${available.length} 个本机 Agent` : "没有可直接使用的本机 Agent");
  });
}
function openConnections(pending = false) {
  if (state.busy) return;
  if (state.form) discardForm();
  if (state.view === "result" || state.view === "draft") state.restoring = state.view;
  state.pendingSend = pending;
  if (!pending) state.issue = "";
  showView("connections");
  if (!state.scanned && !state.scanning) scan();
}
function methodEntry(action, symbol, label, status) {
  return `<button type="button" class="method-entry" data-action="${action}" aria-labelledby="${action}-name" aria-describedby="${action}-status">
    <span class="method-symbol">${icon(symbol)}</span><span class="method-copy"><b id="${action}-name">${label}</b>
    <small id="${action}-status">${safe(status)}</small></span>${icon("next")}</button>`;
}
views.connections = () => {
  const apiStatus = state.current === "api" ? `${routeName("api")} · 使用中` : state.gateway ? `${state.gateway.name} · 已保存` : "未配置";
  return pane("连接方式", `<div class="method-list" role="group" aria-label="选择连接方式">
    ${methodEntry("agents", "terminal", "本地 Agent", localSummary())}${methodEntry("api", "api", "自定义 API 网关", apiStatus)}</div>`) +
    bar(glyph("list-back", state.restoring === "result" ? "返回结果" : "返回原稿", "back") + '<span class="method-note">可同时配置，每次使用一种。</span>');
};
function openAgents() {
  state.selected = suggestAgent(); showView("agents");
  if (!state.scanned && !state.scanning) scan();
}
function agentOption(key) {
  const status = state.scanning || state.checking.has(key) ? "checking" : agentStatus(key);
  const selected = status === "ready" && state.selected === key;
  const action = { ready: "pick", failed: "retry-agent", login: "login-help" }[status];
  const label = { ready: "可用", missing: "未找到", login: "待登录", failed: "探测失败", checking: "探测中…" }[status];
  const hint = status === "failed" ? "，点击重试" : status === "login" ? "，查看登录步骤" : "";
  const marker = { ready: selected ? icon("check") : '<span class="ready-dot"></span>', failed: icon("refresh"), login: icon("lock"), missing: "−", checking: "…" }[status];
  return `<button class="agent-option" data-state="${status}" data-id="${key}" ${action ? `data-action="${action}"` : "disabled"}
    ${status === "ready" ? `aria-pressed="${selected}"` : ""} aria-label="${names[key]} ${label}${hint}" title="${names[key]} · ${label}${hint}">
    ${icon(key)}<span class="agent-name">${displayName(key)}</span><span class="agent-indicator" aria-hidden="true">${marker}</span></button>`;
}
function retryAgent(key) {
  if (state.scanning || state.checking.has(key) || agentStatus(key) !== "failed") return;
  state.checking.add(key); draw();
  later(`probe-${key}`, 850, () => {
    state.checking.delete(key); state.detected[key] = "ready";
    if (state.view === "agents") draw(`[data-id="${key}"]`);
    if (state.view === "connections") refreshScanView();
    announce(`${names[key]} 重新探测成功`);
  });
}
views.agents = () => {
  const hasLogin = Object.keys(names).some(key => agentStatus(key) === "login");
  const hint = !state.scanning && !availableAgents().length ? (hasLogin ? "请先在 Agent 中登录，再重新探测。" : "未找到可用的本地 Agent，安装后可重新探测。") : "";
  const list = `<div class="agent-strip" role="group" aria-label="本地 Agent">${Object.keys(names).map(agentOption).join("")}</div>${hint ? `<p class="ribbon">${safe(hint)}</p>` : ""}`;
  return `<section class="screen-reader picker"><div class="lineup"><h2 tabindex="-1">本地 Agent</h2>${btn("scan", state.scanning ? "探测中…" : "重新探测", "link-btn", "refresh", state.scanning ? "disabled" : "")}</div>${list}</section>` +
    bar(glyph("agents-back", "返回连接方式", "back") + btn("use-agent", "使用此连接", "act", "", ready(state.selected) ? "" : "disabled"));
};
function useRoute(key) {
  if (!ready(key)) return;
  const send = state.pendingSend;
  if (key === "api") state.activeGateway = state.gateway;
  else state.lastAgent = key;
  state.current = key; state.pendingSend = false; state.issue = "";
  if (send && state.draft.trim()) requestRun(); else showView(state.restoring || "draft");
}
views.login = () => pane(`登录 ${names[state.loginTarget]}`, `<div class="route-type">${tile(state.loginTarget)}<div><b>打开 ${names[state.loginTarget]}</b><div class="route-desc">完成它自己的登录流程，再回到这里重新探测。</div></div></div>`)
  + bar(glyph("list", "返回本地 Agent", "back") + btn("login-rescan", "已登录，重新探测", "act", "refresh"));

function newForm(preset = "custom") {
  return { preset, name: preset === "custom" ? "" : presets[preset], protocol: "", endpoint: "", model: "", secret: "", hasSecret: false };
}
function openApi() {
  if (state.gateway) showView("api"); else openGateway();
}
views.api = () => pane("自定义 API 网关", `<div class="route-type">${tile("api")}<div class="method-copy"><b>${safe(state.gateway.name)}</b>
  <div class="route-desc">${safe(routeText("api", state.gateway))}</div></div></div>
  ${state.current === "api" && state.gateway.revision !== state.activeGateway.revision ? '<p class="ribbon">更改已保存，尚未启用。</p>' : ""}`) +
  bar(glyph("api-back", "返回连接方式", "back") + `<div class="btns">${btn("gateway", "编辑", "soft")}${btn("use-api", "使用此连接", "act")}</div>`);
function openGateway() {
  state.form = state.gateway ? { ...state.gateway, secret: "" } : newForm();
  state.test = "idle"; state.testMessage = ""; showView("gateway");
}
function discardForm() {
  clearTimer("test"); state.form = null; state.test = "idle"; state.testMessage = "";
}
function leaveGateway() {
  discardForm();
  if (state.gateway) showView("api", '[data-action="gateway"]'); else showView("connections", '[data-action="api"]');
}
function gatewayMessage() {
  if (state.testMessage) return specialNote(state.testMessage, state.test === "ok");
  return `<div class="ribbon">${icon("lock")}测试只发固定消息，不含草稿。${state.form.secret || state.form.hasSecret ? "密钥存入系统钥匙串。" : ""}</div>`;
}
views.gateway = () => {
  const form = state.form;
  const fields = `<div class="gw-form" role="group" aria-label="网关配置">
    <label>网关预设<select id="gw-preset" data-field="preset">${Object.entries(presets).map(([key, label]) => optionTag(key, label, form.preset)).join("")}</select></label>
    <label>连接名称（可选）<input id="gw-name" data-field="name" placeholder="我的网关" value="${safe(form.name)}"></label>
    <label class="wide">完整端点<input id="gw-endpoint" data-field="endpoint" class="codefont" type="url" spellcheck="false" placeholder="粘贴网关提供的完整请求地址" value="${safe(form.endpoint)}"></label>
    <label>接口协议<select id="gw-protocol" data-field="protocol">${optionTag("", "选择协议…", form.protocol)}${Object.entries(protocols).map(([key, label]) => optionTag(key, label, form.protocol)).join("")}</select></label>
    <label>模型 ID<input id="gw-model" data-field="model" spellcheck="false" placeholder="网关中的模型名或别名" value="${safe(form.model)}"></label>
    <label class="wide">API 密钥（可选）<input id="gw-key" data-field="secret" type="password" autocomplete="off" spellcheck="false" placeholder="${form.hasSecret ? "已设置，留空沿用" : "无需鉴权可留空"}" value="${safe(form.secret)}"></label>
    </div><div id="gw-note" class="gw-state" aria-live="polite">${gatewayMessage()}</div>`;
  return pane("配置 API 网关", fields) + bar(glyph("gateway-back", state.gateway ? "返回网关" : "返回连接方式", "back") +
    btn("test", state.test === "busy" ? "测试中…" : "测试连接", "soft", "", state.test === "busy" ? "disabled" : "") +
    btn("save-gateway", "保存", "act", "", state.test === "ok" ? "" : "disabled"), "gateway-foot");
};
function updateGateway(field, value) {
  const form = state.form; if (!form) return;
  const before = form[field];
  if (before === value) return;
  clearTimer("test"); state.test = "idle"; state.testMessage = "";
  if (field === "preset") { state.form = newForm(value); draw("#gw-preset"); return; }
  form[field] = value;
  byId("gw-note").innerHTML = gatewayMessage();
  byId("screen").querySelector('[data-action="save-gateway"]').disabled = true;
  const test = byId("screen").querySelector('[data-action="test"]');
  test.disabled = false; test.textContent = "测试连接";
}
function validateForm(form) {
  if (!form.protocol) return ["#gw-protocol", "选择与网关一致的接口协议。"];
  let url; try { url = new URL(form.endpoint.trim()); } catch { return ["#gw-endpoint", "填写完整端点，包括 http 或 https 和接口路径。"]; }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return ["#gw-endpoint", "远程地址需要 HTTPS；本机回环地址可用 HTTP。"];
  if (url.username || url.password || url.search || url.hash || url.pathname === "/") return ["#gw-endpoint", "填写带接口路径的地址，不要在地址中包含凭据、参数或片段。"];
  if (!form.model.trim()) return ["#gw-model", "填写网关识别的模型 ID。"];
  return null;
}
function testGateway() {
  if (state.test === "busy") return;
  const invalid = validateForm(state.form);
  if (invalid) { state.test = "error"; state.testMessage = invalid[1]; draw(invalid[0]); return; }
  state.test = "busy"; state.testMessage = ""; draw();
  later("test", 850, () => {
    state.test = state.testFails ? "error" : "ok";
    state.testMessage = state.testFails ? "网关无响应。检查地址和服务状态，再测试。" : "协议、模型和鉴权已通过。";
    state.testFails = false; draw(state.test === "ok" ? '[data-action="save-gateway"]' : "#gw-endpoint");
  });
}
function saveGateway() {
  if (state.test !== "ok" || !state.form) return;
  const form = state.form;
  state.gateway = { name: form.name.trim() || "自定义网关", preset: form.preset, protocol: form.protocol, endpoint: form.endpoint.trim(), model: form.model.trim(),
    hasSecret: Boolean(form.secret || form.hasSecret), revision: (state.gateway?.revision || 0) + 1 };
  discardForm(); showView("api", '[data-action="use-api"]'); announce("网关已保存");
}
views.consent = () => pane("发送给这个连接？", `<div class="route-type">${tile(state.current)}<div><b>${safe(routeName(state.current))}</b><div class="route-desc">${safe(routeText(state.current))}</div></div></div>
    <p class="permission">只发送这段原稿和本次用到的方法。连接可能转发至上游并产生费用。</p>
    <label class="ribbon"><input id="remember" type="checkbox" ${state.remember ? "checked" : ""}>在这台 Mac 上记住此选择</label>`) +
  bar(btn("consent-back", "返回原稿", "link-btn", "back") + btn("send", "允许并发送", "act", "arrow"));
