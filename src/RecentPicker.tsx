import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Back } from "./Connections";
import { ExcerptReader, useExcerpt, type Confirmation, type Scope } from "./Excerpt";
import { logo, names, type Agent } from "./routes";
import { Icon, Panel } from "./ui";
import "./recent.css";

export type Conversation = { key: string; source: Agent; title: string; updatedAt: number };
export type Reference = Conversation & { scope?: Scope; confirmed?: Confirmation };
type Catalog = { entries: Conversation[]; unavailable: Agent[]; nextCursor: string | null };

function when(stamp: number) {
  const minutes = Math.max(0, Math.floor((Date.now() - stamp) / 60000));
  return minutes < 1 ? "刚刚" : minutes < 60 ? `${minutes} 分钟前` : minutes < 1440 ? `${Math.floor(minutes / 60)} 小时前` :
    new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" }).format(stamp);
}

function RecentTitle({ title }: { title: string }) {
  const clip = useRef<HTMLElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const [stride, setStride] = useState(0);
  const [tooltip, setTooltip] = useState(false);
  useLayoutEffect(() => {
    const viewport = clip.current!, text = label.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    function measure() {
      const width = text.scrollWidth;
      const overflow = viewport.clientWidth > 0 && width > viewport.clientWidth;
      setStride(overflow && !reduced.matches ? width + 24 : 0);
      setTooltip(overflow && reduced.matches);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    reduced.addEventListener("change", measure);
    return () => { observer.disconnect(); reduced.removeEventListener("change", measure); };
  }, [title]);
  const motion = stride ? { "--title-stride": `${stride}px`, animationDuration: `${stride / 36}s` } as CSSProperties : undefined;
  return <strong className="recent-title" ref={clip} title={tooltip ? title : undefined}>
    <span className="recent-title-track" style={motion} data-loop={stride > 0 || undefined}>
      <span className="recent-title-label" ref={label}>{title}</span>
      {stride > 0 && <span aria-hidden="true" className="recent-title-repeat">{title}</span>}
    </span>
  </strong>;
}

export function RecentPicker({ selected, back, attach }: {
  selected: Reference | null; back: () => void; attach: (value: Reference) => void;
}) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [item, setItem] = useState<Conversation | null>(selected);
  const [scope, setScope] = useState(selected?.scope);
  const excerpt = useExcerpt(item?.key, scope, setScope);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [generation, refresh] = useState(0);
  const inflight = useRef(false);
  const sequence = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const reveal = useRef<string | null>(null);
  const canList = item === null;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [item]);
  async function load(cursor: string | null) {
    if (inflight.current) return;
    inflight.current = true; setLoading(true); setError("");
    const version = ++sequence.current;
    try {
      const page = await invoke<Catalog>("recent_conversations", { cursor, keepKey: selected?.key ?? null });
      if (sequence.current === version) {
        reveal.current = cursor ? page.entries[0]?.key ?? null : null;
        setCatalog(previous => cursor && previous ? { ...page, entries: [...previous.entries, ...page.entries] } : page);
      }
    } catch (reason) { if (sequence.current === version) setError(String(reason)); }
    finally { if (sequence.current === version) { inflight.current = false; setLoading(false); } }
  }
  useEffect(() => () => { sequence.current++; inflight.current = false; }, []);
  useEffect(() => {
    if (canList && !catalog) void load(null);
  }, [canList, catalog, generation]);
  useEffect(() => {
    if (!canList || !list.current) return;
    list.current.scrollTop = scroll.current;
    if (reveal.current) {
      const entry = list.current.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(reveal.current)}"]`);
      entry?.focus({ preventScroll: true }); entry?.scrollIntoView({ block: "nearest" });
      reveal.current = null;
    }
  }, [canList, catalog]);
  function pick(next: Conversation | null) {
    setError(""); setItem(next); excerpt.edit(false);
    setScope(next && next.key === selected?.key ? selected.scope : undefined);
  }
  function reset() { scroll.current = 0; if (list.current) list.current.scrollTop = 0; setCatalog(null); refresh(value => value + 1); }
  return <Panel label={item ? "对话摘录" : "最近对话"}>
    <div className="pane recent-pane">
      <div className="pane-heading"><h1 ref={heading} tabIndex={-1}>{item ? "对话摘录" : "最近对话"}</h1>
        {!item && <button className="subtle" aria-label="刷新最近对话" title="刷新" disabled={loading} onClick={reset}><Icon name="refresh"/></button>}</div>
      {item ? <>
        <div className="excerpt-origin"><img src={logo(item.source)} alt={names[item.source]}/><span tabIndex={0}>{item.title}</span></div>
        <ExcerptReader view={excerpt} confirmed={item.key === selected?.key ? selected.confirmed : undefined}/>
      </> : <>
        {catalog && <div className="recent-list" ref={list} aria-busy={loading} data-keyboard={keyboard || undefined}
          onFocusCapture={event => setKeyboard(event.target.matches(":focus-visible"))}
          onPointerMove={() => { if (keyboard) setKeyboard(false); }}
          onScroll={event => { scroll.current = event.currentTarget.scrollTop; }}>{catalog.entries.map(entry =>
          <button key={entry.key} data-key={entry.key} disabled={loading} onClick={() => pick(entry)} className="recent-item"><img src={logo(entry.source)} alt=""/>
            <span><RecentTitle title={entry.title}/><small>{names[entry.source]} · {when(entry.updatedAt)}</small></span><Icon name="next"/></button>)}</div>}
        {catalog?.nextCursor && <button className="recent-more" disabled={loading} onClick={() => void load(catalog.nextCursor)}>
          <Icon name="next"/>{loading ? "正在加载…" : "加载更多"}</button>}
        {catalog && <span className="sr-only" role="status">已显示 {catalog.entries.length} 条对话</span>}
        {!error && (!catalog || !catalog.entries.length) && <p role="status">{catalog ? "还没有可引用的本机对话。" : "正在读取本机对话…"}</p>}
        {!!catalog?.unavailable.length && <p className="hint">{catalog.unavailable.map(id => names[id]).join("、")} 的记录暂不可读。</p>}
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
    <footer><Back label={item ? "查看最近对话" : "返回原文"} onClick={item ? () => pick(null) : back}/>
      {item ? <button className="primary" disabled={!excerpt.ready} onClick={() => attach({ ...item, scope,
        confirmed: item.key === selected?.key ? selected.confirmed : undefined })}>引用对话</button>
        : <small>仅在本机查看</small>}</footer>
  </Panel>;
}
