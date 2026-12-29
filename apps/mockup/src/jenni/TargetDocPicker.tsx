import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, FileText, ListTree, Pin, Search } from "lucide-react";
import { cx } from "@just-demo/ui";
import { useLayoutState, useStore } from "../app/store";
import {
  harvestSessionStore,
  listHarvestCandidateDocs,
  resolveHarvestTargetDocPath,
  setHarvestTarget,
} from "./doc-library-store";

/**
 * Shared Target Library Document Picker used across PDF, Image, Video, Web, and AI panels.
 * Lets the user explicitly choose which `.md` / `.outline` document's Library receives harvested items.
 */
export function TargetDocPicker({
  compact = false,
  onSelect,
}: {
  compact?: boolean;
  onSelect?: (docPath: string) => void;
}) {
  const session = useStore(harvestSessionStore);
  const layoutState = useLayoutState();
  void layoutState;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);

  const resolvedPath = resolveHarvestTargetDocPath() ?? "";
  const resolvedName = resolvedPath ? resolvedPath.split("/").pop() ?? resolvedPath : "대상 문서 선택";

  const docs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = listHarvestCandidateDocs();
    return q ? all.filter((d) => d.name.toLowerCase().includes(q) || d.path.toLowerCase().includes(q)) : all;
  }, [query, open]);

  const openDocs = docs.filter((d) => d.isOpen);
  const otherDocs = docs.filter((d) => !d.isOpen);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && wrapRef.current && !wrapRef.current.contains(t)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choose = (docPath: string) => {
    setHarvestTarget(docPath, true);
    onSelect?.(docPath);
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={wrapRef} className={cx("harvest-target-wrap", compact && "is-compact")}>
      <button
        type="button"
        className={cx("harvest-target-btn", session.pinned && "is-pinned", open && "is-open")}
        title={`수집 대상 라이브러리: ${resolvedPath || "미지정"} (클릭해 대상 문서 변경)`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        {session.pinned && <Pin size={11} className="harvest-target-pin" />}
        <span className="harvest-target-prefix">{compact ? "" : "수집 대상:"}</span>
        <span className="harvest-target-name">{resolvedName}</span>
        <ChevronDown size={11} className="harvest-target-chev" />
      </button>

      {open && (
        <div
          className="harvest-target-pop"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="harvest-target-search">
            <Search size={11} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="대상 문서 검색 (.md / .outline)..."
              autoFocus
            />
          </div>

          <div className="harvest-target-list">
            {openDocs.length > 0 && (
              <>
                <div className="harvest-target-group">열린 문서</div>
                {openDocs.map((d) => {
                  const active = d.path === resolvedPath;
                  return (
                    <button
                      key={d.path}
                      type="button"
                      className={cx("harvest-target-opt", active && "is-active")}
                      onClick={() => choose(d.path)}
                    >
                      {d.path.endsWith(".outline") ? <ListTree size={12} /> : <FileText size={12} />}
                      <span className="harvest-target-opt-name">{d.name}</span>
                      {active && <Check size={12} className="harvest-target-check" />}
                    </button>
                  );
                })}
              </>
            )}

            {otherDocs.length > 0 && (
              <>
                <div className="harvest-target-group">볼트 내 다른 문서</div>
                {otherDocs.slice(0, 14).map((d) => {
                  const active = d.path === resolvedPath;
                  return (
                    <button
                      key={d.path}
                      type="button"
                      className={cx("harvest-target-opt", active && "is-active")}
                      onClick={() => choose(d.path)}
                    >
                      {d.path.endsWith(".outline") ? <ListTree size={12} /> : <FileText size={12} />}
                      <span className="harvest-target-opt-name">{d.name}</span>
                      {active && <Check size={12} className="harvest-target-check" />}
                    </button>
                  );
                })}
              </>
            )}

            {openDocs.length === 0 && otherDocs.length === 0 && (
              <div className="harvest-target-empty">일치하는 문서가 없습니다</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
