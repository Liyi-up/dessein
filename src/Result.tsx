import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Icon, Panel, type Rewrite } from "./ui";

type Props = { result: Rewrite; onBack: () => void; onCopy: () => void; onError: (message: string) => void };

function markedPrompt({ prompt, citations }: Rewrite) {
  const ranges = citations.map(({ span }) => {
    const start = prompt.indexOf(span);
    return { start, end: start + span.length };
  }).filter(range => range.start >= 0).sort((left, right) => left.start - right.start);
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const { start, end } of ranges) {
    if (end <= cursor) continue;
    if (start > cursor) parts.push(prompt.slice(cursor, start));
    parts.push(<mark key={end}>{prompt.slice(Math.max(cursor, start), end)}</mark>);
    cursor = end;
  }
  return [...parts, prompt.slice(cursor)];
}

export function Result({ result, onBack, onCopy, onError }: Props) {
  const [expanded, setExpanded] = useState(false);
  const disclosure = useRef<HTMLButtonElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  useEffect(() => { reader.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!expanded) return;
    function close(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229 || event.repeat) return;
      event.preventDefault(); event.stopPropagation();
      setExpanded(false); disclosure.current?.focus();
    }
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [expanded]);
  return <Panel className="result" label="优化结果">
    <div className="reader" ref={reader} tabIndex={0}>
      <article className="sheet" aria-label="优化后的提示词">{expanded ? markedPrompt(result) : result.prompt}</article>
      {expanded && <div className="evidence" id="sources"><ol className="sources">
        {result.citations.map(source => <li key={source.id}>
          <blockquote>{source.span}</blockquote>
          <q lang="en">{source.quote}</q>
          <button className="source" title={source.action} onClick={() => {
            void invoke("open_source", { id: source.id }).catch(reason => onError(String(reason)));
          }}>{source.title} · pstack <Icon name="link"/></button>
        </li>)}
      </ol><small title="连接报告的模型标识与推理力度">{[result.connection, result.model, result.effort].filter(Boolean).join(" · ")}</small></div>}
    </div>
    <footer>
      <button className="icon" title="返回原文" aria-label="返回原文" onClick={onBack}><Icon name="back"/></button>
      {result.citations.length > 0 ? <button className="references" ref={disclosure} aria-expanded={expanded} aria-controls="sources"
        onClick={() => setExpanded(!expanded)}><Icon name="book"/>依据 {result.citations.length}</button> :
        <small className="uncited" title="没有可定位到这份正文的来源">无引用</small>}
      <button className="primary icon copy" title="复制并返回原应用" aria-label="复制并返回原应用" onClick={onCopy}><Icon name="copy"/></button>
    </footer>
  </Panel>;
}
