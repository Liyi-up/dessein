import { useState } from "react";
import { Icon, Panel } from "./ui";
import { logo, names, routeLabel, type Agent, type Page, type Prefs, type Probe, type Route } from "./routes";

export function Back({ onClick, label = "返回连接方式", disabled }: { onClick: () => void; label?: string; disabled?: boolean }) {
  return <button type="button" className="icon back" title={label} aria-label={label} disabled={disabled} onClick={onClick}><Icon name="back"/></button>;
}

type Props = { page: "connections" | "agents" | "api"; prefs: Prefs; probes: Probe[];
  show: (page: Page) => void; back: () => void; activate: (route: Route) => Promise<void>; scan: (only?: Agent) => void };
export function Connections({ page, prefs, probes, show, back, activate, scan }: Props) {
  const [picked, setPicked] = useState<"codex" | "claude" | null>(null);
  const checking = probes.some(item => item.status === "checking");
  const available = probes.filter(item => item.status === "ready");
  const local = prefs.current === "api" ? null : prefs.current;
  const suggested = [picked, local, prefs.lastAgent, available.length === 1 ? available[0].id : null]
    .find(id => id && available.some(item => id === item.id)) as "codex" | "claude" | undefined;
  const apiStatus = prefs.current === "api" ? routeLabel(prefs) : prefs.magpie?.name || prefs.saved?.name || "未配置";
  if (page === "connections") return <Panel label="连接方式"><div className="pane"><h1>连接方式</h1>
    <div className="methods">{([{ label: "本地 Agent", detail: local && names[local], icon: "terminal", next: "agents", current: !!local },
      { label: "自定义 API 网关", detail: apiStatus, icon: "api", next: "api", current: prefs.current === "api" }] as const).map(item =>
      <button className="method" key={item.next} aria-label={item.label} aria-current={item.current || undefined} onClick={() => show(item.next)}>
        {item.next === "agents" && local ? <img className="agent-tile" src={logo(local)} alt=""/> : <Icon name={item.icon}/>}
        <span><b>{item.label}</b>{item.detail && <small>{item.detail}</small>}</span>
        {item.current && <i className="current-mark"><Icon name="chain"/></i>}<Icon name="next"/></button>)}</div></div>
    <footer><Back label="返回" onClick={back}/></footer></Panel>;
  if (page === "api") {
    const status = (gateway: Prefs["saved"], fallback: string) => gateway ?
      `${gateway.model} · ${prefs.current === "api" && prefs.activeGateway?.revision === gateway.revision ? "使用中" : "已保存"}` : fallback;
    return <Panel label="API 网关"><div className="pane"><h1>API 网关</h1><div className="gateway-options">
      <button className="method" aria-label="本机 Magpie" onClick={() => show("magpie")}>
        <img src={new URL("../design/magpie-connect/magpie.png", import.meta.url).href} alt=""/>
        <span><b>本机 Magpie</b><small>{status(prefs.magpie, "自动发现服务和模型")}</small></span><Icon name="next"/></button>
      <button className="method" aria-label="手动配置" onClick={() => show("gateway")}><Icon name="api"/>
        <span><b>手动配置</b><small>{status(prefs.saved, "使用其他 API 网关")}</small></span><Icon name="next"/></button>
    </div></div><footer><Back onClick={back}/><small>可同时保存，每次使用一种。</small></footer></Panel>;
  }
  return <Panel label="本地 Agent"><div className="pane"><div className="pane-heading"><h1>本地 Agent</h1>
    <button className="refresh" aria-label="重新检测" title="重新检测" aria-busy={checking} disabled={checking} onClick={() => scan()}><Icon name="refresh"/></button></div>
    <div className="agent-row">{probes.map(item => {
      const ready = item.status === "ready", current = local === item.id, selected = suggested === item.id;
      const title = `${names[item.id]}，${ready ? "可用" : "不可用"}`;
      const mark = !ready ? "minus" : current ? "chain" : selected ? "check" : null;
      return <button key={item.id} className="agent" data-agent={item.id} data-state={ready ? "ready" : "unavailable"} aria-label={title}
        title={title} aria-current={current || undefined} aria-pressed={selected} disabled={!ready}
        onClick={() => { if (item.id === "codex" || item.id === "claude") setPicked(item.id); }}>
        <img className="agent-tile" src={logo(item.id)} alt=""/><span>{names[item.id]}</span>
        {mark && <i aria-hidden="true"><Icon name={mark}/></i>}</button>;
    })}</div></div>
    <footer><Back onClick={back}/><button className="primary" disabled={!suggested || suggested === local} onClick={() => suggested && void activate(suggested)}>应用</button></footer></Panel>;
}
