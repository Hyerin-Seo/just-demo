import { RangeSetBuilder, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";

/** Highlight every occurrence of a Library item (citation label or filename) in the editor on hover. */
export const setLibraryHighlight = StateEffect.define<string | null>();

const libraryHighlightField = StateField.define<string | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setLibraryHighlight)) return e.value;
    }
    return value;
  },
});

/** Matches clean parenthetical academic citations such as `(배재한, 2015)` or `(Gorin 외, 2025, p 3)`. */
const CITATION_RE = /\([^()\n]{2,56},\s*(?:19|20)\d{2}[a-z]?(?:,\s*p\.?\s*\d+(?:[-–]\d+)?)?\)/g;

function buildCitationDecos(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.sliceDoc(from, to);
    CITATION_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CITATION_RE.exec(text)) !== null) {
      const start = from + m.index;
      const end = start + m[0].length;
      b.add(
        start,
        end,
        Decoration.mark({
          class: "cm-jenni-citation",
          attributes: { "data-citation-label": m[0] },
        }),
      );
    }
  }
  return b.finish();
}

const citationMarkPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildCitationDecos(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildCitationDecos(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const libraryMatchDecos = EditorView.decorations.compute([libraryHighlightField, "doc"], (state): DecorationSet => {
  const needle = state.field(libraryHighlightField);
  if (!needle || needle.length < 2) return Decoration.none;
  const text = state.doc.toString();
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const b = new RangeSetBuilder<Decoration>();
  let idx = 0;
  while ((idx = lowerText.indexOf(lowerNeedle, idx)) !== -1) {
    b.add(idx, idx + needle.length, Decoration.mark({ class: "cm-library-match" }));
    idx += needle.length;
  }
  return b.finish();
});

const citationEvents = EditorView.domEventHandlers({
  // mouseup, not click: focusing the line can redraw the citation under the pointer, and then no click fires.
  mouseup(event, view) {
    if (event.button !== 0) return false;
    // Ignore drag-selections
    if (!view.state.selection.main.empty) return false;

    const rawTarget = event.target;
    const targetEl = rawTarget instanceof Element ? rawTarget : rawTarget instanceof Node ? rawTarget.parentElement : null;
    const el = targetEl?.closest<HTMLElement>(".cm-jenni-citation[data-citation-label]");
    if (el?.dataset.citationLabel) {
      const rect = el.getBoundingClientRect();
      window.dispatchEvent(
        new CustomEvent("jenni:editor-citation-click", {
          detail: {
            label: el.dataset.citationLabel,
            rect: { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right },
          },
        }),
      );
      return false;
    }

    // Fallback: resolve by document coordinate in case CM6 re-rendered the mark DOM on mousedown
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos === null) return false;
    const line = view.state.doc.lineAt(pos);
    CITATION_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CITATION_RE.exec(line.text)) !== null) {
      const start = line.from + m.index;
      const end = start + m[0].length;
      if (pos >= start && pos <= end) {
        const c = view.coordsAtPos(start);
        if (c) {
          window.dispatchEvent(
            new CustomEvent("jenni:editor-citation-click", {
              detail: {
                label: m[0],
                rect: { top: c.top, left: c.left, bottom: c.bottom, right: c.right },
              },
            }),
          );
        }
        return false;
      }
    }
    return false;
  },
});

export function citationLinksExtension(): Extension {
  return [libraryHighlightField, citationMarkPlugin, libraryMatchDecos, citationEvents];
}
