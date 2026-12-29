import { RangeSetBuilder, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";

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

/** Matches NotebookLM-style bracket citations `[1]`, `[1..3]`, `[1, 2]` AND parenthetical citations `(배재한, 2015)` / `(문서명, p.1)`. */
const CITATION_RE = /\[\d+(?:\s*(?:\.\.|[-–,])\s*\d+)*\]|\([^()\n]{2,56}(?:,\s*(?:19|20)\d{2}[a-z]?(?:,\s*p\.?\s*\d+(?:[-–]\d+)?)?|(?:,|·)\s*p\.?\s*\d+)\)/g;

function formatCompactBadge(raw: string): string {
  const bracket = raw.match(/^\[([\d\s.,\-–]+)\]$/);
  if (bracket) {
    const compact = bracket[1].replace(/\s+/g, "");
    const parts = compact.split(",").filter(Boolean);
    if (parts.length > 2) return `${parts[0]}..${parts[parts.length - 1]}`;
    return compact;
  }
  return "1";
}

class NlmCitationBadgeWidget extends WidgetType {
  constructor(
    readonly rawLabel: string,
    readonly displayText: string,
  ) {
    super();
  }

  eq(other: NlmCitationBadgeWidget): boolean {
    return this.rawLabel === other.rawLabel && this.displayText === other.displayText;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-nlm-cite-badge cm-jenni-citation";
    span.dataset.citationLabel = this.rawLabel;
    span.title = this.rawLabel;
    span.textContent = this.displayText;
    return span;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

function buildCitationDecos(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const sel = view.state.selection.main;
  let seqCounter = 0;
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.sliceDoc(from, to);
    CITATION_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CITATION_RE.exec(text)) !== null) {
      const start = from + m.index;
      const end = start + m[0].length;
      seqCounter++;
      const cursorInside = sel.from <= end && sel.to >= start;
      if (cursorInside) {
        b.add(
          start,
          end,
          Decoration.mark({
            class: "cm-jenni-citation",
            attributes: { "data-citation-label": m[0] },
          }),
        );
      } else {
        const display = m[0].startsWith("[") ? formatCompactBadge(m[0]) : String(seqCounter);
        b.add(
          start,
          end,
          Decoration.replace({
            widget: new NlmCitationBadgeWidget(m[0], display),
          }),
        );
      }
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
      if (update.docChanged || update.viewportChanged || update.selectionSet) {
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
