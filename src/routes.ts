import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export const names = { codex: "Codex", claude: "Claude Code", deepseek: "DeepSeek Harness", gemini: "Gemini" };
export type Agent = keyof typeof names;
export type Route = "api" | "codex" | "claude";
export type Page = "pad" | "recent" | "connections" | "agents" | "api" | "magpie" | "gateway" | "consent" | "shortcut";
export type Protocol = "chat" | "responses" | "messages";
export type Config = { preset: "custom" | "magpie"; name: string; endpoint: string; protocol: Protocol; model: string };
export type Gateway = Config & { revision: string; hasSecret: boolean };
export type Prefs = { current: Route | null; lastAgent: "codex" | "claude" | null; saved: Gateway | null; magpie: Gateway | null; activeGateway: Gateway | null; allowed: string[] };
export type Probe = { id: Agent; status: "checking" | "missing" | "failed" | "login" | "ready" | "detected" | "incompatible"; version: string | null };
const ids = Object.keys(names) as Agent[];
const empty: Prefs = { current: null, lastAgent: null, saved: null, magpie: null, activeGateway: null, allowed: [] };
export const methodKey = (prefs: Prefs) => prefs.current === "api" ? `api:${prefs.activeGateway?.revision}` : prefs.current || "";
export const routeLabel = (prefs: Prefs) => prefs.current === "api" ? prefs.activeGateway?.name || "API 网关" : prefs.current ? names[prefs.current] : "选择连接";
const logos: Record<Agent, string> = {
  codex: new URL("../design/connections/brand/codex-tile.png", import.meta.url).href,
  claude: new URL("../design/connections/brand/claude.png", import.meta.url).href,
  deepseek: new URL("../design/connections/brand/deepseek-tile.png", import.meta.url).href,
  gemini: new URL("../design/connections/brand/gemini.png", import.meta.url).href,
};
export const logo = (id: Agent) => logos[id];

export function useRoutes(onError: (message: string) => void) {
  const [prefs, setPrefs] = useState(empty);
  const [probes, setProbes] = useState<Probe[]>(() => ids.map(id => ({ id, status: "checking", version: null })));
  const scan = useCallback(async (only: Agent | null = null) => {
    const matches = (entry: Probe) => !only || entry.id === only;
    setProbes(list => list.map(entry => matches(entry) ? { ...entry, status: "checking" } : entry));
    try {
      const updates = await invoke<Probe[]>("probe_agents", { only });
      setProbes(list => list.map(entry => updates.find(item => item.id === entry.id) || entry));
    } catch (error) {
      setProbes(list => list.map(entry => matches(entry) ? { ...entry, status: "failed" } : entry));
      onError(String(error));
    }
  }, [onError]);
  useEffect(() => {
    void invoke<Prefs>("get_connections").then(setPrefs).catch(error => onError(String(error)));
    void scan();
  }, [onError, scan]);
  async function activate(route: Route) {
    const updated = await invoke<Prefs>("activate_route", { route });
    setPrefs(updated); return updated;
  }
  async function remember(expected: string) { setPrefs(await invoke<Prefs>("remember_route", { expected })); }
  return { prefs, setPrefs, probes, scan, activate, remember };
}
