import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Check, Columns2, Rows3, X } from "lucide-react";
import { cx } from "@just-demo/ui";
import { useStore, vault } from "../app/store";
import { computeHunks, diffStats, splitLines, type DiffHunk } from "./diff-model";
import {
  acceptFile,
  acceptHunk,
  closeDiffReview,
  diffStore,
  rejectFile,
  rejectHunk,
  setDiffViewMode,
} from "./diff-store";

type RenderSegment =
  | { kind: "context"; startOrig: number; lines: string[] }
  | { kind: "hunk"; index: number; hunk: DiffHunk };

function buildSegments(original: string, hunks: DiffHunk[]): RenderSegment[] {
  const origLines = splitLines(original);
  const segs: RenderSegment[] = [];
  let cursor = 0;

  hunks.forEach((hunk, index) => {
    if (hunk.origStart > cursor) {
      segs.push({ kind: "context", startOrig: cursor, lines: origLines.slice(cursor, hunk.origStart) });
    }
    segs.push({ kind: "hunk", index, hunk });
    cursor = hunk.origEnd;
  });

  if (cursor < origLines.length) {
    segs.push({ kind: "context", startOrig: cursor, lines: origLines.slice(cursor) });
  }
  return segs;
}

export function DiffReviewView({ path }: { path: string }) {
  const st = useStore(diffStore);
  const proposal = st.proposals[path];
  const [activeHunkIdx, setActiveHunkIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const hunks = useMemo(
    () => (proposal ? computeHunks(proposal.original, proposal.proposed) : []),
    [proposal],
  );
  const segments = useMemo(
    () => (proposal ? buildSegments(proposal.original, hunks) : []),
    [proposal, hunks],
  );

  if (!proposal || hunks.length === 0) return null;

  const stats = diffStats(proposal.original, proposal.proposed);
  const fileName = vault.getFileByPath(path)?.name ?? path;
  const clampedIdx = Math.min(activeHunkIdx, Math.max(0, hunks.length - 1));

  const jumpToHunk = (nextIdx: number) => {
    const safe = ((nextIdx % hunks.length) + hunks.length) % hunks.length;
    setActiveHunkIdx(safe);
    const el = containerRef.current?.querySelector<HTMLElement>(`[data-hunk-idx="${safe}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="diff-review-shell">
      {/* Top Review Toolbar */}
      <div className="diff-review-toolbar">
        <div className="diff-review-toolbar-left">
          <button
            type="button"
            className="diff-tool-btn"
            onClick={() => closeDiffReview(path)}
            title="편집기로 돌아가기"
          >
            <ArrowLeft className="svg-icon" />
            <span>편집기</span>
          </button>
          <span className="diff-review-badge">M</span>
          <span className="diff-review-filename">{fileName}</span>
          <span className="diff-stat-add">+{stats.added}</span>
          <span className="diff-stat-del">-{stats.removed}</span>
        </div>

        <div className="diff-review-toolbar-right">
          <div className="diff-mode-toggle">
            <button
              type="button"
              className={cx("diff-mode-btn", st.diffViewMode === "inline" && "is-active")}
              onClick={() => setDiffViewMode("inline")}
              title="인라인 비교"
            >
              <Rows3 className="svg-icon" />
              <span>Inline</span>
            </button>
            <button
              type="button"
              className={cx("diff-mode-btn", st.diffViewMode === "split" && "is-active")}
              onClick={() => setDiffViewMode("split")}
              title="좌/우 분할 비교"
            >
              <Columns2 className="svg-icon" />
              <span>Split</span>
            </button>
          </div>
          <button type="button" className="ide-btn-reject" onClick={() => rejectFile(path)}>
            Reject all
          </button>
          <button type="button" className="ide-btn-accept" onClick={() => acceptFile(path)}>
            Accept all
          </button>
        </div>
      </div>

      {/* Main Diff Content */}
      <div className="diff-review-body" ref={containerRef}>
        {st.diffViewMode === "inline" ? (
          <div className="diff-inline-doc">
            {segments.map((seg, sIdx) =>
              seg.kind === "context" ? (
                <div key={`ctx-${sIdx}`} className="diff-context-block">
                  {seg.lines.map((line, i) => (
                    <div key={i} className="diff-line is-context">
                      <span className="diff-gutter">{seg.startOrig + i + 1}</span>
                      <span className="diff-text">{line || " "}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  key={seg.hunk.id}
                  data-hunk-idx={seg.index}
                  className={cx("diff-hunk-box", clampedIdx === seg.index && "is-focused")}
                >
                  <div className="diff-hunk-bar">
                    <span className="diff-hunk-label">변경 블록 {seg.index + 1} / {hunks.length}</span>
                    <div className="diff-hunk-actions">
                      <button
                        type="button"
                        className="diff-hunk-accept"
                        onClick={() => acceptHunk(path, seg.hunk.id)}
                      >
                        <Check className="svg-icon" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        className="diff-hunk-reject"
                        onClick={() => rejectHunk(path, seg.hunk.id)}
                      >
                        <X className="svg-icon" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                  {seg.hunk.removedLines.map((line, i) => (
                    <div key={`del-${i}`} className="diff-line is-removed">
                      <span className="diff-gutter">-</span>
                      <span className="diff-text">{line || " "}</span>
                    </div>
                  ))}
                  {seg.hunk.addedLines.map((line, i) => (
                    <div key={`add-${i}`} className="diff-line is-added">
                      <span className="diff-gutter">+</span>
                      <span className="diff-text">{line || " "}</span>
                    </div>
                  ))}
                </div>
              ),
            )}
          </div>
        ) : (
          <div className="diff-split-doc">
            <div className="diff-split-header">
              <div>원본 (Before)</div>
              <div>수정안 (After)</div>
            </div>
            {segments.map((seg, sIdx) =>
              seg.kind === "context" ? (
                <div key={`sctx-${sIdx}`} className="diff-split-row is-context">
                  <div className="diff-split-col">
                    {seg.lines.map((line, i) => (
                      <div key={i} className="diff-line is-context">
                        <span className="diff-gutter">{seg.startOrig + i + 1}</span>
                        <span className="diff-text">{line || " "}</span>
                      </div>
                    ))}
                  </div>
                  <div className="diff-split-col">
                    {seg.lines.map((line, i) => (
                      <div key={i} className="diff-line is-context">
                        <span className="diff-gutter">{seg.startOrig + i + 1}</span>
                        <span className="diff-text">{line || " "}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div
                  key={seg.hunk.id}
                  data-hunk-idx={seg.index}
                  className={cx("diff-hunk-box", clampedIdx === seg.index && "is-focused")}
                >
                  <div className="diff-hunk-bar">
                    <span className="diff-hunk-label">변경 블록 {seg.index + 1} / {hunks.length}</span>
                    <div className="diff-hunk-actions">
                      <button
                        type="button"
                        className="diff-hunk-accept"
                        onClick={() => acceptHunk(path, seg.hunk.id)}
                      >
                        <Check className="svg-icon" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        className="diff-hunk-reject"
                        onClick={() => rejectHunk(path, seg.hunk.id)}
                      >
                        <X className="svg-icon" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                  <div className="diff-split-row">
                    <div className="diff-split-col is-removed-col">
                      {seg.hunk.removedLines.length > 0 ? (
                        seg.hunk.removedLines.map((line, i) => (
                          <div key={i} className="diff-line is-removed">
                            <span className="diff-gutter">-</span>
                            <span className="diff-text">{line || " "}</span>
                          </div>
                        ))
                      ) : (
                        <div className="diff-line is-empty-pad"> </div>
                      )}
                    </div>
                    <div className="diff-split-col is-added-col">
                      {seg.hunk.addedLines.length > 0 ? (
                        seg.hunk.addedLines.map((line, i) => (
                          <div key={i} className="diff-line is-added">
                            <span className="diff-gutter">+</span>
                            <span className="diff-text">{line || " "}</span>
                          </div>
                        ))
                      ) : (
                        <div className="diff-line is-empty-pad"> </div>
                      )}
                    </div>
                  </div>
                </div>
              ),
            )}
          </div>
        )}
      </div>

      {/* GitBook-style Floating Diff Navigator */}
      <div className="diff-floating-nav">
        <span className="diff-nav-counter">
          {clampedIdx + 1} / {hunks.length}
        </span>
        <button type="button" className="diff-nav-btn" title="이전 변경" onClick={() => jumpToHunk(clampedIdx - 1)}>
          <ArrowUp className="svg-icon" />
        </button>
        <button type="button" className="diff-nav-btn" title="다음 변경" onClick={() => jumpToHunk(clampedIdx + 1)}>
          <ArrowDown className="svg-icon" />
        </button>
      </div>
    </div>
  );
}
