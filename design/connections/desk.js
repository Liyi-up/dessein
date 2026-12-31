"use strict";

function hostLabel() {
  return state.current ? (displayName(state.current) || routeName(state.current)) : "选择连接";
}
function syncDraftControls() {
  const host = byId("route-chip");
  if (!host) return;
  host.innerHTML = `${icon(state.current || "scan")}<span>${safe(hostLabel())}</span>${icon("down")}`;
  host.disabled = state.busy; host.setAttribute("aria-label", `选择连接：${hostLabel()}`);
  const run = byId("run");
  run.disabled = !state.busy && !state.draft.trim();
}
views.draft = () => `<div class="composer"><div class="textclip"><textarea id="measure" tabindex="-1" aria-hidden="true" readonly></textarea>
  <textarea id="draft" rows="1" aria-label="原始想法" placeholder="想让 AI 帮你做什么？" ${state.busy ? "readonly" : ""}>${safe(state.draft)}</textarea></div>
  ${state.issue ? `<div class="callout" role="alert">${icon("alert")}<span>${safe(state.issue)}</span>${btn("connections", "切换连接", "link-btn")}</div>` : ""}
  ${bar(`<button id="route-chip" data-action="connections" class="hostchip" ${state.busy ? "disabled" : ""} aria-label="选择连接：${safe(hostLabel())}">${icon(state.current || "scan")}<span>${safe(hostLabel())}</span>${icon("down")}</button>
    <button id="run" data-action="${state.busy ? "stop" : "run"}" class="${state.busy ? "stop" : "act"} run" aria-label="${state.busy ? "停止优化" : "优化提示词"}" title="${state.busy ? "停止优化" : "优化 · ↵　换行 · ⇧↵"}" ${state.draft.trim() ? "" : "disabled"}>${state.busy ? icon("stop") : `${state.issue ? "重试" : "优化"}<kbd>↵</kbd>`}</button>`)}
  </div>`;
function requestRun() {
  if (!state.draft.trim() || state.busy) return;
  if (!ready(state.current)) { openConnections(true); return; }
  state.pendingSend = false;
  if (!state.allowed.has(grantId())) { state.remember = true; showView("consent"); }
  else startRun();
}
function fillResult() {
  const isExample = state.draft.trim() === sampleDraft;
  state.outputRoute = `${routeName(state.current)} · ${state.current === "api" ? state.activeGateway.model : "宿主未报告模型或推理力度"}`;
  state.output = isExample ? sampleResult : `请按这个目标工作：\n${state.draft.trim()}\n\n保留原有约束，交付可以直接使用的结果；如果缺少会影响结论的材料，指出缺口，不要把假设当成事实。`;
  state.citations = isExample && !state.forceUncited ? evidence : [];
  state.expanded = false; state.issue = "";
}
function startRun() {
  if (state.busy || !ready(state.current) || !state.draft.trim()) return;
  state.busy = true; state.issue = ""; state.output = ""; state.expanded = false;
  showView("draft", '[data-action="stop"]'); announce(`正在通过 ${routeName(state.current)} 优化，右侧按钮可停止`);
  later("run", 3200, () => {
    state.busy = false;
    if (state.sendFails) {
      state.sendFails = false; state.issue = `${routeName(state.current)} 未返回结果，原稿已保留。`;
      draw(state.open ? "#draft" : ""); return;
    }
    fillResult(); state.view = "result"; draw(state.open ? "#paper" : ""); announce("优化结果已就绪");
  });
}
function stopRun() {
  clearTimer("run"); state.busy = false; state.sendFails = false;
  showView("draft"); announce("已停止等待，原稿已保留");
}
function resultBody() {
  let body = safe(state.output);
  if (state.expanded) state.citations.forEach((source, index) => {
    body = body.replace(safe(source.span), `<mark>${safe(source.span)}<sup>${index + 1}</sup></mark>`);
  });
  return body;
}
function citationList() {
  if (!state.expanded) return "";
  const origin = `<p class="ribbon">${safe(state.outputRoute)}</p>`;
  if (!state.citations.length) return origin + '<div id="evidence-list" class="ribbon">没有可核对的引用。</div>';
  return origin + `<ol id="evidence-list" class="citations">${state.citations.map((source, index) => `<li>
    <h3>${index + 1}　${safe(source.title)}</h3><q lang="en">${safe(source.quote)}</q>
    <p>本次改写：${safe(source.use)}</p><a href="${source.link}" target="_blank" rel="noopener noreferrer">方法原文 · pstack/sharpen，第 ${source.line} 行 ↗</a></li>`).join("")}</ol>`;
}
views.result = () => `<section class="screen-reader"><div id="paper" tabindex="-1" aria-label="优化后的提示词" class="sheet">${resultBody()}</div>${citationList()}
    ${state.issue ? specialNote(state.issue) : ""}</section>` +
  bar(glyph("back-draft", "返回原稿", "back") +
    `<button class="disclosure" data-action="evidence" aria-expanded="${state.expanded}" title="查看改写依据">${icon("book")}${state.citations.length ? `依据 <span class="count">${state.citations.length}</span>` : "无引用"}${icon("down")}</button>` +
    glyph("copy", "复制并返回", "copy", "act iconbutton primary-icon"), "reader-tools");
