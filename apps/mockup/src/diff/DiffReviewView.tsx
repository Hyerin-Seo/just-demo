import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Check, Columns2, Plus, Rows3, Undo2, X } from "lucide-react";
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
import { closeWorkingDiff, discardFile, gitStore, stageFile, type WorkingDiffTarget } from "./git-store";
import { DocMinimap } from "./DocMinimap";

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

export function DiffReviewView({ path, workingTarget }: { path: string; workingTarget?: WorkingDiffTarget | null }) {
  const st = useStore(diffStore);
  const git = useStore(gitStore);
  const proposal = workingTarget ? null : st.proposals[path];
  const [activeHunkIdx, setActiveHunkIdx] = useState(0);
  const [scrollRatio, setScrollRatio] = useState(0);
  const [viewportRatio, setViewportRatio] = useState(1);
  const containerRef = useRef<HTMLDivElement>(null);

  const beforeText = workingTarget ? workingTarget.before : proposal?.original ?? "";
  const afterText = workingTarget ? workingTarget.after : proposal?.proposed ?? "";

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const sync = () => {
      const sh = Math.max(1, el.scrollHeight);
      const ch = el.clientHeight;
      setViewportRatio(Math.min(1, ch / sh));
      const max = Math.max(1, sh - ch);
      setScrollRatio(sh <= ch ? 0 : el.scrollTop / max);
    };
    sync();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(sync) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [beforeText, afterText, st.diffViewMode]);

  const hunks = useMemo(() => computeHunks(beforeText, afterText), [beforeText, afterText]);
  const segments = useMemo(() => buildSegments(beforeText, hunks), [beforeText, hunks]);

  if (!workingTarget && (!proposal || hunks.length === 0)) return null;

  const stats = diffStats(beforeText, afterText);
  const fileName = workingTarget ? workingTarget.title : (vault.getFileByPath(path)?.name ?? path);
  const statusLetter = workingTarget ? workingTarget.status : "M";
  const isStaged = workingTarget?.kind === "working" && git.stagedPaths.includes(path);
  const clampedIdx = Math.min(activeHunkIdx, Math.max(0, hunks.length - 1));

  const jumpToHunk = (nextIdx: number) => {
    if (hunks.length === 0) return;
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
            onClick={() => (workingTarget ? closeWorkingDiff(path) : closeDiffReview(path))}
            title="편집기로 돌아가기"
          >
            <ArrowLeft className="svg-icon" />
            <span>편집기</span>
          </button>
          <span className={cx("diff-review-badge", `is-git-${statusLetter.toLowerCase()}`)}>{statusLetter}</span>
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

          {!workingTarget ? (
            <>
              <button type="button" className="ide-btn-reject" onClick={() => rejectFile(path)}>
                Reject all
              </button>
              <button type="button" className="ide-btn-accept" onClick={() => acceptFile(path)}>
                Accept all
              </button>
            </>
          ) : workingTarget.kind === "working" ? (
            <>
              <button type="button" className="ide-btn-reject" onClick={() => discardFile(path)} title="변경 취소 (원본 복원)">
                <Undo2 className="svg-icon" style={{ width: 12, height: 12, marginRight: 4, verticalAlign: -2 }} />
                Discard
              </button>
              {!isStaged && (
                <button type="button" className="ide-btn-accept" onClick={() => stageFile(path)} title="Stage Changes">
                  <Plus className="svg-icon" style={{ width: 12, height: 12, marginRight: 4, verticalAlign: -2 }} />
                  Stage
                </button>
              )}
            </>
          ) : null}
        </div>
      </div>

      {/* Main Diff Content + Right Minimap & Overview Ruler */}
      <div className="diff-review-stage">
        <div
          className="diff-review-body"
          ref={containerRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const sh = Math.max(1, el.scrollHeight);
            const ch = el.clientHeight;
            setViewportRatio(Math.min(1, ch / sh));
            const max = Math.max(1, sh - ch);
            setScrollRatio(sh <= ch ? 0 : el.scrollTop / max);
          }}
        >
          {hunks.length === 0 ? (
            <div className="pane-empty" style={{ textAlign: "center", paddingTop: 40 }}>
              변경된 내용이 없습니다.
            </div>
          ) : st.diffViewMode === "inline" ? (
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
                      <span className="diff-hunk-label">
                        변경 블록 {seg.index + 1} / {hunks.length}
                      </span>
                      {!workingTarget && (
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
                      )}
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
                <div>현재 / 수정안 (After)</div>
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
                      <span className="diff-hunk-label">
                        변경 블록 {seg.index + 1} / {hunks.length}
                      </span>
                      {!workingTarget && (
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
                      )}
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
        <DocMinimap
          text={afterText || beforeText}
          hunks={hunks}
          activeHunkIdx={clampedIdx}
          scrollRatio={scrollRatio}
          viewportRatio={viewportRatio}
          onSelectHunk={jumpToHunk}
          onSeekRatio={(ratio) => {
            const el = containerRef.current;
            if (!el) return;
            el.scrollTo({ top: ratio * Math.max(0, el.scrollHeight - el.clientHeight), behavior: "smooth" });
          }}
        />
      </div>

      {/* GitBook-style Floating Diff Navigator */}
      {hunks.length > 0 && (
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
      )}
    </div>
  );
}
