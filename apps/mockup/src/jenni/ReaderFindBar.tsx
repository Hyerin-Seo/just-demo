import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { cx } from "@just-demo/ui";

function findRanges(root: HTMLElement, query: string, matchCase: boolean): Range[] {
  const ranges: Range[] = [];
  const needle = matchCase ? query : query.toLowerCase();
  if (!needle) return ranges;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = matchCase ? node.textContent! : node.textContent!.toLowerCase();
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + needle.length);
      ranges.push(range);
    }
  }
  return ranges;
}

/** Find in the source reader's HTML pages; looks and works like the PDF viewer's own find bar. */
export function ReaderFindBar({ rootRef, onClose }: { rootRef: React.RefObject<HTMLElement | null>; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [current, setCurrent] = useState(0);
  const [count, setCount] = useState(0);

  useEffect(() => {
    const hits = rootRef.current ? findRanges(rootRef.current, query, matchCase) : [];
    setCount(hits.length);
    const hit = hits[current];
    if (hits.length && "highlights" in CSS) {
      CSS.highlights.set("jn-find", new Highlight(...hits));
      if (hit) CSS.highlights.set("jn-find-current", new Highlight(hit));
    }
    hit?.startContainer.parentElement?.scrollIntoView({ block: "center" });
    return () => {
      if (!("highlights" in CSS)) return;
      CSS.highlights.delete("jn-find");
      CSS.highlights.delete("jn-find-current");
    };
  }, [rootRef, query, matchCase, current]);

  const step = (dir: 1 | -1) => count && setCurrent((current + dir + count) % count);

  return (
    <div className="pdf-findbar" onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}>
      <input
        className="pdf-find-input"
        type="search"
        placeholder="문서에서 찾기"
        spellCheck={false}
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setCurrent(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          }
        }}
      />
      <button
        type="button"
        className={cx("clickable-icon", matchCase && "is-active")}
        data-act="match-case"
        aria-label="대소문자 구분" title="대소문자 구분"
        aria-pressed={matchCase}
        onClick={() => {
          setMatchCase(!matchCase);
          setCurrent(0);
        }}
      >
        Aa
      </button>
      <button type="button" className="clickable-icon" aria-label="이전 결과" onClick={() => step(-1)}>
        <ChevronUp size={18} />
      </button>
      <button type="button" className="clickable-icon" aria-label="다음 결과" onClick={() => step(1)}>
        <ChevronDown size={18} />
      </button>
      <span className="pdf-find-count">{query ? (count ? `${current + 1} / ${count}` : "0 / 0") : ""}</span>
      <button type="button" className="clickable-icon" data-act="find-close" aria-label="닫기" onClick={onClose}>
        <X size={18} />
      </button>
    </div>
  );
}
