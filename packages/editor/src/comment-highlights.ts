import { RangeSetBuilder, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

export interface CommentHighlightRange {
  threadId: string;
  targetKind: "block" | "selection";
  from: number;
  to: number;
  active?: boolean;
}

export const setCommentHighlights = StateEffect.define<CommentHighlightRange[]>();

const commentHighlightsField = StateField.define<CommentHighlightRange[]>({
  create: () => [],
  update(ranges, tr) {
    for (const e of tr.effects) {
      if (e.is(setCommentHighlights)) return e.value;
    }
    if (!tr.docChanged || ranges.length === 0) return ranges;
    return ranges.map((r) => ({
      ...r,
      from: tr.changes.mapPos(r.from, 1),
      to: tr.changes.mapPos(r.to, -1),
    }));
  },
});

const commentDecorations = EditorView.decorations.compute([commentHighlightsField, "doc"], (state): DecorationSet => {
  const ranges = state.field(commentHighlightsField);
  if (ranges.length === 0) return Decoration.none;
  const docLen = state.doc.length;

  // Sort by start offset as required by RangeSetBuilder
  const items: Array<{ from: number; to: number; deco: Decoration }> = [];
  for (const r of ranges) {
    const from = Math.max(0, Math.min(r.from, docLen));
    const to = Math.max(from, Math.min(r.to, docLen));
    if (r.targetKind === "selection" && to > from) {
      items.push({
        from,
        to,
        deco: Decoration.mark({
          class: r.active ? "cm-comment-highlight is-active" : "cm-comment-highlight",
          attributes: { "data-comment-thread": r.threadId },
        }),
      });
    } else if (r.targetKind === "block" && from <= docLen) {
      const firstLine = state.doc.lineAt(from).number;
      const lastLine = state.doc.lineAt(Math.min(to, docLen)).number;
      for (let ln = firstLine; ln <= lastLine; ln++) {
        const lineFrom = state.doc.line(ln).from;
        items.push({
          from: lineFrom,
          to: lineFrom,
          deco: Decoration.line({
            class: r.active ? "cm-comment-block-line is-active" : "cm-comment-block-line",
            attributes: { "data-comment-thread": r.threadId },
          }),
        });
      }
    }
  }

  items.sort((a, b) => a.from - b.from || a.to - b.to);
  const b = new RangeSetBuilder<Decoration>();
  for (const it of items) {
    b.add(it.from, it.to, it.deco);
  }
  return b.finish();
});

const commentClickHandler = EditorView.domEventHandlers({
  click(event) {
    const target = event.target as HTMLElement | null;
    const mark = target?.closest<HTMLElement>(".cm-comment-highlight[data-comment-thread]");
    if (!mark) return false;
    const threadId = mark.dataset.commentThread;
    if (!threadId) return false;
    const rect = mark.getBoundingClientRect();
    window.dispatchEvent(
      new CustomEvent("jenni:comment-highlight-click", {
        detail: {
          threadId,
          rect: { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom },
        },
      }),
    );
    return false;
  },
});

export function commentHighlightsExtension(): Extension {
  return [commentHighlightsField, commentDecorations, commentClickHandler];
}
