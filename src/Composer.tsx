import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { EditorState } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { createEditor, insertDraftBreak } from "./editor";
import { Icon, Panel } from "./ui";
import { logo, routeLabel, type Prefs } from "./routes";
import type { Conversation } from "./RecentPicker";
import "prosemirror-view/style/prosemirror.css";

type Props = {
  saved: RefObject<EditorState | null>; busy: boolean; field: RefObject<EditorView | null>; prefs: Prefs;
  onConnections: () => void; onEdit: () => void; onSubmit: () => void; onStop: () => void;
  selected: Conversation | null; onRecent: () => void; onDetach: () => void;
};

export function Composer({ saved, busy, field, prefs, selected, onRecent, onDetach, onConnections, onEdit, onSubmit, onStop }: Props) {
  const clip = useRef<HTMLDivElement>(null);
  const confirmingUntil = useRef(0);
  const [hasText, setHasText] = useState(() => !!saved.current?.doc.textContent.trim());
  const edit = useRef(onEdit);
  useLayoutEffect(() => { edit.current = onEdit; });
  useLayoutEffect(() => {
    const view = createEditor(clip.current!, saved.current, (state, changed) => {
      saved.current = state;
      if (changed) { setHasText(!!state.doc.textContent.trim()); edit.current(); }
    });
    field.current = view;
    saved.current = view.state;
    return () => { field.current = null; view.destroy(); };
  }, [field, saved]);
  useLayoutEffect(() => {
    const view = field.current!;
    view.setProps({ editable: () => !busy });
    view.dom.setAttribute("aria-readonly", String(busy));
  }, [busy, field]);
  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    const view = field.current;
    if (!view || (event.key !== "Enter" && event.key !== "Escape")) return;
    if (view.composing || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
      event.stopPropagation(); return;
    }
    const confirming = performance.now() < confirmingUntil.current;
    if (event.key === "Escape" && !confirming) return;
    event.stopPropagation(); event.preventDefault();
    if (confirming || event.repeat || !view.editable) return;
    if (event.shiftKey) insertDraftBreak(view);
    else if (!event.altKey) onSubmit();
  }
  return <Panel label="输入提示词">
    <div className="textclip" ref={clip} title="Return 优化 · Shift + Return 换行"
      onKeyDownCapture={handleKey} onCompositionEndCapture={() => { confirmingUntil.current = performance.now() + 200; }}
      onKeyUpCapture={event => { if (event.key === "Enter" || event.key === "Escape") confirmingUntil.current = 0; }}/>
    <footer>
      <div className="composer-tools"><button className="host" aria-label="选择连接" title="选择连接" disabled={busy} onClick={onConnections}>
        {prefs.current && prefs.current !== "api" ? <img src={logo(prefs.current)} alt=""/> : <Icon name={prefs.current === "api" ? "api" : "terminal"}/>}
        <span>{routeLabel(prefs)}</span><Icon name="next"/></button>
        <div className="context-chip" data-attached={!!selected} role={selected ? "group" : undefined} aria-label={selected ? "已引用的对话" : undefined}>
          <button type="button" disabled={busy} aria-label={selected ? `查看引用：${selected.title}` : "引用最近对话"} title={selected ? `查看摘录：${selected.title}` : "引用最近对话"} onClick={onRecent}>
            {selected ? <img src={logo(selected.source)} alt=""/> : <Icon name="conversation"/>}<span>{selected?.title ?? "引用对话"}</span></button>
          {selected && <button type="button" className="detach" disabled={busy} aria-label="移除对话引用" title="移除引用"
            onClick={() => { onDetach(); field.current?.focus(); }}>×</button>}
        </div></div>
      <span className="sr-only" role="status">{busy ? "正在优化提示词" : ""}</span>
      <button type="button" className={busy ? "run primary stop" : "run primary"} disabled={!busy && !hasText}
        aria-label={busy ? "停止等待" : "优化提示词"} title={busy ? "停止等待" : "优化 · ↵　换行 · ⇧↵"} onClick={busy ? onStop : onSubmit}>
        <Icon key={busy ? "stop" : "send"} name={busy ? "stop" : "send"}/>
      </button>
    </footer>
  </Panel>;
}
