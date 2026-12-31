import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Back } from "./Connections";
import { Icon, Panel } from "./ui";
import type { Config, Gateway, Prefs, Protocol } from "./routes";

export type GatewayDraft = { form: Omit<Config, "protocol"> & { protocol: Protocol | "" }; keep: boolean };

export function GatewayForm({ saved, draft, onDraft, onSaved, back }: {
  saved: Gateway | null; draft: GatewayDraft | null; onDraft: (draft: GatewayDraft) => void; onSaved: (prefs: Prefs, activate: boolean) => void; back: () => void;
}) {
  const [form, setForm] = useState<GatewayDraft["form"]>(draft?.form ?? (saved || { preset: "custom", name: "", endpoint: "", protocol: "", model: "" }));
  const [secret, setSecret] = useState("");
  const [keep, setKeep] = useState(draft?.keep ?? Boolean(saved?.hasSecret));
  const [note, setNote] = useState("测试只发固定消息，不含草稿。");
  const [busy, setBusy] = useState<"test" | "save" | "">("");
  const [ticket, setTicket] = useState("");
  const version = useRef(0);
  useEffect(() => { onDraft({ form, keep }); }, [form, keep, onDraft]);
  useEffect(() => () => { version.current++; void invoke("discard_gateway_test").catch(() => {}); }, []);
  function changed() {
    version.current++; setTicket(""); setBusy(""); setNote("测试只发固定消息，不含草稿。");
  }
  function edit(key: keyof Config, value: string) {
    changed();
    if (key === "endpoint" && value.trim() !== saved?.endpoint) { setKeep(false); setSecret(""); }
    setForm(old => ({ ...old, [key]: value }));
  }
  async function test() {
    if (!form.protocol || !form.endpoint.trim() || !form.model.trim()) { setNote("请填写完整端点、接口协议与模型 ID。"); return; }
    const sequence = ++version.current;
    setTicket(""); setBusy("test"); setNote("正在测试连接…");
    try {
      const config: Config = { preset: form.preset, name: form.name, endpoint: form.endpoint, protocol: form.protocol, model: form.model };
      const result = await invoke<string>("test_gateway", { config, secret, reuse: keep && !secret });
      if (sequence === version.current) { setTicket(result); setNote("连接测试通过。"); }
    } catch (reason) { if (sequence === version.current) setNote(String(reason)); }
    finally { if (sequence === version.current) setBusy(""); }
  }
  async function save(activate: boolean) {
    if (busy || !ticket && !(activate && unchanged)) return;
    setBusy("save");
    try { onSaved(ticket ? await invoke<Prefs>("save_gateway", { ticket, activate }) :
      await invoke<Prefs>("activate_route", { route: "api" }), activate); }
    catch (reason) { setNote(String(reason)); setBusy(""); setTicket(""); }
  }
  const unchanged = !!saved && saved.endpoint === form.endpoint && saved.model === form.model && saved.name === form.name
    && saved.protocol === form.protocol && saved.hasSecret === keep && !secret;
  return <Panel label="手动配置"><div className="pane"><h1>手动配置</h1><fieldset className="gw-fields" disabled={!!busy}>
    <label className="wide">完整端点<input type="url" value={form.endpoint} spellCheck={false} placeholder="粘贴网关提供的完整请求地址" onChange={event => edit("endpoint", event.target.value)}/></label>
    <label>接口协议<select value={form.protocol} onChange={event => edit("protocol", event.target.value)}><option value="">选择协议…</option>
      <option value="responses">OpenAI Responses</option><option value="messages">Anthropic Messages</option><option value="chat">OpenAI Chat Completions</option></select></label>
    <label>模型 ID<input value={form.model} spellCheck={false} placeholder="网关中的模型名或别名" onChange={event => edit("model", event.target.value)}/></label>
    <label className="wide">连接名称（可选）<input value={form.name} placeholder="我的网关" onChange={event => edit("name", event.target.value)}/></label>
    <label className="wide">API 密钥（可选）<input type="password" autoComplete="off" value={secret} placeholder={keep ? "已设置，留空沿用" : "无需鉴权可留空"}
      onChange={event => { changed(); setSecret(event.target.value); }}/></label>
    {saved?.hasSecret && saved.endpoint === form.endpoint.trim() && !secret && <label className="wide reuse">
      <input type="checkbox" checked={keep} onChange={event => { changed(); setKeep(event.target.checked); }}/>沿用钥匙串里的密钥</label>}
    </fieldset><p className="hint" role="status"><Icon name="lock"/>{unchanged && !busy ? "已保存此连接。" : note}</p></div>
    <footer><Back label="返回 API 网关" disabled={busy === "save"} onClick={back}/><div className="actions">
      {ticket && <button className="soft" disabled={!!busy} onClick={() => void save(false)}>仅保存</button>}
      <button className="primary" disabled={!!busy} aria-busy={!!busy} onClick={() => void (ticket || unchanged ? save(true) : test())}>
        {busy === "test" ? "测试中…" : busy === "save" ? "保存中…" : ticket || unchanged ? "使用此连接" : "测试连接"}</button></div></footer></Panel>;
}
