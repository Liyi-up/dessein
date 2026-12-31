import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";

export type Binding = { combo: string | null; registered: boolean };
export type Citation = { id: string; title: string; action: string; span: string; quote: string };
export type Rewrite = { prompt: string; citations: Citation[]; connection: string; model: string | null; effort: string | null };

export function shortcutLabel(combo: string | null) {
  if (!combo) return "";
  const symbols: Record<string, string> = { Control: "⌃", Alt: "⌥", Shift: "⇧", Super: "⌘", Space: "空格" };
  return combo.split("+").map(key => symbols[key] ?? key.replace(/^(Key|Digit)/, "")).join("");
}

const icons = {
  conversation: <><path d="M7.5 15.5 3 19v-5.2A4 4 0 0 1 2 11V7a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8.3Z"/><path d="M9.5 18.5h6L21 22v-4.5a4 4 0 0 0 1-2.7v-4"/></>,
  keyboard: <><rect x="2" y="5.5" width="20" height="13" rx="3"/><path d="M6 9.5h.1m3.8 0h.1m3.8 0h.1m3.8 0h.1M6 13h.1m3.8 0H18"/></>,
  terminal: <><rect x="2" y="4" width="20" height="16" rx="4"/><path d="m6 9 3 3-3 3m6 0h5"/></>,
  book: <path d="M4 5c3-1 5-1 8 1 3-2 5-2 8-1v13c-3-1-5-1-8 1-3-2-5-2-8-1V5Zm8 1v13"/>,
  back: <path d="m14.5 5-7 7 7 7"/>,
  next: <path d="m9 5 7 7-7 7"/>,
  api: <><path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/></>,
  refresh: <><path d="M20 10a8 8 0 1 0-1.6 7.5M20 4v6h-6"/></>,
  scope: <><path d="M3 7h4m5 0h9M3 17h9m5 0h4"/><circle cx="9.5" cy="7" r="2.5"/><circle cx="14.5" cy="17" r="2.5"/></>,
  chain: <path d="m10 14 4-4m-6 1-1.4 1.4a3.5 3.5 0 0 0 5 5L14 15m2-2 1.4-1.4a3.5 3.5 0 0 0-5-5L10 9"/>,
  check: <path d="m5 12 4.5 4.5L19 7"/>,
  minus: <path d="M6 12h12"/>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
  copy: <><rect x="8" y="7" width="12" height="15" rx="2.5"/><path d="M15.8 7V4.6A2.6 2.6 0 0 0 13.2 2H6.6A2.6 2.6 0 0 0 4 4.6v10.8A2.6 2.6 0 0 0 6.6 18H8"/></>,
  send: <path d="M12 19V5m-6 6 6-6 6 6" strokeWidth="2.2"/>,
  stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>,
  link: <path d="M6 18 18 6M7 6h11v11"/>,
};

export function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>;
}

export function Mark() {
  return <img className="mark" alt="" src={new URL("../art/dessein.svg", import.meta.url).href}/>;
}

export function Panel({ label, className, children: [body, footer] }: {
  label: string; className?: string; children: [ReactNode, ReactNode];
}) {
  return <section aria-label={label} className={className}>
    <div className="viewport"><div className="natural">{body}</div></div>{footer}
  </section>;
}

export function useFitWindow(scene: string): RefObject<HTMLElement | null> {
  const frame = useRef<HTMLElement>(null);
  const last = useRef(0);
  useLayoutEffect(() => {
    const parts = Array.from(frame.current!.querySelectorAll<HTMLElement>("header, .natural, footer, .notices"));
    function measure() {
      const height = Math.ceil(parts.reduce((total, part) => total + parseFloat(getComputedStyle(part).height), 0));
      if (height === last.current) return;
      last.current = height;
      void invoke("fit_pad", { height }).catch(() => { if (last.current === height) last.current = 0; });
    }
    const observer = new ResizeObserver(measure);
    parts.forEach(part => observer.observe(part));
    measure();
    return () => observer.disconnect();
  }, [scene]);
  return frame;
}
