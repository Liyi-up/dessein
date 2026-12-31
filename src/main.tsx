import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { WindowFilm } from "./motion/WindowFilm";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { EditorView } from "prosemirror-view";
import { Composer } from "./Composer";
import { RecentPicker, type Reference } from "./RecentPicker";
import { ExcerptReader, useExcerpt } from "./Excerpt";
import { Back, Connections } from "./Connections";
import { GatewayForm, type GatewayDraft } from "./GatewayForm";
import { Magpie } from "./Magpie";
import { Result } from "./Result";
import { Shortcut } from "./Shortcut";
import { logo, names, methodKey, routeLabel, useRoutes, type Page, type Prefs, type Route } from "./routes";
import { useOptimizer } from "./useOptimizer";
import { Icon, Mark, Panel, shortcutLabel, useFitWindow, type Binding } from "./ui";
import "./style.css";
import "./connections.css";

function Consent({ prefs, draft, selected, attach, back, allow }: { prefs: Prefs; draft: string; selected: Reference | null;
  attach: (value: Reference | null) => void; back: () => void; allow: (draft: string, expected: string, remember: boolean, reference: string | null) => void }) {
  const [remember, setRemember] = useState(true);
  const excerpt = useExcerpt(selected?.key, selected?.scope, scope => { if (selected) attach({ ...selected, scope }); });
  const confirm = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = confirm.current!;
    function onReturn(event: KeyboardEvent) {
      if (event.key !== "Enter" || event.defaultPrevented || button.closest("[inert]")) return;
      const target = event.target instanceof Element ? event.target : null;
      const control = target?.closest("button, summary, input, select, textarea, a[href], [contenteditable]");
      if (control && control !== button && !control.matches('.reuse input[type="checkbox"]')) return;
      if (target && target !== document.body && target !== document.documentElement && !button.closest("section")?.contains(target)) return;
      if (event.isComposing || event.keyCode === 229) { if (control === button) event.preventDefault(); return; }
      event.preventDefault();
      if (!event.repeat && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !button.disabled) button.click();
    }
    window.addEventListener("keydown", onReturn);
    return () => window.removeEventListener("keydown", onReturn);
  }, []);
  function submit() {
    if (selected) {
      if (!excerpt.ready || !excerpt.stamp) return;
      attach({ ...selected, confirmed: { stamp: excerpt.stamp, selection: excerpt.selection } });
    }
    allow(draft, methodKey(prefs), !selected && remember, selected ? excerpt.reference : null);
  }
  return <Panel label="发送确认"><div className="pane"><h1>发送给 {routeLabel(prefs)}？</h1>
    {prefs.current === "api" && <p className="destination">{prefs.activeGateway?.endpoint} · {prefs.activeGateway?.model}</p>}
    {selected ? <>
      <details className="consent-draft"><summary><strong>本轮草稿</strong><span>{draft.trimStart().split("\n", 1)[0]}</span></summary>
        <pre className="draft-preview">{draft}</pre></details>
      <div className="consent-source"><img src={logo(selected.source)} alt=""/><span>{names[selected.source]} · {selected.title}</span>
        <button className="remove-reference" aria-label="移除对话引用" title="移除引用并返回原文" onClick={() => { attach(null); back(); }}>×</button></div>
      <div className="consent-excerpt"><ExcerptReader view={excerpt} confirmed={selected.confirmed}/></div></> :
      <><p>只发送原文和改写方法，使用这个连接的模型与额度。</p>
        <label className="reuse"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)}/>在这台 Mac 上记住此选择</label></>}
  </div><footer><Back label="返回原文" onClick={back}/><button ref={confirm} aria-keyshortcuts="Enter" className="primary" disabled={!!selected && !excerpt.ready}
    onClick={submit}>允许并优化</button></footer></Panel>;
}

