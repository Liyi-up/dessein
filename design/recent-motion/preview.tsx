import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Pad } from "../../src/main";
import { materials, WindowMaterial } from "./WindowMaterial";
import { installFixture, sampleDraft, type Desk } from "./sample";
import "./studio.css";

function MenuBar({ open, toggle }: { open: boolean; toggle: () => void }) {
  return <div className="desk-bar">
    <div className="finder" aria-hidden="true"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M16.4 5.7c.8-1 1.3-2.4 1.2-3.7-1.2.1-2.6.8-3.5 1.8-.7.8-1.4 2.2-1.2 3.4 1.3.1 2.6-.6 3.5-1.5ZM20 17.2c-.5 1.3-.8 1.8-1.5 2.9-1 1.5-2.3 3.2-3.9 2.6-1.7-.7-2.4-.7-4.1 0-1.5.6-2.7-.8-3.7-2.3C4.2 16.5 3.9 11.6 5.5 9c1.2-1.9 3.2-3 5.2-2.6 1 .2 1.9.9 2.7.9.7 0 2-.9 3.3-1 1.5-.1 3 .5 4.1 1.8-3.5 2.1-3.1 7 .1 8.4z"/></svg><b>访达</b><span>文件</span><span>编辑</span><span>显示</span><span>前往</span></div>
    <div className="extras"><button className="menu-mark" title="唤出或隐藏 Dessein" aria-label="唤出或隐藏 Dessein" aria-expanded={open} onClick={toggle}>
      <img alt="" src={new URL("../../art/tray.svg", import.meta.url).href}/></button>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-11 4a6 6 0 0 1 8 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/></svg>
      <time>09:41</time></div>
  </div>;
}

function Studio({ desk }: { desk: Desk }) {
  const [active, select] = useState(() => materials.find(material => `#${material.id}` === location.hash) ?? materials.find(material => material.id === "tide")!);
  const [open, setOpen] = useState(true);
  const device = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    desk.fit = height => { device.current?.style.setProperty("--height", `${height}px`); };
    desk.hide = () => setOpen(false);
    if (desk.height) desk.fit(desk.height);
    const field = document.getElementById("draft");
    if (field && !field.textContent?.trim()) { field.focus(); document.execCommand("insertText", false, sampleDraft); }
    return () => { desk.fit = undefined; desk.hide = undefined; };
  }, [desk]);
  useEffect(() => {
    function hotkey(event: KeyboardEvent) {
      const combo = [event.ctrlKey && "Control", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Super", event.code].filter(Boolean).join("+");
      if (combo === desk.shortcut && !event.repeat) { event.preventDefault(); setOpen(value => !value); }
    }
    window.addEventListener("keydown", hotkey);
    return () => window.removeEventListener("keydown", hotkey);
  }, [desk]);
  useEffect(() => {
    if (open) document.getElementById("draft")?.focus({ preventScroll: true });
  }, [open]);
  function change(material: typeof active) {
    select(material); history.replaceState(null, "", `#${material.id}`);
    setOpen(true);
    const shell = device.current;
    if (shell?.querySelector("#draft[contenteditable=true]")?.textContent === sampleDraft && shell.querySelector(".context-chip[data-attached=false]")) {
      shell.querySelector<HTMLButtonElement>(".run.primary:enabled")?.click();
    }
  }
  return <div className="desk">
    <div className="seascape" aria-hidden="true"/><MenuBar open={open} toggle={() => setOpen(value => !value)}/>
    <div className="desktop-space">
      <div className="sample-window" ref={device} data-open={open} inert={!open}>
        <Pad material={active.id} surface={<WindowMaterial active={active.id}/>}/>
      </div>
      <div className="material-dock" role="group" aria-label="切换整窗运行态">
        {materials.map(material => <button type="button" key={material.id} aria-pressed={active === material} onClick={() => change(material)}>
          <svg aria-hidden="true" viewBox="0 0 28 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round">{material.mark}</svg>
          {material.name}
        </button>)}
      </div>
    </div>
  </div>;
}

createRoot(document.getElementById("studio")!).render(<Studio desk={installFixture()}/>);
