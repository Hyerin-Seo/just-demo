import { RangeSetBuilder, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, gutterLineClass, type DecorationSet } from "@codemirror/view";

export interface SectionZoomRange {
  /** 1-based start line (inclusive) */
  fromLine: number;
  /** 1-based end line (inclusive) */
  toLine: number;
}

export const setSectionZoom = StateEffect.define<SectionZoomRange | null>();

const hiddenGutterMarker = new (class extends GutterMarker {
  elementClass = "cm-zoom-hidden";
})();

const sectionZoomField = StateField.define<SectionZoomRange | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setSectionZoom)) return e.value;
    }
    if (!value || !tr.docChanged) return value;
    // Keep zoom bounds aligned as lines are inserted/deleted inside the zoomed section
    const prevDoc = tr.startState.doc;
    const nextDoc = tr.newDoc;
    const oldFromPos = prevDoc.line(Math.max(1, Math.min(value.fromLine, prevDoc.lines))).from;
    const oldToPos = prevDoc.line(Math.max(1, Math.min(value.toLine, prevDoc.lines))).to;
    const newFromPos = tr.changes.mapPos(oldFromPos, 1);
    const newToPos = tr.changes.mapPos(oldToPos, 1);
    return {
      fromLine: nextDoc.lineAt(Math.min(newFromPos, nextDoc.length)).number,
      toLine: nextDoc.lineAt(Math.min(newToPos, nextDoc.length)).number,
    };
  },
});

const sectionZoomDecorations = EditorView.decorations.compute([sectionZoomField, "doc"], (state): DecorationSet => {
  const z = state.field(sectionZoomField);
  if (!z) return Decoration.none;
  const doc = state.doc;
  const fromLine = Math.max(1, Math.min(z.fromLine, doc.lines));
  const toLine = Math.max(fromLine, Math.min(z.toLine, doc.lines));
  const b = new RangeSetBuilder<Decoration>();
  for (let ln = 1; ln <= doc.lines; ln++) {
    if (ln < fromLine || ln > toLine) {
      const pos = doc.line(ln).from;
      b.add(pos, pos, Decoration.line({ class: "cm-zoom-hidden" }));
    }
  }
  return b.finish();
});

// Hide fold gutter chevrons on zoomed-out lines so they never stack up at the top
const sectionZoomGutterHidden = gutterLineClass.compute([sectionZoomField, "doc"], (state) => {
  const z = state.field(sectionZoomField);
  if (!z) return RangeSetBuilder.prototype ? new RangeSetBuilder<GutterMarker>().finish() : undefined!;
  const doc = state.doc;
  const fromLine = Math.max(1, Math.min(z.fromLine, doc.lines));
  const toLine = Math.max(fromLine, Math.min(z.toLine, doc.lines));
  const b = new RangeSetBuilder<GutterMarker>();
  for (let ln = 1; ln <= doc.lines; ln++) {
    if (ln < fromLine || ln > toLine) {
      const pos = doc.line(ln).from;
      b.add(pos, pos, hiddenGutterMarker);
    }
  }
  return b.finish();
});

export function sectionZoomExtension(): Extension {
  return [sectionZoomField, sectionZoomDecorations, sectionZoomGutterHidden];
}