function usePad() {
  const job = useOptimizer();
  const { setError } = job;
  const routes = useRoutes(setError);
  const [page, show] = useState<Page>("pad");
  const [selected, attach] = useState<Reference | null>(null);
  const [manual, setManual] = useState<GatewayDraft | null>(null);
  const [binding, setBinding] = useState<Binding | null>(null);
  const pendingSend = useRef(false);
  const field = useRef<EditorView | null>(null);
  const composing = useRef(false);
  const open = (next: Page) => {
    if (!job.busy) { pendingSend.current = false; setError(""); show(next); }
  };
  const menu = useEffectEvent(open);
  useEffect(() => {
    void invoke<Binding>("get_shortcut").then(setBinding).catch(reason => setError(String(reason)));
    const listeners = [listen("edit-shortcut", () => menu("shortcut")), listen("edit-connections", () => menu("connections"))];
    return () => { listeners.forEach(listener => { void listener.then(remove => remove()); }); };
  }, [setError]);
  const closeShortcut = useCallback((saved?: Binding) => { if (saved) setBinding(saved); show("pad"); }, []);
  useLayoutEffect(() => {
    const focus = () => { if (page === "pad" && !job.result && !job.busy) field.current?.focus(); };
    focus(); window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [page, job.result, job.busy]);
  function request(prefs: Prefs) {
    const draft = job.readDraft();
    if (job.busy || !draft.trim()) return;
    if (new TextEncoder().encode(draft).length > 65536) { setError("原文超过 64 KB，请分段优化。"); return; }
    setError("");
    if (!prefs.current) { pendingSend.current = true; show("connections"); return; }
    const expected = methodKey(prefs);
    if (selected || !prefs.allowed.includes(expected)) { show("consent"); return; }
    show("pad"); void job.submit(draft, expected, false, null);
  }
  async function activate(route: Route) {
    try {
      const prefs = await routes.activate(route);
      setError("");
      if (pendingSend.current) { pendingSend.current = false; request(prefs); } else show("pad");
    } catch (reason) { setError(String(reason)); }
  }
  function configured(prefs: Prefs, activate: boolean) {
    routes.setPrefs(prefs); setError("");
    if (!activate) show("api");
    else if (pendingSend.current) { pendingSend.current = false; request(prefs); }
    else show("pad");
  }
  const back = () => {
    setError("");
    if (page === "connections") pendingSend.current = false;
    show(["gateway", "magpie"].includes(page) ? "api" : ["agents", "api"].includes(page) ? "connections" : "pad");
  };
  const dismiss = () => { void invoke("hide_pad").catch(reason => setError(String(reason))); };
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (page === "shortcut" || composing.current || event.isComposing || event.keyCode === 229 || event.repeat) return;
      if (event.key === "Escape") { event.preventDefault(); if (page === "pad") dismiss(); else back(); }
    }
    window.addEventListener("keydown", keys); return () => window.removeEventListener("keydown", keys);
  });
  async function copy() {
    if (!job.result) return;
    try { await invoke("copy_prompt", { text: job.result.prompt }); await invoke("hide_pad"); job.saved.current = null; job.setResult(null); job.setError(""); }
    catch (reason) { setError(String(reason)); }
  }
  function allow(draft: string, expected: string, remember: boolean, reference: string | null) {
    if (selected && !reference) return;
    show("pad"); void job.submit(draft, expected, !remember, reference, remember ? routes.remember : undefined);
  }
  return { job, routes, page, show, open, binding, field, composing, closeShortcut, back, request, activate, configured, dismiss, copy, allow, selected, attach, manual, setManual };
}

export function Pad({ material = "tide", surface }: { material?: string; surface?: ReactNode }) {
  const pad = usePad();
  const { job, routes, page, open, binding, back, field } = pad;
  const frame = useFitWindow(page === "pad" && job.result ? "result" : page === "shortcut" && !binding ? "pad" : page);
  return <main ref={frame} onCompositionStart={() => { pad.composing.current = true; }} onCompositionEnd={() => { pad.composing.current = false; }}>
    <WindowFilm busy={job.busy} material={material}>{surface}</WindowFilm>
    <header data-tauri-drag-region=""><span className="brand"><Mark/>Dessein</span>
      <button className="keylink" title="更改唤出快捷键" aria-label="更改唤出快捷键" disabled={!binding || job.busy}
        onClick={() => open("shortcut")}><Icon name="keyboard"/><kbd>{binding && shortcutLabel(binding.combo)}</kbd></button>
      <button className="dismiss" title="隐藏浮窗 · Esc" aria-label="隐藏浮窗" onClick={pad.dismiss}>esc</button>
    </header>
    {page === "shortcut" && binding ? <Shortcut binding={binding} onDone={pad.closeShortcut}/> :
      page === "gateway" ? <GatewayForm saved={routes.prefs.saved} draft={pad.manual} onDraft={pad.setManual} back={back}
        onSaved={(prefs, activate) => { pad.setManual(null); pad.configured(prefs, activate); }}/> :
      page === "magpie" ? <Magpie saved={routes.prefs.magpie} back={back} manual={() => pad.show("gateway")} onSaved={pad.configured}/> :
      page === "connections" || page === "agents" || page === "api" ?
        <Connections page={page} key={page} {...routes} show={pad.show} activate={pad.activate} back={back}/> :
      page === "recent" ? <RecentPicker selected={pad.selected} back={back} attach={value => { pad.attach(value); pad.show("pad"); }}/> :
      page === "consent" ? <Consent prefs={routes.prefs} draft={job.readDraft()} selected={pad.selected} attach={pad.attach} back={back} allow={pad.allow}/> :
      job.result ? <Result result={job.result} onBack={() => { job.setError(""); job.setResult(null); }} onCopy={() => void pad.copy()} onError={job.setError}/> :
      <Composer saved={job.saved} busy={job.busy} field={field} prefs={routes.prefs}
        selected={pad.selected} onRecent={() => open("recent")} onDetach={() => pad.attach(null)} onConnections={() => open("connections")}
        onEdit={() => job.setError("")} onSubmit={() => pad.request(routes.prefs)} onStop={() => void job.stop()}/>}
    <div className="notices">{(job.error || page === "pad" && binding?.registered === false) && <p className="alert" role="alert">
      {job.error || "唤出快捷键未注册。"}{!job.error && <button onClick={() => open("shortcut")}>更改快捷键</button>}</p>}</div>
  </main>;
}

