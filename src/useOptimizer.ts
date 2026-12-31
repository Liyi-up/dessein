import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { EditorState } from "prosemirror-state";
import { draftText } from "./editor";
import type { Rewrite } from "./ui";

export function useOptimizer() {
  const saved = useRef<EditorState | null>(null);
  const readDraft = () => saved.current ? draftText(saved.current.doc) : "";
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Rewrite | null>(null);
  const [error, setError] = useState("");
  const active = useRef<string | null>(null);

  async function submit(draft: string, expected: string, once: boolean, reference: string | null, remember?: (key: string) => Promise<void>) {
    if (active.current || !draft.trim()) return;
    const id = crypto.randomUUID();
    active.current = id;
    setError(""); setBusy(true);
    try {
      if (remember) await remember(expected);
      if (active.current !== id) return;
      const reply = await invoke<Rewrite>("optimize", { id, draft, expected, once, reference });
      if (active.current === id) setResult(reply);
    } catch (reason) { if (active.current === id) setError(String(reason)); }
    finally { if (active.current === id) { active.current = null; setBusy(false); } }
  }
  async function stop() {
    const id = active.current;
    if (!id) return;
    active.current = null;
    try { await invoke("cancel", { id }); }
    catch { setError("未能通知宿主；本次结果将忽略。"); }
    finally { setBusy(false); }
  }
  return { saved, readDraft, busy, result, error, setError, setResult, submit, stop };
}
