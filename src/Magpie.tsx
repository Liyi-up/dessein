import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Back } from "./Connections";
import { Panel } from "./ui";
import type { Gateway, Prefs } from "./routes";

type Model = { id: string; display_name: string | null };
type Report = { state: "auth" } | { state: "ready"; endpoint: string; models: Model[] };
type Props = { saved: Gateway | null; back: () => void; manual: () => void; onSaved: (prefs: Prefs, activate: boolean) => void };

export function Magpie({ saved, back, manual, onSaved }: Props) {
  const [report, setReport] = useState<Report | null>(null);
  const [picked, select] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"discover" | "auth" | "save" | "">("discover");
  const session = useRef("");
  const live = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  function accept(found: Report) {
    setReport(found);
    if (found.state === "ready") {
      const prior = found.endpoint === saved?.endpoint && found.models.find(model => model.id === saved.model);
      select(prior ? prior.id : !saved && found.models.length === 1 ? found.models[0].id : "");
    }
  }
  async function discover() {
    const previous = session.current;
    if (previous) void invoke("discard_magpie", { session: previous }).catch(() => {});
    const id = crypto.randomUUID();
    session.current = id;
    setBusy("discover"); setError(""); setReport(null); setSecret(""); select("");
    try {
      const found = await invoke<Report>("discover_magpie", { session: id });
      if (live.current && session.current === id) accept(found);
    } catch (reason) { if (live.current && session.current === id) setError(String(reason)); }
    finally { if (live.current && session.current === id) setBusy(""); }
  }
  useEffect(() => {
    live.current = true; heading.current?.focus({ preventScroll: true }); void discover();
    return () => { live.current = false; void invoke("discard_magpie", { session: session.current }).catch(() => {}); };
  }, []);
  async function authorize() {
    if (busy || !secret || report?.state !== "auth") return;
    const id = session.current;
    setBusy("auth"); setError("");
    try {
      const found = await invoke<Report>("authorize_magpie", { session: id, secret });
      if (live.current && session.current === id) {
        accept(found); setSecret("");
        if (found.state === "auth") setError("密钥未通过，请重试。");
      }
    } catch (reason) { if (live.current && session.current === id) setError(String(reason)); }
    finally { if (live.current && session.current === id) setBusy(""); }
  }
  async function save(activate: boolean) {
    if (busy || !picked) return;
    const id = session.current;
    setBusy("save"); setError("");
    try {
      const updated = await invoke<Prefs>("save_magpie", { session: id, model: picked, activate });
      if (live.current && session.current === id) onSaved(updated, activate);
    } catch (reason) { if (live.current && session.current === id) setError(String(reason)); }
    finally { if (live.current && session.current === id) setBusy(""); }
  }
  const ready = report?.state === "ready";
  const removed = ready && saved && !report.models.some(model => model.id === saved.model);
  return <Panel label="本机 Magpie"><div className="pane magpie-pane">
    <div className="magpie-heading"><img src={new URL("../design/magpie-connect/magpie.png", import.meta.url).href} alt=""/>
      <div><h1 ref={heading} tabIndex={-1}>本机 Magpie</h1><p role="status">{busy === "discover" ? "正在检测本机服务…" :
        report?.state === "auth" ? "请输入网关密钥。" : ready ? `${report.models.length} 个可用模型` : ""}</p></div></div>
    {removed && <p className="model-warning">上次的模型已移除，请重新选择。</p>}
    {ready && <fieldset className="model-list" disabled={!!busy} aria-label="可用模型">{report.models.map(model =>
      <label key={model.id} className="model-choice"><span><strong>{model.display_name || model.id}</strong>
        {model.display_name && model.display_name !== model.id && <small>{model.id}</small>}</span>
        <input type="radio" name="magpie-model" value={model.id} checked={picked === model.id} onChange={() => select(model.id)}/></label>)}</fieldset>}
    {report?.state === "auth" && <div className="gw-fields"><label className="wide">网关密钥
      <input type="password" autoComplete="off" spellCheck={false} disabled={!!busy} value={secret} placeholder="输入 Magpie 网关密钥"
        onChange={event => { setSecret(event.target.value); setError(""); }}
        onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void authorize(); } }}/></label></div>}
    {error && <p className="model-warning" role="alert">{error}
      {report && <button type="button" className="subtle" disabled={!!busy} onClick={() => void discover()}>重新检测</button>}</p>}
  </div><footer><Back label="返回 API 网关" disabled={busy === "save"} onClick={back}/><div className="actions">
    {ready ? <><button className="soft" disabled={!picked || !!busy} onClick={() => void save(false)}>仅保存</button>
      <button className="primary" disabled={!picked || !!busy} onClick={() => void save(true)}>{busy === "save" ? "保存中…" : "使用此连接"}</button></> :
      <><button className="soft" disabled={busy === "save"} onClick={manual}>手动配置</button>
        <button className="primary" disabled={!!busy || report?.state === "auth" && !secret} aria-busy={!!busy}
          onClick={() => void (report?.state === "auth" ? authorize() : discover())}>{busy === "discover" ? "检测中…" :
            busy === "auth" ? "验证中…" : report?.state === "auth" ? "验证密钥" : "重新检测"}</button></>}
  </div></footer></Panel>;
}
