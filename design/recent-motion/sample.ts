import { mockIPC } from "@tauri-apps/api/mocks";
import type { Conversation } from "../../src/RecentPicker";
import type { Excerpt } from "../../src/Excerpt";
import type { Agent, Gateway, Prefs, Route } from "../../src/routes";
import { methodKey, routeLabel } from "../../src/routes";

export const sampleDraft = "把刚才讨论的方案，整理成一条能直接发给开发的指令。";
export type Desk = { height: number; shortcut: string; fit?: (height: number) => void; hide?: () => void };
const now = Date.now();
const conversations: (Conversation & { excerpt: string })[] = [
  { key: "glass", source: "claude", title: "浮窗回退时，保持上沿不动", updatedAt: now - 2 * 60000,
    excerpt: "用户：展开或回退时，光标和窗口上沿不能跳。按钮和右边缘的距离保持一致。\n\n助手：让窗口下沿连续过渡；减少动态效果时直接切到目标高度。" },
  { key: "report", source: "codex", title: "访谈周报要能回到原话：梳理新用户第一次配置本地 Agent 和 API 网关时遇到的问题，每条结论都附上受访者原话和录音时间点", updatedAt: now - 18 * 60000,
    excerpt: "用户：周报交给产品经理，每个结论都要能回到受访者原话。\n\n助手：先整理逐字记录，再从记录里归纳主题。没有证据的结论暂不写入。" },
  { key: "models", source: "gemini", title: "网关换模型，不自动切连接", updatedAt: now - 52 * 60000,
    excerpt: "用户：用户可以同时保存本地 Agent 和网关，保存不等于激活。\n\n助手：原模型消失时，请用户重新选择；不要默认换成列表第一项。" },
  { key: "keyboard", source: "deepseek", title: "输入法选词与回车提交", updatedAt: now - 125 * 60000,
    excerpt: "用户：回车确认候选字不能发送未写完的草稿。\n\n助手：选词完成后，再次按回车才提交。" },
  { key: "motion", source: "codex", title: "减少动态效果时保留状态", updatedAt: now - 190 * 60000,
    excerpt: "用户：打开减少动态效果后，仍然要能分清编辑和执行状态。" },
  { key: "spacing", source: "claude", title: "浮窗两侧的留白", updatedAt: now - 310 * 60000,
    excerpt: "用户：右侧发送键与左侧工具组的视觉留白一致。" },
  { key: "evidence", source: "gemini", title: "让验收标准能被核对", updatedAt: now - 960 * 60000,
    excerpt: "用户：每条结论都要附上能验证它的材料。" },
];
const summaries = conversations.map(({ excerpt: _excerpt, ...summary }) => summary);
const prompts = [
  "实现浮窗的展开和回退：窗口上沿与光标保持稳定，下沿连续过渡；右侧按钮与窗口边缘的距离不变。请录下从多行原文到结果、再回退的过程，核对这三处。开启「减少动态效果」时，直接到达目标高度。",
  "为产品经理生成一份访谈周报。根据访谈逐字记录归纳主题，每个结论附对应的受访者原话，暂不写入没有证据的结论。",
  "实现模型连接选择：本地 Agent 和 API 网关可同时保存，只有点「使用此连接」才切换。若保存的模型已消失，请用户重新选择。验收时移除当前模型，确认没有自动切到列表第一项。",
];
const gateway: Gateway = { preset: "magpie", name: "Magpie", protocol: "chat", model: "示例模型", endpoint: "http://localhost/v1/chat/completions", revision: "offline", hasSecret: false };
const defaultCombo = "Control+Super+KeyP";

