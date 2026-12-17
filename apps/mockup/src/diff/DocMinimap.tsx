import { useMemo } from "react";
import { cx } from "@just-demo/ui";
import { splitLines, type DiffHunk } from "./diff-model";

interface DocMinimapProps {
  /** Text rendered as miniature horizontal bars. */
  text: string;
  /** Pending or working-tree hunks to draw VS Code-style full-width red/green bands & overview markers. */
  hunks?: DiffHunk[];
  /** Currently focused hunk index (if in DiffReviewView). */
  activeHunkIdx?: number;
  /** Scroll fraction 0..1 for the viewport indicator. */
  scrollRatio?: number;
  /** Visible viewport ratio (clientHeight / scrollHeight, 0..1). >= 0.99 hides the slider. */
  viewportRatio?: number;
  /** Click a hunk band or ruler marker. */
  onSelectHunk?: (idx: number) => void;
  /** Click anywhere on the minimap content track (ratio 0..1). */
  onSeekRatio?: (ratio: number) => void;
}

interface MinimapRow {
  widthPct: number;
  isHeading: boolean;
  kind: "normal" | "add" | "del";
  hunkIdx: number;
}

export function DocMinimap({
  text,
  hunks = [],
  activeHunkIdx = -1,
  scrollRatio = 0,
  viewportRatio = 1,
  onSelectHunk,
  onSeekRatio,
}: DocMinimapProps) {
  const lines = useMemo(() => splitLines(text), [text]);
  const totalLines = Math.max(1, lines.length);

  // Build unified visual rows where every line (and its hunk band) shares the exact same vertical coordinate system.
  const { rows, step } = useMemo(() => {
    const maxRows = 140;
    const stride = Math.max(1, Math.ceil(totalLines / maxRows));
    const list: MinimapRow[] = [];

    for (let i = 0; i < totalLines; i += stride) {
      const raw = lines[i] ?? "";
      const trimmed = raw.trim();
      const isHeading = /^#{1,4}\s/.test(trimmed);
      const widthPct = trimmed.length === 0 ? 0 : Math.min(94, Math.max(18, Math.round((trimmed.length / 64) * 100)));

      let kind: "normal" | "add" | "del" = "normal";
      let hunkIdx = -1;
      for (let hIdx = 0; hIdx < hunks.length; hIdx++) {
        const h = hunks[hIdx];
        const start = Math.min(h.propStart, h.origStart);
        const end = Math.max(h.propEnd, h.origEnd, start + 1);
        if (i < end && i + stride > start) {
          hunkIdx = hIdx;
          kind = h.addedLines.length >= h.removedLines.length ? "add" : "del";
          break;
        }
      }
      list.push({ widthPct, isHeading, kind, hunkIdx });
    }
    return { rows: list, step: stride };
  }, [lines, totalLines, hunks]);

  const rowHeightPx = 4; // 2px bar + 2px gap
  const contentHeightPx = Math.max(24, rows.length * rowHeightPx);
  const canScroll = viewportRatio < 0.98;
  const sliderHeightPct = Math.min(100, Math.max(14, viewportRatio * 100));
  const sliderTopPct = canScroll ? Math.min(100 - sliderHeightPct, Math.max(0, scrollRatio * (100 - sliderHeightPct))) : 0;

  return (
    <div className="doc-minimap" aria-label="문서 미니맵 및 변동 마커">
      {/* Unified coordinate container sized to actual document content (never scrolls into empty void) */}
      <div
        className="doc-minimap-track"
        style={{ height: `${contentHeightPx}px` }}
        onClick={(e) => {
          if (!onSeekRatio) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
          onSeekRatio(ratio);
        }}
      >
        {/* Viewport indicator — ONLY shown when the document is actually scrollable, strictly bounded to content */}
        {canScroll && (
          <div
            className="doc-minimap-viewport"
            style={{ top: `${sliderTopPct}%`, height: `${sliderHeightPct}%` }}
          />
        )}

        {/* Full-width clickable VS Code-style Hunk highlight bands right behind the miniature lines */}
        {hunks.map((h, idx) => {
          const startLine = Math.min(h.propStart, h.origStart);
          const spanLines = Math.max(1, Math.max(h.addedLines.length, h.removedLines.length));
          const topPx = Math.floor(startLine / step) * rowHeightPx;
          const heightPx = Math.max(14, Math.ceil(spanLines / step) * rowHeightPx);
          const hasAdd = h.addedLines.length > 0;
          const hasDel = h.removedLines.length > 0;
          const bandClass = hasAdd && hasDel ? "is-mixed" : hasAdd ? "is-add" : "is-del";

          return (
            <button
              key={h.id}
              type="button"
              className={cx("doc-minimap-hunk-band", bandClass, activeHunkIdx === idx && "is-active")}
              style={{ top: `${topPx}px`, height: `${heightPx}px` }}
              title={`변경 블록 ${idx + 1} (+${h.addedLines.length} -${h.removedLines.length}) 클릭하여 이동`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectHunk?.(idx);
              }}
            />
          );
        })}

        {/* Miniature document lines */}
        <div className="doc-minimap-lines">
          {rows.map((r, i) => (
            <div key={i} className="doc-minimap-line-row">
              {r.widthPct > 0 && (
                <div
                  className={cx("doc-minimap-bar", r.isHeading && "is-heading", r.kind !== "normal" && `is-${r.kind}`)}
                  style={{ width: `${r.widthPct}%` }}
                />
              )}
            </div>
          ))}
        </div>

        {/* Right-edge Overview Ruler synced 1:1 with the same track coordinates */}
        <div className="doc-overview-ruler">
          {hunks.map((h, idx) => {
            const startLine = Math.min(h.propStart, h.origStart);
            const spanLines = Math.max(1, Math.max(h.addedLines.length, h.removedLines.length));
            const topPx = Math.floor(startLine / step) * rowHeightPx;
            const heightPx = Math.max(14, Math.ceil(spanLines / step) * rowHeightPx);
            const hasDel = h.removedLines.length > 0;
            const hasAdd = h.addedLines.length > 0;
            return (
              <button
                key={h.id}
                type="button"
                className={cx("doc-ruler-marker", activeHunkIdx === idx && "is-active")}
                style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                title={`변경 블록 ${idx + 1} (+${h.addedLines.length} -${h.removedLines.length})로 이동`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectHunk?.(idx);
                }}
              >
                {hasDel && <span className="doc-ruler-del" />}
                {hasAdd && <span className="doc-ruler-add" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
