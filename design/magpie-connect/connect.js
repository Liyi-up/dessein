"use strict";
const find = selector => document.querySelector(selector);
const scenario = find("#scenario"), clip = find("#clip"), view = find("#view"), shell = find("#window");
const form = find("#manual-form"), keyField = find("#gateway-key"), primary = find("#primary"), secondary = find("#secondary");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const examples = [
  { id: "default-route", label: "日常路由", group: "路由组" },
  { id: "anthropic/claude-sonnet-4-5", label: "Claude Sonnet 4.5", group: "Anthropic" },
  { id: "openai/gpt-5", label: "GPT-5", group: "OpenAI" },
];
const statusText = {
  scanning: "", auth: "网关要求验证身份。", verifying: "网关要求验证身份。",
  missing: "未找到本机 Magpie。安装并打开后重新检测。", stopped: "Magpie 尚未运行。请打开后重新检测。",
  empty: "没有可用的对话模型。请在 Magpie 中启用一个模型。", forbidden: "当前连接没有读取目录的权限，请检查 Magpie 的访问设置。",
  timeout: "网关未及时返回模型目录，请检查服务后重试。", invalid: "该服务未通过 Magpie 身份验证，请检查本机网关。",
  malformed: "Magpie 返回的模型目录格式无效，请检查版本后重试。",
};
let page = "providers", phase = "scanning", opened = true, catalog = [], picked = "", excluded = "";
let active = { kind: "agent", label: "Codex" }, lastAgent = "Codex", savedModel = null, savedManual = null;
let manualState = "idle", unauthorized = false, keyError = false, timer, heightMotion, measured = 0;
const currentAgent = () => find('input[name="agent"]:checked').value;
const selected = () => catalog.find(model => model.id === picked);
const readManual = () => Object.fromEntries(["endpoint", "model", "protocol", "name"].map(field => [field, form.elements[field].value.trim()]));
const isActive = (kind, id) => active.kind === kind && active.id === id;

