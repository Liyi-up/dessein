import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon } from "./ui";

type Part = { index: number; text: string };
type Turn = { role: string; partCount: number; parts: Part[] };
export type Excerpt = { turns: Turn[]; earlier: boolean; skippedRecords: boolean; defaultStart: number; budgetLimited: boolean; byteLimit: number };
export type Scope = { stamp: string; picks: string[] };
export type Confirmation = { stamp: string; selection: string };
const encoder = new TextEncoder();
const partKey = (turn: number, part: number) => `${turn}:${part}`;

function compose(turns: Turn[], picks: string[]) {
  const blocks: string[] = [];
  let lastTurn = -1;
  turns.forEach((turn, index) => {
    const parts = turn.parts.filter(part => picks.includes(partKey(index, part.index)));
    if (!parts.length) return;
    if (lastTurn >= 0 && lastTurn < index - 1) blocks.push("…");
    let text = "", lastPart = -1;
    for (const part of parts) {
      if (part.index > lastPart + 1) text += "…";
      text += part.text; lastPart = part.index;
    }
    blocks.push(`${turn.role}：${text}${lastPart < turn.partCount - 1 ? "…" : ""}`);
    lastTurn = index;
  });
  return blocks.join("\n\n");
}

type Read = { key: string; version: number; data?: Excerpt; stamp?: string; error?: string };
export function useExcerpt(key: string | undefined, scope: Scope | undefined, change: (value?: Scope) => void) {
  const [read, setRead] = useState<Read>();
  const [version, setVersion] = useState(0);
  const [editing, edit] = useState(false);
  useEffect(() => {
    setRead(previous => previous?.key === key ? previous : undefined);
    if (!key) return;
    let live = true;
    void invoke<Excerpt>("conversation_excerpt", { key }).then(async data => {
      if (!live) return;
      const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify(data)));
      const stamp = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
      if (live) setRead({ key, version, data, stamp });
    }).catch(reason => { if (live) setRead({ key, version, error: String(reason) }); });
    return () => { live = false; };
  }, [key, version]);
  const current = read?.key === key ? read : undefined;
  const loading = !!key && current?.version !== version;
  const data = current?.data, stamp = current?.stamp;
  const mismatch = !!(scope && stamp && scope.stamp !== stamp);
  const adjusting = editing || mismatch;
  const picks = !data || mismatch ? [] : scope?.picks ?? data.turns.flatMap((_, index) => index < data.defaultStart ? [] : [partKey(index, 0)]);
  const reference = data ? compose(data.turns, picks) : "";
  const used = encoder.encode(reference).length;
  const fits = !!(data && reference && used <= data.byteLimit);
  const selection = [...picks].sort().join(",");
  function toggle(id: string) {
    if (!data || !stamp || loading) return;
    const next = picks.includes(id) ? picks.filter(pick => pick !== id) : [...picks, id];
    if (encoder.encode(compose(data.turns, next)).length <= data.byteLimit) {
      edit(true); change({ stamp, picks: next });
    }
  }
  return { data, stamp, selection, loading, error: !loading && current?.error, reference, picks, used, fits, adjusting, mismatch, manual: !!scope,
    ready: !loading && !adjusting && fits, refresh: () => setVersion(value => value + 1), toggle, edit,
    reset: () => { change(undefined); edit(false); } };
}

function ExcerptWait() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 300);
    return () => window.clearTimeout(timer);
  }, []);
  return <div className="excerpt-wait" role="status">
    {visible && <div className="excerpt-reading"><Icon name="conversation"/>正在读取本机记录…</div>}
  </div>;
}

export function ExcerptReader({ view, confirmed }: { view: ReturnType<typeof useExcerpt>; confirmed?: Confirmation }) {
  const { data, stamp, picks, used, adjusting, loading } = view;
  const preview = useRef<HTMLPreElement>(null);
  const focusRequested = useRef(false);
  function showPreview(action: () => void) {
    focusRequested.current = true;
    action();
  }
  useLayoutEffect(() => {
    if (adjusting || !focusRequested.current) return;
    focusRequested.current = false;
    preview.current?.focus({ preventScroll: true });
  }, [adjusting]);
  const parts = data?.turns.reduce((count, turn) => count + turn.partCount, 0) ?? 0;
  const partial = data && (picks.length < parts || data.earlier || data.skippedRecords);
  const same = confirmed?.stamp === stamp && confirmed?.selection === view.selection;
  const comparison = confirmed && stamp && !loading ? (confirmed.stamp !== stamp ? "可见记录有变化" : same ? "摘录同上次" : "引用范围有变化") : "";
  const bound = !view.manual && data?.defaultStart ? (data.budgetLimited ? "4 KiB 上限" : "最近 8 条") : "";
  return <>
    <div className="excerpt-tools">
      {data && <button className="scope-switch" aria-label={adjusting ? "预览所选摘录" : "调整引用范围"} aria-expanded={adjusting}
        title={adjusting ? "查看实际将发送的文字" : "选择要引用的片段"} disabled={loading || adjusting && !view.fits}
        onClick={() => adjusting ? showPreview(() => view.edit(false)) : view.edit(true)}>
        <Icon name={adjusting ? "check" : "scope"}/>{adjusting ? "预览摘录" : "调整范围"}</button>}
      {data && <small>{adjusting ? `${used} / ${data.byteLimit} B` : partial ? [`已选 ${picks.length} / ${parts} 段`, bound].filter(Boolean).join(" · ") : ""}</small>}
      {comparison && <small className="read-delta" data-changed={!same} title="与上次确认时的本机记录及所选范围比较">{comparison}</small>}
      <button className="subtle reread" aria-label="重读对话" title="重读本机记录" aria-busy={!!data && loading} disabled={loading} onClick={view.refresh}><Icon name="refresh"/></button>
    </div>
    {view.error && <p role="alert">{view.error}</p>}
    {loading && !data && <ExcerptWait/>}
    {data && <>
      {(data.earlier || data.skippedRecords) && <p className="scope-note">{[data.earlier && "更早记录未展示", data.skippedRecords && "部分记录未能解析"].filter(Boolean).join(" · ")}</p>}
      {adjusting ? <>
        <div className="scope-caption"><small>{view.mismatch ? "记录已变化，请重新选段" : "勾选片段，最多 4 KiB"}</small>
          <button className="subtle" disabled={loading} onClick={() => showPreview(view.reset)}>采用最近摘录</button></div>
        <div className="scope-list" role="group" aria-label="可引用片段" aria-busy={loading}>{data.turns.map((turn, index) => <div key={index} className="scope-turn">
          {turn.parts.map((part, position) => {
            const id = partKey(index, part.index), checked = picks.includes(id);
            const full = !checked && encoder.encode(compose(data.turns, [...picks, id])).length > data.byteLimit;
            const previous = turn.parts[position - 1]?.index ?? -1;
            return <div key={id}>
              {part.index > previous + 1 && <small className="scope-gap">中间 {part.index - previous - 1} 段仅在原对话可见</small>}
              <label className="scope-part" title={full ? "先取消其他片段以腾出空间" : undefined}><input type="checkbox" checked={checked}
                disabled={loading || full} onChange={() => view.toggle(id)}/><span><small>{turn.role}{turn.partCount > 1 && ` · ${part.index + 1}/${turn.partCount}`}</small>{part.text}</span></label>
            </div>;
          })}
        </div>)}</div>
      </> : <pre className="excerpt-text" ref={preview} tabIndex={0} aria-label="将引用的正文">{view.reference}</pre>}
    </>}
  </>;
}
