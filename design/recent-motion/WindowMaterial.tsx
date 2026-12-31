import { Tide } from "../../src/motion/WindowFilm";
import "./material.css";

export const materials = [
  { id: "prism", name: "棱镜巡边", mark: <><rect x="2" y="4" width="24" height="15" rx="5" opacity=".4"/><path d="M3 13V9a4 4 0 0 1 4-4h8m6 13h1a4 4 0 0 0 3-4"/></> },
  { id: "tide", name: "潮汐时光", mark: <><path d="M5 18C4 11 8 5 16 3m-4 16c-1-6 2-11 9-13m-2 13c0-4 2-6 6-8"/></> },
  { id: "confluence", name: "三束合流", mark: <><path d="M2 5c9-2 10 7 18 7h6M2 12c8-4 12 2 18 0M2 19c9 0 9-7 18-7"/></> },
] as const;

type Material = typeof materials[number]["id"];

function Prism() {
  return <><div className="prism-bed"/>
    <svg className="rim-map" fill="none" focusable="false">
      <defs><rect id="rim-path" width="100%" height="100%" rx="25" pathLength="1000"/>
        <linearGradient id="rim-cold"><stop stopColor="#24c5db"/><stop offset=".48" stopColor="#5179ed"/><stop offset="1" stopColor="#a384ff"/></linearGradient>
        <linearGradient id="rim-warm"><stop stopColor="#a888f2"/><stop offset=".6" stopColor="#f3acbd"/><stop offset="1" stopColor="#ffc893"/></linearGradient>
      </defs>
      {["rim-cold", "rim-warm"].map((color, index) => <g key={color} stroke={`url(#${color})`} className={`rim-travel rim-${index ? "reflection" : "source"}`}>
        <use href="#rim-path" strokeWidth="30" strokeDasharray="180 820" opacity=".8" className="rim-diffuse"/>
        <use href="#rim-path" strokeWidth="12" strokeDasharray="0 22 136 842" className="rim-near"/>
        <use href="#rim-path" strokeWidth="4" strokeDasharray="0 44 92 864" className="rim-core"/>
      </g>)}
    </svg></>;
}

const traces = [
  "M-12 15C64 7 90 11 144 29S223 61 287 39S370 20 414 32S470 38 504 38H692",
  "M-12 46C51 58 81 62 143 43S220 17 286 33S365 53 412 42S468 38 504 38H692",
  "M-12 31C57 51 89 42 144 35S229 30 286 46S372 32 416 35S469 38 504 38H692",
];

function Confluence() {
  return <><div className="flow-bed"/>
    <svg className="flow-map" viewBox="0 0 680 76" preserveAspectRatio="none" fill="none" strokeLinecap="round" focusable="false">
      <defs><linearGradient id="stream-ink">
        <stop stopColor="#388e9d"/><stop offset=".38" stopColor="#2ba0a8"/><stop offset=".64" stopColor="#73e5dc"/>
        <stop offset=".75" stopColor="#f9edaf"/><stop offset="1" stopColor="#6ebfb6" stopOpacity=".12"/>
      </linearGradient></defs>
      {traces.map((path, index) => <g key={path} className={`flow-trace trace-${index}`}>
        <path d={path} stroke="url(#stream-ink)" strokeWidth="8" opacity=".57" className="flow-bloom"/>
        <path d={path} stroke="url(#stream-ink)" strokeWidth="1.8"/>
        <path d={path} pathLength="100" stroke="#f2ffec" strokeWidth="1.35" strokeDasharray="5 95" className="flow-glint"/>
      </g>)}
    </svg></>;
}

export function WindowMaterial({ active }: { active: Material }) {
  return <>
      <div className="film-look" data-active={active === "prism"}><Prism/></div>
      <div className="film-look" data-active={active === "tide"}><Tide/></div>
      <div className="film-look" data-active={active === "confluence"}><Confluence/></div>
  </>;
}
