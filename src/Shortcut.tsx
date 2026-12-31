import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon, Panel, shortcutLabel, type Binding } from "./ui";

type Props = { binding: Binding; onDone: (binding?: Binding) => void };

export function Shortcut({ binding, onDone }: Props) {
  const [recording, setRecording] = useState(false);
  const [combo, setCombo] = useState(binding.combo);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    function capture(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (!saving) { if (recording) setRecording(false); else onDone(); }
        return;
      }
      if (!recording) return;
      if (event.key === "Tab") { setRecording(false); return; }
      event.preventDefault();
      if (["Control", "Meta", "Alt", "Shift"].includes(event.key) || event.repeat) return;
      if (!/^(Key[A-Z]|Digit[0-9]|Space)$/.test(event.code) || !(event.ctrlKey || event.altKey || event.metaKey)) {
        setError("请同时按下 ⌃、⌥ 或 ⌘ 和一个字母、数字或空格。"); return;
      }
      const modifiers = [event.ctrlKey && "Control", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Super"].filter(Boolean);
      if (modifiers.length > 2) { setError("最多 3 个键，请少按一个修饰键。"); return; }
      setCombo([...modifiers, event.code].join("+"));
      setError(""); setRecording(false);
    }
    window.addEventListener("keydown", capture);
    return () => window.removeEventListener("keydown", capture);
  }, [onDone, recording, saving]);
  async function restore() {
    setRecording(false); setError(""); setSaving(true);
    try { setCombo(await invoke<string>("default_shortcut")); }
    catch (reason) { setError(String(reason)); }
    finally { setSaving(false); }
  }
  async function save() {
    if (!combo) return;
    setSaving(true);
    try { onDone(await invoke<Binding>("set_shortcut", { combo })); }
    catch (reason) { setError(String(reason)); setSaving(false); }
  }
  return <Panel label="更改唤出快捷键">
    <div className="settings">
      <h1>唤出快捷键</h1>
      <button className="record" aria-pressed={recording} autoFocus disabled={saving}
        onClick={() => { setError(""); setRecording(!recording); }}>
        {recording ? "按下新组合…" : "录制新组合"}<kbd>{shortcutLabel(combo)}</kbd>
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <footer>
      <button className="icon" aria-label="返回" title="返回" onClick={() => onDone()} disabled={saving}><Icon name="back"/></button>
      <button className="restore" disabled={saving} onClick={() => void restore()}>恢复默认</button>
      <button className="primary" disabled={!combo || saving || recording || (combo === binding.combo && binding.registered)} onClick={() => void save()}>保存</button>
    </footer>
  </Panel>;
}
