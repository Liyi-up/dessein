import { useEffect, useState, type ReactNode } from "react";
import "./window.css";

export function Tide() {
  return <><div className="tide-bed"/><div className="tide-front"/><div className="tide-front tide-echo"/></>;
}

export function WindowFilm({ busy, material, children }: { busy: boolean; material: string; children?: ReactNode }) {
  const [awake, setAwake] = useState(true);
  const [revealed, reveal] = useState(false);
  useEffect(() => {
    if (!busy) { reveal(false); return; }
    const due = performance.now() + 300;
    let timer: number | undefined;
    const sync = () => {
      window.clearTimeout(timer);
      setAwake(!document.hidden);
      if (document.hidden) return;
      const remaining = due - performance.now();
      if (remaining <= 0) reveal(true);
      else timer = window.setTimeout(sync, remaining);
    };
    sync(); document.addEventListener("visibilitychange", sync);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", sync); };
  }, [busy]);
  const visible = busy && revealed;
  return <div className="window-film" aria-hidden="true" data-material={material} data-busy={busy} data-visible={visible} data-awake={awake}>
    {visible && <><div className="film-ignition">{children ?? <div className="film-look" data-active="true"><Tide/></div>}</div>
      <span className="still-status">优化中</span></>}
  </div>;
}
