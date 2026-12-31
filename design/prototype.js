"use strict";
const element = (selector) => document.querySelector(selector);
const surface = element("#surface");
const scene = element(".scene");
const scenario = element("#scenario");
const initialDraft = "帮我把这周的访谈整理成给产品组的周报，重点说清用户卡在哪里。";
const pasteSample = [
  "把这周的用户访谈整理成一页周报。",
  "读者是产品组，我想让大家看到用户究竟卡在哪一步。",
  "把每个问题对应的访谈原话留下来，方便回看。",
  "没提到的事别补，推断和事实分开写。",
].join("\n");
const resultParts = [
  "请基于我提供的本周访谈记录，为产品组写一份周报，重点回答：用户在什么任务、哪个环节遇到了什么阻碍。",
  "按问题归类。每个问题附对应的访谈原话或记录位置，让读者能回到材料核对。",
  "区分受访者明确说过的事和你的推断。材料不足就注明，不补写结论。",
];
const sourceBase = "https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/sharpen/SKILL.md";
const hostNames = { orca: "Orca · Hermes", codex: "Codex CLI" };
const hostModels = { orca: "模型由宿主管理", codex: "沿用宿主模型" };
const labels = { input: "输入态", working: "生成态", result: "结果态", evidence: "展开依据", error: "异常恢复", connect: "选择宿主" };
let draft = "", host = "orca", selected = host, state = "input", folded = false;
let hidden = false, completed = false, timer = null, composing = false, pasted = false, tab = "demo", prior = "input", awaitingHost = false;
const defaultCombo = "Control+Meta+KeyP", storageKey = "dessein.review.shortcut";
const reserved = new Set(["Meta+Space","Control+Space","Meta+KeyC","Meta+KeyV","Meta+KeyX","Meta+KeyA","Meta+KeyZ","Meta+KeyQ","Meta+KeyW"]);
const validCombo = (value) => /^(Control\+)?(Alt\+)?(Shift\+)?(Meta\+)?(Key[A-Z]|Digit[0-9]|Space)$/.test(value) && /(?:Control|Alt|Meta)\+/.test(value) && value.split("+").length <= 3 && !reserved.has(value);
const comboLabel = (value) => value.split("+").map((key) => ({ Control:"⌃", Alt:"⌥", Shift:"⇧", Meta:"⌘", Space:"空格" })[key] ?? key.replace(/^(Key|Digit)/,"")).join("");
const eventCombo = (event) => [event.ctrlKey && "Control", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Meta", event.code].filter(Boolean).join("+");
let shortcut = defaultCombo, inSettings = false, recording = false, proposed = "";
try { const stored = localStorage.getItem(storageKey); if (validCombo(stored)) shortcut = stored; } catch {}
const escapeText = (value) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const icon = (name) => `<svg aria-hidden="true"><use href="#${name}"></use></svg>`;
const button = (name, action, style = "soft") => `<button type="button" class="${style}" data-action="${action}">${name}</button>`;
const linked = (line, name) => `<a href="${sourceBase}#L${line}" target="_blank" rel="noopener">${name} ↗</a>`;
const hostButton = () => `<button class="hostchip" data-action="host" title="选择本次使用的宿主">${icon("terminal")}${scenario.value === "missing" ? "选择宿主" : hostNames[host]} <span class="chev">⌄</span></button>`;
const customExample = () => ![initialDraft,pasteSample].includes(draft.trim()) ? `<p class="sourcehint">这里预览的是固定访谈示例，不是对你草稿的真实改写。</p>` : "";
const clearPending = () => { clearTimeout(timer); timer = null; };

function inputView() {
  const field = `<div class="textclip"><label class="sr-only" for="draft">想优化的提示词</label>
    <textarea id="draft" rows="1" placeholder="写下想法，或粘贴提示词…" spellcheck="false"></textarea>
    <textarea id="measure" rows="1" aria-hidden="true" tabindex="-1" readonly></textarea></div>`;
  return `<div class="entry"><img class="plinth" src="../art/dessein.svg" alt="">${field}
    ${button("优化提示词 <kbd>↵</kbd>", "run", "act")}</div>`;
}
function fitDraft() {
  const field = element("#draft"), measure = element("#measure");
  if (!field || !field.clientWidth || hidden || tab !== "demo") return;
  const clip = field.parentElement, line = parseFloat(getComputedStyle(field).lineHeight);
  measure.value = field.value;
  const full = measure.scrollHeight, height = Math.max(line, Math.min(6 * line, full));
  field.style.height = `${height}px`;
  field.style.overflowY = full > height ? "auto" : "hidden";
  if (full <= height) field.scrollTop = 0;
  const target = `${height}px`;
  if (clip.style.getPropertyValue("--field-target") !== target) {
    clip.style.setProperty("--field-target", target);
  }
}
function shortcutView() {
  return `<h2 class="heading">唤出快捷键</h2><p class="sub">在任何应用打开 Dessein。菜单栏也能找到这个设置。</p>
    <button class="recorder" data-action="record" aria-pressed="${recording}"><span>${recording ? "按下 2 或 3 个键…" : "录制新组合"}</span><kbd>${comboLabel(proposed)}</kbd></button>
    <p id="keyhint" class="keyhint" role="status">${recording ? "按 Esc 放弃录制，旧组合仍然可用。" : `当前：${comboLabel(shortcut)}。可用 ⌃、⌥ 或 ⌘ 搭配字母、数字或空格，组合最多 3 个键。`}</p>
    <p class="sourcehint">演示只在本页响应按键；系统级占用需在 Mac 客户端检测。</p>
    <div class="footrow">${button("恢复默认", "defaultKey", "linebtn")}<div>${button("取消", "closeSettings")} ${button("保存快捷键", "saveKey", "act")}</div></div>`;
}
function recordKey(event) {
  if (event.key === "Tab") { recording = false; draw(); surface.querySelector('[data-action="record"]').focus(); return; }
  event.preventDefault();
  if (event.key === "Escape") { handle("record"); return; }
  if (["Shift","Meta","Control","Alt"].includes(event.key)) return;
  const value = eventCombo(event);
  if (!validCombo(value)) {
    element("#keyhint").textContent = reserved.has(value) ? "这个组合有常用系统或编辑用途，请换一个。旧组合未改变。" : "请选择 2 或 3 个键，包含一个字母、数字或空格。";
    return;
  }
  proposed = value; recording = false; draw();
  surface.querySelector(proposed !== shortcut ? '[data-action="saveKey"]' : '[data-action="record"]').focus();
}
function workingView() {
  return `<h2 class="heading">正在优化提示词</h2><p class="sub">${hostNames[host]} 正在处理 · ${hostModels[host]}</p>
    <div class="excerpt">${escapeText(draft)}</div><div class="track" aria-hidden="true"><i></i></div>
    <div class="footrow"><span class="sourcehint">停止等待后，宿主可能仍在运行。</span>${button("停止等待", "stop")}</div>`;
}
function evidenceView() {
  return `<section class="rationale" aria-label="本次改写依据"><h3 tabindex="-1">这两处改动，来自同一份方法原文</h3>
    <p><strong>① 从“访谈”指向原始记录。</strong> 不让下游 Agent 把二手印象当成访谈材料。</p>
    <blockquote lang="en">“Name the rawest material they would start from instead of what has already been digested for me.”</blockquote>
    ${linked(10, "pstack / sharpen · 第 10 行")}<hr>
    <p><strong>② 从“说清楚”变成“可以核对”。</strong> 要求每个卡点能定位到原话或记录，而不是只给一段判断。</p>
    <blockquote lang="en">“Say what, other than you or me, would show the result is right.”</blockquote>
    ${linked(12, "pstack / sharpen · 第 12 行")}</section>`;
}
function resultView() {
  const hasRefs = !["plain", "uncited"].includes(scenario.value);
  const openRefs = state === "evidence" && hasRefs;
  const first = openRefs ? resultParts[0].replace("本周访谈记录", `<mark class="hl">本周访谈记录 ①</mark>`) : resultParts[0];
  const second = openRefs ? resultParts[1].replace("访谈原话或记录位置", `<mark class="hl">访谈原话或记录位置 ②</mark>`) : resultParts[1];
  const refs = hasRefs ? `<button class="origin" data-action="evidence" aria-expanded="${openRefs}">${icon("note")}${openRefs ? "收起依据" : "查看依据"} · 2 处</button>` :
    `<span class="sourcehint">${scenario.value === "uncited" ? "引用未通过核对，本次只展示正文。" : "宿主只返回了正文，没有可核验的依据。"}</span>`;
  return `<div class="resultbody"><div class="fileline"><h2 class="heading">优化后的提示词</h2>${button("修改原文", "edit", "textlink")}</div>
    ${customExample()}<div class="sheet"><p>${first}</p><p>${second}</p><p>${resultParts[2]}</p></div>
    <div class="tagrow"><b>${hostNames[host]} · ${hostModels[host]}</b>${button(folded ? "收起原文" : "对照原文", "compare", "linebtn")}</div>
    ${folded ? `<div class="excerpt">${escapeText(draft)}</div>` : ""}${openRefs ? evidenceView() : ""}</div>
    <div class="footrow">${refs}${button("复制并返回", "copy", "act")}</div>`;
}
function hostView() {
  const choices = Object.entries(hostNames).map(([key, name]) => `<button class="hostrow" data-host="${key}" aria-pressed="${selected === key}">
    <span><strong>${name}</strong><small>${key === "orca" ? "专用会话 · 模型与推理力度由宿主管理" : "临时调用 · 使用宿主当前模型与推理设置"}</small></span><i>${selected === key ? "✓" : "○"}</i></button>`).join("");
  return `<h2 class="heading">${scenario.value === "missing" ? "先选一个可用宿主" : "用哪个 Agent 优化？"}</h2>
    <p class="sub">只把草稿和必要方法发给你选的宿主。宿主可能使用云端模型，沿用它的配额。</p>${choices}
    <p class="sourcehint">演示候选，非本机检测结果。真实产品只列出已验证可用于纯文本改写的入口。</p>
    <div class="footrow">${button("返回", "back", "linebtn")}${button(awaitingHost ? "使用并优化" : "使用这个宿主", "confirmHost", "act")}</div>`;
}
function errorView() {
  const timeout = scenario.value === "timeout";
  return `<h2 class="heading">${timeout ? "宿主没有及时返回" : "没有得到可用的提示词"}</h2>
    <p class="sub problem">${timeout ? "已停止等待。本次请求可能仍在宿主运行；重试可能再次消耗额度。" : "返回内容为空，或是任务答案而非改写。没有把它当作提示词交付。"}</p>
    <div class="excerpt">${escapeText(draft)}</div><div class="footrow">${button("回到原文", "edit", "linebtn")}
    <div>${button("换宿主", "host")} ${button("重试", "run", "act")}</div></div>`;
}
function draw(focus = false) {
  const pad = element("#pad"), view = inSettings ? "shortcut" : state;
  pad.hidden = hidden; element("#outside").hidden = !hidden;
  pad.dataset.state = view;
  element("#modeLabel").textContent = hidden ? "已回到原应用" : inSettings ? "快捷键设置" : labels[state];
  document.querySelectorAll("[data-combo]").forEach((key) => { key.textContent = comboLabel(shortcut); });
  element(".shortlink").disabled = inSettings;
  element("#hostSlot").innerHTML = view === "input" ? hostButton() : "";
  document.querySelectorAll("[data-preview]").forEach((node) => {
    const current = !hidden && node.dataset.preview === view;
    node.classList.toggle("on", current); node.setAttribute("aria-pressed", String(current));
  });
  if (hidden) {
    element("#outside").innerHTML = `<h2>${completed ? "已返回原应用" : "浮窗已收起"}</h2><p>${completed ? "只复制正文，不发送。演示不会读写系统剪贴板。" : "再次唤出，会回到刚才的草稿或结果。"}</p>
      ${completed ? button("模拟 ⌘V 粘贴", "paste") : ""} ${button(completed ? "开始下一条" : "重新唤出", "reopen", "act")}
      ${pasted ? `<div class="sheet" style="margin-top:12px;text-align:left;font-size:13px">${resultParts.map((text) => `<p>${text}</p>`).join("")}</div>` : ""}`;
    if (focus) element("#outside .act").focus({ preventScroll:true });
    return;
  }
  surface.innerHTML = inSettings ? shortcutView() : state === "input" ? inputView() : state === "working" ? workingView() :
    ["result","evidence"].includes(state) ? resultView() : state === "connect" ? hostView() : errorView();
  if (view === "input") {
    const input = element("#draft"); input.value = draft; fitDraft();
    surface.querySelector('[data-action="run"]').disabled = !draft.trim();
    if (focus) { input.focus({ preventScroll:true }); input.setSelectionRange(draft.length,draft.length); }
    return;
  }
  if (inSettings) surface.querySelector('[data-action="saveKey"]').disabled = recording || proposed === shortcut;
  if (focus) { const target = surface.querySelector(inSettings ? ".recorder" : ".heading"); if (!inSettings) target.tabIndex = -1; target.focus({ preventScroll:true }); }
}
function settle() {
  clearPending();
  state = ["timeout","invalid"].includes(scenario.value) ? "error" : "result";
  if (!inSettings) draw(!hidden && tab === "demo");
}
function run() {
  if (!draft.trim()) return;
  clearPending(); folded = false;
  awaitingHost = scenario.value === "missing";
  if (awaitingHost) { prior = "input"; selected = host; state = "connect"; }
  else { state = "working"; timer = setTimeout(settle, 1700); }
  draw(true);
}
function reopen() {
  if (completed) { state = "input"; draft = ""; folded = false; }
  hidden = completed = pasted = inSettings = recording = false; draw(true);
}
function handle(action) {
  if (action === "run") return run();
  if (action === "reopen") return reopen();
  if (action === "shortcut") { if (hidden) reopen(); inSettings = true; recording = false; proposed = shortcut; }
  if (action === "record") { recording = !recording; }
  if (action === "defaultKey") { proposed = defaultCombo; recording = false; }
  if (action === "saveKey") {
    if (recording || !validCombo(proposed)) return;
    shortcut = proposed;
    try { localStorage.setItem(storageKey,shortcut); } catch {}
  }
  if (["hide","closeSettings","saveKey"].includes(action)) inSettings = recording = false;
  if (action === "copy") { hidden = completed = true; pasted = false; }
  if (action === "paste") pasted = true;
  if (action === "hide") hidden = true;
  if (action === "stop" || action === "edit") { clearPending(); state = "input"; folded = false; }
  if (action === "evidence") state = state === "evidence" ? "result" : "evidence";
  if (action === "compare") folded = !folded;
  if (action === "host") { prior = state; selected = host; awaitingHost = false; state = "connect"; }
  if (action === "back") { awaitingHost = false; state = prior; }
  if (action === "confirmHost") {
    host = selected; if (scenario.value === "missing") scenario.value = "standard"; state = "input";
    if (awaitingHost) return run();
  }
  draw(true);
  if (action === "evidence") {
    const target = state === "evidence" ? element(".rationale h3") : element(".origin");
    target.focus({ preventScroll:true });
    if (state === "evidence") { const body = target.closest(".resultbody"); body.scrollTop += target.getBoundingClientRect().top - body.getBoundingClientRect().top; }
  }
}
function preview(target) {
  clearPending(); hidden = completed = pasted = folded = inSettings = recording = false;
  if (target !== "input" && !draft.trim()) draft = initialDraft;
  if (target === "evidence" || (target === "result" && ["missing","timeout","invalid"].includes(scenario.value))) scenario.value = "standard";
  state = target;
  if (target === "working") { run(); return; }
  draw(true);
}
function showTab(next) {
  tab = next;
  element("#tray").open = false;
  document.querySelectorAll(".tabview").forEach((item) => { item.hidden = item.id !== tab; });
  document.querySelectorAll("[data-tab]").forEach((item) => {
    const active = item.dataset.tab === tab; item.classList.toggle("active",active);
    if (active) item.setAttribute("aria-current","page"); else item.removeAttribute("aria-current");
  });
  if (tab === "demo") fitDraft();
}
document.addEventListener("click", (event) => {
  const tray = element("#tray");
  if (!event.target.closest("#tray summary")) tray.open = false;
  const control = event.target.closest("button"); if (!control) return;
  if (control.dataset.tab) return showTab(control.dataset.tab);
  if (control.dataset.preview) return preview(control.dataset.preview);
  if (control.dataset.host) { selected = control.dataset.host; draw(); surface.querySelector(`[data-host="${selected}"]`).focus(); return; }
  if (control.dataset.action) return handle(control.dataset.action);
  if (control.id === "sample") { draft = initialDraft; preview("input"); }
  if (control.id === "material") { const reduce = scene.dataset.reduce !== "on"; scene.dataset.reduce = reduce ? "on" : "off"; control.setAttribute("aria-pressed",String(reduce)); control.textContent = reduce ? "恢复半透材质" : "减少透明度"; }
});
document.addEventListener("input",(event) => { if (event.target.id === "draft") { draft = event.target.value; fitDraft(); surface.querySelector('[data-action="run"]').disabled = !draft.trim(); } });
window.addEventListener("resize", fitDraft);
document.fonts?.ready.then(fitDraft);
scenario.addEventListener?.("change",() => { clearPending(); hidden = completed = pasted = folded = inSettings = recording = false; state = "input"; draw(); });
document.addEventListener("compositionstart",() => { composing = true; });
document.addEventListener("compositionend",() => { composing = false; });
document.addEventListener("keydown",(event) => {
  if (tab !== "demo" || event.isComposing || composing || event.keyCode === 229 || event.repeat) return;
  if (recording) { recordKey(event); return; }
  if (event.key === "Escape" && element("#tray").open) { event.preventDefault(); element("#tray").open = false; element("#tray summary").focus(); return; }
  if (eventCombo(event) === shortcut) { event.preventDefault(); element("#tray").open = false; if (hidden) reopen(); else draw(true); return; }
  if (hidden || !element("#pad").contains(event.target)) return;
  if (inSettings) { if (event.key === "Escape") { event.preventDefault(); handle("closeSettings"); } return; }
  if (event.key === "Escape") { event.preventDefault(); handle(state === "evidence" ? "evidence" : state === "connect" ? "back" : "hide"); }
  if (event.key === "Enter" && !event.shiftKey && !event.altKey && state === "input" && event.target.id === "draft") { event.preventDefault(); run(); }
});
scene.dataset.theme = window.matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light";
draw(true);