async function copyAndReturn() {
  if (state.copying) return;
  const current = state, text = state.output; current.copying = true;
  try {
    if (state.failCopy || !navigator.clipboard?.writeText) throw new Error();
    await navigator.clipboard.writeText(text);
    if (state !== current || state.view !== "result") return;
    state.draft = ""; state.output = ""; state.citations = []; state.expanded = false; state.issue = ""; state.view = "draft";
    announce("已复制正文"); closeWindow();
  } catch {
    if (state !== current || state.view !== "result") return;
    state.failCopy = false; state.issue = "无法写入剪贴板。正文已选中，按 ⌘C 复制。";
    state.expanded = false; draw("#paper");
    const range = document.createRange(); range.selectNodeContents(byId("paper"));
    const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
  } finally { current.copying = false; }
}
function openShortcut() {
  if (state.busy || state.view === "shortcut") return;
  state.prefReturn = state.view; state.keyDraft = state.combo; state.recording = false; state.keyError = "";
  showView("shortcut");
}
views.shortcut = () => pane("唤出快捷键", `<button data-action="record" class="shortcut-rec" aria-pressed="${state.recording}"><span>${state.recording ? "按下 2 或 3 个键…" : "录制新组合"}</span><kbd>${safe(state.keyDraft)}</kbd></button>
  ${state.keyError ? specialNote(state.keyError) : ""}`) + bar(
  btn("cancel-shortcut", "取消", "link-btn") + `<div class="btns">${state.keyDraft !== defaultCombo ? btn("default-key", "恢复默认", "link-btn") : ""}${btn("save-key", "保存", "act", "", state.recording ? "disabled" : "")}</div>`);
function comboOf(event) {
  const base = /^(?:Key[A-Z]|Digit[0-9])$/.test(event.code) ? event.code.replace(/^(Key|Digit)/, "") : event.code === "Space" ? "空格" : "";
  if (!base || !(event.ctrlKey || event.altKey || event.metaKey) ||
      [event.ctrlKey, event.altKey, event.shiftKey, event.metaKey].filter(Boolean).length > 2) return "";
  return `${event.ctrlKey ? "⌃" : ""}${event.altKey ? "⌥" : ""}${event.shiftKey ? "⇧" : ""}${event.metaKey ? "⌘" : ""}${base}`;
}
function recordKey(event) {
  if (event.key === "Tab") { state.recording = false; draw('[data-action="record"]'); return; }
  event.preventDefault();
  if (["Meta", "Alt", "Control", "Shift"].includes(event.key)) return;
  if (event.key === "Escape") { state.recording = false; state.keyError = ""; draw('[data-action="record"]'); return; }
  const combo = comboOf(event), reserved = ["⌘Q", "⌘W", "⌘C", "⌘V", "⌘A", "⌘空格"];
  if (!combo || reserved.includes(combo)) {
    state.keyError = combo ? "这个组合已被占用，请换一个。" : "请选择 2 或 3 个键，包含一个字母、数字或空格。";
  } else { state.keyDraft = combo; state.keyError = ""; state.recording = false; }
  draw('[data-action="record"]');
}
function closeShortcut(save) {
  if (save && !state.recording) state.combo = state.keyDraft;
  state.recording = false; showView(state.prefReturn);
}