export function installFixture(): Desk {
  const desk: Desk = { height: 0, shortcut: defaultCombo };
  const prefs: Prefs = { current: "codex", lastAgent: "codex", saved: null, magpie: gateway, activeGateway: null, allowed: ["codex"] };
  let pending: { id: string; cancel: () => void } | null = null;
  mockIPC((command, raw) => {
    const args = (raw ?? {}) as Record<string, unknown>;
    switch (command) {
      case "fit_pad": desk.height = Number(args.height); desk.fit?.(desk.height); return;
      case "hide_pad": desk.hide?.(); return;
      case "get_shortcut": return { combo: desk.shortcut, registered: true };
      case "default_shortcut": return defaultCombo;
      case "set_shortcut": desk.shortcut = String(args.combo); return { combo: desk.shortcut, registered: true };
      case "get_connections": return { ...prefs };
      case "activate_route": {
        prefs.current = args.route as Route;
        if (prefs.current !== "api") prefs.lastAgent = prefs.current;
        return { ...prefs };
      }
      case "remember_route": prefs.allowed = [...new Set([...prefs.allowed, String(args.expected)])]; return { ...prefs };
      case "probe_agents": return (["codex", "claude", "deepseek", "gemini"] as Agent[]).filter(id => !args.only || args.only === id)
        .map(id => ({ id, status: id === "codex" || id === "claude" ? "ready" : "detected", version: null }));
      case "recent_conversations": {
        const start = args.cursor ? Number(args.cursor) : 0;
        return { entries: summaries.slice(start, start + 3), unavailable: [], nextCursor: start + 3 < summaries.length ? String(start + 3) : null };
      }
      case "conversation_excerpt": {
        const entry = conversations.find(item => item.key === args.key);
        if (!entry) throw Error("请重新选择对话。");
        const data: Excerpt = { turns: entry.excerpt.split("\n\n").map(line => {
          const split = line.indexOf("：");
          return { role: line.slice(0, split), partCount: 1, parts: [{ index: 0, text: line.slice(split + 1) }] };
        }), defaultStart: 0, earlier: false, skippedRecords: false, budgetLimited: false, byteLimit: 4096 };
        return entry.key === "glass" ? new Promise<Excerpt>(resolve => window.setTimeout(() => resolve(data), 1100)) : data;
      }
      case "cancel": if (pending && pending.id === args.id) pending.cancel(); return;
      case "optimize": {
        if (args.expected !== methodKey(prefs)) throw Error("连接已改变。");
        const index = conversations.findIndex(item => item.excerpt === args.reference);
        const draft = String(args.draft).trim();
        const custom = typeof args.reference === "string" && index < 0;
        const prompt = custom ? `${draft}\n\n请仅参考以下摘录：\n${args.reference}` : draft === sampleDraft && index < prompts.length ?
          (prompts[index] ?? "请基于已讨论的方案，写一条能直接发给开发的指令，交代预期行为和验收方式。如果没有方案原文，请先让我补充，不猜测已经做出的决定。") :
          (index < 0 ? draft : `${draft}\n\n已有约束：${conversations[index].excerpt.split("\n")[0].replace(/^用户：/, "")}`);
        const span = index === 0 ? "录下从多行原文到结果、再回退的过程" : index === 1 ? "每个结论附对应的受访者原话" : "确认没有自动切到列表第一项";
        const citations = prompt.includes(span) ? [{ id: "sharpen.check", title: "用外部证据验收", action: "用可核对的产物作为验收依据。", span,
          quote: "Say what, other than you or me, would show the result is right." }] : [];
        return new Promise((resolve, reject) => {
          const timer = window.setTimeout(() => { pending = null; resolve({ prompt, citations, connection: routeLabel(prefs), model: null, effort: null }); }, 7600);
          pending = { id: String(args.id), cancel: () => { clearTimeout(timer); pending = null; reject("已停止等待。"); } };
        });
      }
      case "copy_prompt": return navigator.clipboard.writeText(String(args.text));
      case "open_source": if (args.id === "sharpen.check") window.open("https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/sharpen/SKILL.md#L12", "_blank", "noopener,noreferrer"); return;
      case "discard_gateway_test": return;
      default: throw Error("离线预览不会调用网关。");
    }
  }, { shouldMockEvents: true });
  return desk;
}
