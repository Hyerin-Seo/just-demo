import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { cx } from "./overlays";

/* Fuzzy matching close to Obsidian's prepareFuzzySearch: ordered characters, contiguous bonus. */
export interface FuzzyMatch {
  score: number;
  /** Indices in the text that matched, for highlighting. */
  matches: number[];
}

export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 0, matches: [] };
  const t = text.toLowerCase();
  // Space-separated words must each match somewhere, in order.
  const words = q.split(/\s+/);
  const matches: number[] = [];
  let score = 0;
  let pos = 0;
  for (const w of words) {
    const direct = t.indexOf(w, pos);
    if (direct !== -1) {
      for (let i = 0; i < w.length; i++) matches.push(direct + i);
      score += 10 * w.length - direct * 0.01 + (direct === 0 || /[\s/\-_.]/.test(t[direct - 1] ?? "") ? 5 : 0);
      pos = direct + w.length;
      continue;
    }
    let last = -2;
    for (const ch of w) {
      const at = t.indexOf(ch, pos);
      if (at === -1) return null;
      matches.push(at);
      score += at === last + 1 ? 3 : 1;
      last = at;
      pos = at + 1;
    }
  }
  return { score: score - text.length * 0.001, matches };
}

export function Highlighted({ text, matches }: { text: string; matches: number[] }) {
  if (!matches.length) return <>{text}</>;
  const set = new Set(matches);
  const out: ReactNode[] = [];
  let buf = "";
  let inMatch = false;
  for (let i = 0; i < text.length; i++) {
    const m = set.has(i);
    if (m !== inMatch && buf) {
      out.push(inMatch ? <span key={i} className="suggestion-highlight">{buf}</span> : buf);
      buf = "";
    }
    inMatch = m;
    buf += text[i];
  }
  if (buf) out.push(inMatch ? <span key="end" className="suggestion-highlight">{buf}</span> : buf);
  return <>{out}</>;
}

export interface SuggestItem {
  id: string;
  /** Text matched against the query. */
  text: string;
  /** Optional secondary line (e.g. folder path). */
  note?: string;
  aux?: ReactNode;
  data?: unknown;
}

export interface SuggestOptions {
  placeholder: string;
  items: SuggestItem[] | ((query: string) => SuggestItem[]);
  onChoose: (item: SuggestItem, ev: { mod: boolean; shift: boolean; query: string }) => void;
  /** Shown under the list, Obsidian-style ("↑↓ to navigate · ↵ to open"). */
  instructions?: Array<{ command: string; purpose: string }>;
  emptyText?: string;
  /** Item offered when nothing matches (e.g. "Create new note"). */
  createItem?: (query: string) => SuggestItem | null;
  limit?: number;
  /** Called once when the modal closes, chosen or not. */
  onClose?: () => void;
}

let current: SuggestOptions | null = null;
const subs = new Set<() => void>();
const set = (v: SuggestOptions | null) => {
  const prev = current;
  current = v;
  if (prev && prev !== v) prev.onClose?.();
  subs.forEach((s) => s());
};

export function openSuggest(opts: SuggestOptions) {
  set(opts);
}
export function closeSuggest() {
  set(null);
}

function SuggestView({ opts }: { opts: SuggestOptions }) {
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const items = typeof opts.items === "function" ? opts.items(query) : opts.items;
    const limit = opts.limit ?? 50;
    if (typeof opts.items === "function") return items.slice(0, limit).map((it) => ({ it, m: { score: 0, matches: [] } as FuzzyMatch }));
    const scored: Array<{ it: SuggestItem; m: FuzzyMatch }> = [];
    for (const it of items) {
      const m = fuzzyMatch(query, it.text);
      if (m) scored.push({ it, m });
    }
    if (query.trim()) scored.sort((a, b) => b.m.score - a.m.score);
    return scored.slice(0, limit);
  }, [opts, query]);

  const create = query.trim() && opts.createItem ? opts.createItem(query) : null;
  const all = create ? [...results, { it: create, m: { score: 0, matches: [] } }] : results;

  useEffect(() => setSel(0), [query]);
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    listRef.current?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const choose = (i: number, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    const r = all[i];
    if (!r) return;
    closeSuggest();
    opts.onChoose(r.it, { mod: e.ctrlKey || e.metaKey, shift: e.shiftKey, query });
  };

  return (
    <div className="modal-container mod-dim" onMouseDown={(e) => e.target === e.currentTarget && closeSuggest()}>
      <div className="prompt" role="dialog">
        <div className="prompt-input-container">
          <input
            ref={inputRef}
            className="prompt-input"
            placeholder={opts.placeholder}
            value={query}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
                e.preventDefault();
                setSel((s) => (all.length ? (s + 1) % all.length : 0));
              } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
                e.preventDefault();
                setSel((s) => (all.length ? (s - 1 + all.length) % all.length : 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(sel, e);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                closeSuggest();
              }
            }}
          />
        </div>
        <div className="prompt-results" ref={listRef}>
          {all.length === 0 && <div className="suggestion-empty">{opts.emptyText ?? "No match found."}</div>}
          {all.map(({ it, m }, i) => (
            <div
              key={it.id + i}
              className={cx("suggestion-item", i === sel && "is-selected")}
              onMouseMove={() => setSel(i)}
              onClick={(e) => choose(i, e)}
            >
              <div className="suggestion-content">
                <div className="suggestion-title">
                  <Highlighted text={it.text} matches={m.matches} />
                </div>
                {it.note && <div className="suggestion-note">{it.note}</div>}
              </div>
              {it.aux && <div className="suggestion-aux">{it.aux}</div>}
            </div>
          ))}
        </div>
        {opts.instructions && (
          <div className="prompt-instructions">
            {opts.instructions.map((ins) => (
              <div key={ins.command} className="prompt-instruction">
                <span className="prompt-instruction-command">{ins.command}</span>
                <span>{ins.purpose}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function SuggestHost() {
  const opts = useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    () => current,
  );
  return opts ? <SuggestView key={opts.placeholder} opts={opts} /> : null;
}
