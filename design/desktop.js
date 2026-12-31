"use strict";
(() => {
  const get = (id) => document.getElementById(id);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const pad = get("pad"), surface = get("surface");
  const field = get("draft"), mirror = get("measure"), optimize = get("optimize"), sourceButton = get("sources");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const focus = (node) => node?.focus({preventScroll: true});
  const defaultKey = "⌃⌘P";
  let current = get("input"), previous = current, menu, opener, panelMotion, contentMotion, previewTimer;
  let shortcut = defaultKey, proposed = shortcut, recording = false, composing = false;

  function fit() {
    if (!field.clientWidth) return;
    mirror.value = field.value;
    const line = parseFloat(getComputedStyle(field).lineHeight);
    const full = mirror.scrollHeight, height = Math.min(6 * line, Math.max(line, full));
    field.style.height = `${height}px`;
    field.style.overflowY = full > height ? "auto" : "hidden";
    if (full <= height) field.scrollTop = 0;
    field.parentElement.style.setProperty("--field-target", `${height}px`);
    optimize.disabled = field.readOnly || !field.value.trim();
  }
  function focusView() {
    focus(current.id === "input" ? (previewTimer ? get("stop") : field) : current.querySelector("h2"));
  }
  function stopMotion() {
    panelMotion?.cancel(); contentMotion?.cancel();
    panelMotion = contentMotion = null;
  }
  function switchTo(id, reveal = true) {
    const next = get(id);
    if (next !== current) {
      const start = surface.getBoundingClientRect().height;
      stopMotion();
      current.hidden = true; next.hidden = false; current = next;
      if (next.id === "input") fit();
      if (next.id === "result") next.querySelector(".reader").scrollTop = 0;
      const end = next.offsetHeight;
      if (pad.dataset.open === "true" && !motion.matches) {
        const ease = "cubic-bezier(.22,.78,.22,1)";
        if (start !== end) panelMotion = surface.animate([{height: `${start}px`}, {height: `${end}px`}], {duration: 225, easing: ease});
        contentMotion = next.animate([{opacity: .15, transform: "translateY(3px)"}, {opacity: 1, transform: "none"}], {duration: 175, easing: ease});
      }
    }
    pad.dataset.state = current.id === "input" && previewTimer ? "working" : current.id;
    if (!reveal) return;
    pad.inert = false; pad.dataset.open = "true";
    get("announcement").textContent = pad.dataset.state === "working" ? "正在优化提示词" : "";
    focusView();
  }
  function hide() {
    closeMenu(false);
    pad.dataset.open = "false"; pad.inert = true;
    get("announcement").textContent = "浮窗已收起，可从菜单栏再次唤出。";
    focus(get("tray"));
  }
  function positionMenu() {
    if (!menu) return;
    const rect = opener.getBoundingClientRect(), width = menu.offsetWidth, height = menu.offsetHeight;
    const left = menu.id === "app-menu" ? rect.right - width : rect.left;
    const below = rect.bottom + 5;
    menu.style.left = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`;
    menu.style.top = `${below + height <= innerHeight - 8 ? below : Math.max(8, rect.top - height - 5)}px`;
  }
  function closeMenu(restore = true) {
    if (!menu) return;
    menu.inert = true; delete menu.dataset.open; opener.setAttribute("aria-expanded", "false");
    if (restore) focus(opener);
    menu = opener = null;
  }
  function openMenu(id, anchor) {
    const same = menu?.id === id && opener === anchor;
    closeMenu(false);
    if (same) { focus(anchor); return; }
    menu = get(id); opener = anchor; positionMenu(); menu.inert = false;
    menu.dataset.open = "true"; opener.setAttribute("aria-expanded", "true");
    focus(menu.querySelector('[aria-checked="true"]') ?? menu.querySelector("button"));
  }
  function setSources(open) {
    sourceButton.setAttribute("aria-expanded", String(open));
    get("references").inert = !open;
    get("result").classList.toggle("with-refs", open);
  }
  function syncWaiting() {
    const waiting = Boolean(previewTimer);
    field.readOnly = optimize.hidden = get("host-picker").disabled = waiting;
    get("stop").hidden = !waiting;
    optimize.disabled = waiting || !field.value.trim();
  }
  function previewOptimization() {
    if (current.id !== "input" || pad.inert || optimize.disabled) return;
    previewTimer = setTimeout(() => {
      previewTimer = null; syncWaiting(); setSources(false);
      if (current.id === "shortcut") previous = get("result");
      else switchTo("result", !pad.inert && !menu);
    }, 2200);
    syncWaiting();
    switchTo("input");
  }
  function showKey(hint = "") {
    get("pending-combo").textContent = proposed;
    get("record").setAttribute("aria-pressed", String(recording));
    get("record").firstElementChild.textContent = recording ? "按下 2 或 3 个键…" : "录制新组合";
    get("key-hint").textContent = hint; get("save-key").disabled = recording || proposed === shortcut;
  }
  function settings() {
    if (current.id !== "shortcut") previous = current;
    proposed = shortcut; recording = false; showKey(); switchTo("shortcut");
  }
  function labelFor(event) {
    if (!/^(Key[A-Z]|Digit[0-9]|Space)$/.test(event.code) || !(event.ctrlKey || event.metaKey || event.altKey) ||
        [event.ctrlKey, event.altKey, event.shiftKey, event.metaKey].filter(Boolean).length > 2) return "";
    return (event.ctrlKey ? "⌃" : "") + (event.altKey ? "⌥" : "") + (event.shiftKey ? "⇧" : "") + (event.metaKey ? "⌘" : "") +
      (event.code === "Space" ? "空格" : event.code.replace(/^(Key|Digit)/, ""));
  }
  function handle(action) {
    switch (action) {
      case "edit": switchTo("input"); break;
      case "submit": previewOptimization(); break;
      case "stop":
        clearTimeout(previewTimer); previewTimer = null; syncWaiting(); switchTo("input"); break;
      case "hide": case "take": hide(); break;
      case "summon": switchTo(current.id); break;
      case "shortcut": settings(); break;
      case "back": recording = false; switchTo(previous.id); break;
      case "default": proposed = defaultKey; recording = false; showKey(); break;
      case "save":
        shortcut = proposed; all("[data-combo]").forEach((node) => { node.textContent = shortcut; });
        switchTo(previous.id); break;
    }
  }
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.id === "tray" || button.dataset.menu) { openMenu(button.dataset.menu ?? "app-menu", button); return; }
    if (button.dataset.host) {
      get("host-name").textContent = button.dataset.host;
      all("[data-host]").forEach((node) => node.setAttribute("aria-checked", String(node === button)));
      closeMenu(); if (current.id === "unavailable") switchTo("input"); return;
    }
    closeMenu(false);
    if (button === sourceButton) { setSources(sourceButton.getAttribute("aria-expanded") !== "true"); return; }
    if (button.id === "record") { recording = !recording; showKey(recording ? "按下组合键，或按 Esc 退出录制。" : ""); return; }
    handle(button.dataset.do);
  });
  document.addEventListener("pointerdown", (event) => {
    if (menu && !menu.contains(event.target) && !opener.contains(event.target)) closeMenu(false);
  });
  document.addEventListener("focusin", (event) => {
    if (menu && !menu.contains(event.target) && !opener.contains(event.target)) closeMenu(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.isComposing || composing || event.keyCode === 229 || event.repeat) return;
    if (menu) {
      if (event.key === "Escape" || event.key === "Tab") {
        if (event.key === "Escape") event.preventDefault();
        closeMenu(); return;
      }
      const items = [...menu.querySelectorAll("button")], index = items.indexOf(document.activeElement);
      const target = {ArrowDown: (index + 1) % items.length, ArrowUp: (index - 1 + items.length) % items.length, Home: 0, End: items.length - 1}[event.key];
      if (target !== undefined) { event.preventDefault(); focus(items[target]); }
      return;
    }
    const key = labelFor(event);
    if (recording && current.id === "shortcut" && !pad.inert) {
      if (event.key === "Tab") { recording = false; showKey(); return; }
      event.preventDefault();
      if (event.key === "Escape") { recording = false; showKey(); return; }
      if (["Alt","Control","Shift","Meta"].includes(event.key)) return;
      if (!key || /^(?:⌘[ACVWXZQ]|⌘空格|⌃空格)$/.test(key)) { showKey("请选择 2 或 3 个键，避开常用编辑组合。"); return; }
      proposed = key; recording = false; showKey(); focus(get("save-key").disabled ? get("record") : get("save-key")); return;
    }
    if (key === shortcut) { event.preventDefault(); switchTo(current.id); return; }
    if (pad.inert) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (current.id === "shortcut") handle("back");
      else if (current.id === "result" && current.classList.contains("with-refs")) { setSources(false); focus(sourceButton); }
      else hide();
    } else if (!event.shiftKey && !event.altKey && event.key === "Enter" && event.target === field) {
      event.preventDefault(); handle("submit");
    }
  });
  field.addEventListener("input", () => { stopMotion(); fit(); });
  field.addEventListener("compositionstart", () => { composing = true; });
  field.addEventListener("compositionend", () => { composing = false; });
  window.addEventListener("resize", () => { fit(); positionMenu(); });
  motion.addEventListener("change", () => { if (motion.matches) stopMotion(); });
  pad.dataset.state = "input"; fit(); focusView(); document.fonts.ready.then(fit);
  const entry = location.hash.slice(1);
  if (["working", "result", "unavailable"].includes(entry)) {
    field.value = "把这周的用户访谈整理成一页周报。\n重点写清楚用户卡在哪一步，每个问题附上原话。";
    fit();
    if (entry === "working") previewOptimization(); else switchTo(entry);
  }
})();