function resize() {
  const target = view.offsetHeight;
  if (target === measured) return;
  const start = measured ? clip.getBoundingClientRect().height : target;
  measured = target;
  heightMotion?.cancel();
  clip.style.height = `${target}px`;
  if (opened && !motion.matches && Math.abs(target - start) > 1) {
    heightMotion = clip.animate([{ height: `${start}px` }, { height: `${target}px` }], { duration: 245, easing: "cubic-bezier(.22,.78,.22,1)" });
  }
}
function action(button, command = "", label = "", disabled = false, busy = false) {
  button.hidden = !command; button.dataset.go = command; button.textContent = label; button.disabled = disabled;
  button.setAttribute("aria-busy", String(busy));
}
function footer() {
  action(primary); action(secondary);
  find("#back-button").hidden = page === "routes";
  find("#current").textContent = `当前：${active.kind === "magpie" ? "Magpie · " : ""}${active.label}`;
  if (page === "agents") {
    const same = active.kind === "agent" && active.label === currentAgent();
    action(primary, "use-agent", same ? "使用中" : "使用此连接", same);
  }
  if (page === "manual") {
    if (manualState === "testing") action(primary, "test", "测试中", true, true);
    else if (manualState === "tested") { action(secondary, "save-manual", "仅保存"); action(primary, "use-manual", "使用此连接"); }
    else if (manualState === "saved") {
      const same = isActive("manual", savedManual.id);
      action(primary, "use-manual", same ? "使用中" : "使用此连接", same);
    } else action(primary, "test", "测试连接");
  }
  if (page !== "magpie") return;
  if (phase === "scanning" || phase === "verifying") {
    action(primary, "wait", phase === "scanning" ? "检测中" : "验证中", true, true);
  } else if (phase === "ready") {
    if (picked && savedModel?.id !== picked) action(secondary, "save-model", "仅保存");
    const same = isActive("magpie", picked);
    action(primary, "use-model", same ? "使用中" : "使用此连接", !selected() || same);
  } else if (phase === "auth") {
    action(secondary, "manual", "手动配置");
    action(primary, "verify", "验证密钥", !keyField.value.trim());
  } else {
    action(secondary, "manual", "手动配置"); action(primary, "discover", "重新检测");
  }
}
function providerSummary(kind, record, fallback, summary, mark) {
  find(summary).textContent = record?.label || fallback;
  find(mark).hidden = !record;
  find(mark).textContent = record && isActive(kind, record.id) ? "使用中" : "已保存";
}
function draw(focus = false) {
  for (const pane of document.querySelectorAll(".pane")) pane.hidden = pane.dataset.page !== page;
  find("#agent-summary").textContent = `上次使用：${lastAgent}`;
  find("#gateway-summary").textContent = "本机 Magpie 或手动配置";
  providerSummary("magpie", savedModel, "自动发现服务和模型", "#quick-summary", "#quick-mark");
  providerSummary("manual", savedManual, "使用其他 API 网关", "#manual-summary", "#manual-mark");
  scenario.querySelector('[value="removed"]').disabled = !savedModel;
  find("#sample-key").hidden = !opened || page !== "magpie" || phase !== "auth";
  if (page === "magpie") {
    find("#magpie-status").textContent = phase === "ready" ? `已发现本机网关 · ${catalog.length} 个可用模型` : statusText[phase];
    find("#catalog").hidden = phase !== "ready";
    find("#auth").hidden = phase !== "auth" && phase !== "verifying";
    keyField.disabled = phase === "verifying"; find("#key-error").hidden = !keyError;
    if (phase === "ready") {
      const priorGone = savedModel && !catalog.some(model => model.id === savedModel.id);
      find("#model-warning").hidden = !priorGone;
      find("#models").replaceChildren(...catalog.map(model => {
        const row = find("#model-row").content.cloneNode(true);
        row.querySelector("strong").textContent = model.label; row.querySelector("small").textContent = model.group;
        const radio = row.querySelector("input"); radio.value = model.id; radio.checked = picked === model.id;
        return row;
      }));
    }
  }
  find("#manual-note").textContent = {
    idle: "测试只发固定消息，不含草稿。", testing: "测试只发固定消息，不含草稿。", tested: "连接测试通过。", saved: "配置已保存。",
  }[manualState];
  footer(); resize();
  if (opened && focus) find(".pane:not([hidden]) h1").focus({ preventScroll: true });
}
function navigate(next) {
  clearTimeout(timer);
  if (page === "manual" && manualState === "testing") manualState = "idle";
  if (page === "magpie" && next !== "magpie") { keyField.value = ""; keyError = false; }
  page = next; draw(true);
}
function showDiscovery() {
  const kind = scenario.value;
  if (["normal", "single", "removed"].includes(kind) || (kind === "auth" && !unauthorized)) {
    catalog = kind === "single" ? examples.slice(0, 1) : kind === "removed" ? examples.filter(model => model.id !== excluded) : examples;
    picked = savedModel ? (catalog.some(model => model.id === savedModel.id) ? savedModel.id : "") : catalog.length === 1 ? catalog[0].id : "";
    phase = "ready";
  } else phase = kind;
  draw();
}
function discover() {
  clearTimeout(timer); page = "magpie"; phase = "scanning"; keyError = false; keyField.value = "";
  picked = ""; catalog = []; draw(true);
  timer = setTimeout(showDiscovery, motion.matches ? 80 : 540);
}
function verifyKey() {
  if (phase !== "auth" || !keyField.value.trim()) return;
  const accepted = keyField.value === "dessein-preview";
  phase = "verifying"; keyError = false; draw();
  timer = setTimeout(() => {
    keyField.value = "";
    if (accepted) { unauthorized = false; showDiscovery(); if (opened) (find("#models input:checked") || find("#models input")).focus(); }
    else { keyError = true; phase = "auth"; draw(); if (opened) keyField.focus(); }
  }, 350);
}
function testManual() {
  if (!form.reportValidity()) return;
  const { endpoint, model } = readManual();
  const url = new URL(endpoint);
  const valid = url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  if (!valid || !url.hostname || url.pathname === "/" || url.username || url.password || url.search || url.hash || !model) {
    find("#manual-note").textContent = "请填写带接口路径的 HTTPS 地址和模型 ID；本机回环也支持 HTTP。"; return;
  }
  manualState = "testing"; draw();
  timer = setTimeout(() => { manualState = "tested"; draw(); }, 480);
}
function toggle(open) {
  opened = open; shell.dataset.open = String(open); shell.inert = !open;
  find("#tray").setAttribute("aria-expanded", String(open)); find("#summon").hidden = open;
  if (!open) {
    keyField.value = ""; keyError = false;
    if (phase === "verifying" && page === "magpie") { clearTimeout(timer); phase = "auth"; }
    find("#summon").focus({ preventScroll: true });
  }
  draw(open);
}
function dispatch(command) {
  switch (command) {
    case "toggle": return toggle(!opened);
    case "close": return toggle(false);
    case "back": return navigate(["magpie", "manual"].includes(page) ? "providers" : "routes");
    case "agents":
      find(`input[name="agent"][value="${lastAgent}"]`).checked = true; return navigate("agents");
    case "providers": case "manual": return navigate(command);
    case "discover": return discover();
    case "verify": return verifyKey();
    case "save-model": case "use-model":
      if (page !== "magpie" || phase !== "ready" || !selected()) return;
      savedModel = selected();
      if (command === "use-model") active = { ...savedModel, kind: "magpie" };
      return navigate("providers");
    case "use-agent":
      lastAgent = currentAgent(); active = { kind: "agent", label: lastAgent }; return navigate("routes");
    case "test": return testManual();
    case "use-manual": case "save-manual":
      if (!["tested", "saved"].includes(manualState)) return;
      if (manualState !== "saved") {
        const config = readManual();
        savedManual = { id: Symbol(), label: config.name || config.model };
      }
      form.elements.key.value = ""; manualState = "saved";
      if (command === "use-manual") active = { ...savedManual, kind: "manual" };
      return navigate("providers");
  }
}
document.addEventListener("click", event => {
  const button = event.target.closest("button[data-go]");
  if (button && !button.disabled) dispatch(button.dataset.go);
});
find(".studio").addEventListener("click", event => {
  if (opened && !event.target.closest("#window, .environment, #tray, #summon")) toggle(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && opened) { event.preventDefault(); toggle(false); }
  if (event.key === "Enter" && event.target === keyField && !event.isComposing) { event.preventDefault(); verifyKey(); }
});
find("#models").addEventListener("change", event => { picked = event.target.value; footer(); });
find(".agents").addEventListener("change", () => footer());
keyField.addEventListener("input", () => { keyError = false; find("#key-error").hidden = true; footer(); });
find("#sample-key").addEventListener("click", () => { keyField.value = "dessein-preview"; keyField.dispatchEvent(new Event("input")); keyField.focus(); });
form.addEventListener("submit", event => { event.preventDefault(); if (manualState === "idle") testManual(); });
form.addEventListener("input", event => {
  if (event.target.name === "endpoint") form.elements.key.value = "";
  clearTimeout(timer); manualState = "idle"; draw();
});
scenario.addEventListener("change", () => {
  if (manualState === "testing") manualState = "idle";
  unauthorized = scenario.value === "auth"; excluded = scenario.value === "removed" ? savedModel?.id : "";
  if (!opened) toggle(true);
  discover();
});
find("#restart").addEventListener("click", () => location.reload());
new ResizeObserver(resize).observe(view);
draw();
