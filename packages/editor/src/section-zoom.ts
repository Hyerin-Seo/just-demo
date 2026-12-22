import { Prec, RangeSetBuilder, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, WidgetType, gutterLineClass, type DecorationSet } from "@codemirror/view";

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

class HiddenZoomBlockWidget extends WidgetType {
  toDOM(): HTMLElement {
    const el = document.createElement("div");
    el.className = "cm-zoom-hidden";
    el.setAttribute("aria-hidden", "true");
    return el;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

const hiddenBlockDeco = Decoration.replace({
  widget: new HiddenZoomBlockWidget(),
  block: true,
});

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

/**
 * Use highest-priority `block: true` replace decorations for the ranges before & after
 * the zoomed section so ALL lines AND block widgets (Frontmatter Properties, Tables,
 * Mermaid diagrams, Embeds, Callouts) outside the zoomed section are completely hidden.
 */
const sectionZoomDecorations = Prec.highest(
  EditorView.decorations.compute([sectionZoomField, "doc"], (state): DecorationSet => {
    const z = state.field(sectionZoomField);
    if (!z) return Decoration.none;
    const doc = state.doc;
    const fromLine = Math.max(1, Math.min(z.fromLine, doc.lines));
    const toLine = Math.max(fromLine, Math.min(z.toLine, doc.lines));
    const b = new RangeSetBuilder<Decoration>();

    if (fromLine > 1) {
      const beforeEnd = doc.line(fromLine - 1).to;
      b.add(0, beforeEnd, hiddenBlockDeco);
    }
    if (toLine < doc.lines) {
      const afterStart = doc.line(toLine + 1).from;
      b.add(afterStart, doc.length, hiddenBlockDeco);
    }

    return b.finish();
  }),
);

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
