import { RangeSetBuilder, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";

export interface InlineDiffData {
  from: number;
  to: number;
  original: string;
  replacement: string;
  /** When true (eye toggle), hides the red strikethrough original so you can preview the clean sentence */
  hideOriginal?: boolean;
  onAccept?: () => void;
  onReject?: () => void;
}

export const setInlineDiff = StateEffect.define<InlineDiffData | null>();

export const inlineDiffField = StateField.define<InlineDiffData | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setInlineDiff)) return e.value;
    }
    if (value && tr.docChanged) {
      return null;
    }
    return value;
  },
});

class InlineDiffWidget extends WidgetType {
  constructor(private readonly data: InlineDiffData) {
    super();
  }

  eq(other: InlineDiffWidget) {
    return (
      this.data.from === other.data.from &&
      this.data.to === other.data.to &&
      this.data.original === other.data.original &&
      this.data.replacement === other.data.replacement &&
      Boolean(this.data.hideOriginal) === Boolean(other.data.hideOriginal)
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "cm-inline-diff-wrap";

    const add = document.createElement("span");
    add.className = "cm-inline-diff-add";
    add.textContent = this.data.replacement;
    wrap.appendChild(add);

    const bar = document.createElement("span");
    bar.className = "cm-inline-diff-toolbar";

    const mkBtn = (label: string, title: string, cls: string, onClick: () => void) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cm-inline-diff-btn ${cls}`;
      btn.title = title;
      btn.textContent = label;
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      });
      return btn;
    };

    bar.appendChild(
      mkBtn("✓", "변경 수락 (본문에 반영)", "is-accept", () => {
        const cur = view.state.field(inlineDiffField, false);
        if (!cur) return;
        const from = Math.max(0, Math.min(cur.from, view.state.doc.length));
        const to = Math.max(from, Math.min(cur.to, view.state.doc.length));
        view.dispatch({
          changes: { from, to, insert: cur.replacement },
          effects: setInlineDiff.of(null),
          selection: { anchor: from + cur.replacement.length },
          scrollIntoView: true,
        });
        cur.onAccept?.();
      }),
    );

    bar.appendChild(
      mkBtn("✕", "변경 거절 (원문 유지)", "is-reject", () => {
        const cur = view.state.field(inlineDiffField, false);
        view.dispatch({ effects: setInlineDiff.of(null) });
        cur?.onReject?.();
      }),
    );

    bar.appendChild(
      mkBtn(
        this.data.hideOriginal ? "◎" : "◉",
        this.data.hideOriginal ? "원문 취소선 같이 보기" : "결과 문장만 깔끔하게 미리보기",
        "is-eye",
        () => {
          const cur = view.state.field(inlineDiffField, false);
          if (!cur) return;
          view.dispatch({
            effects: setInlineDiff.of({ ...cur, hideOriginal: !cur.hideOriginal }),
          });
        },
      ),
    );

    wrap.appendChild(bar);
    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

const inlineDiffDecorations = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(_decos, tr) {
    const data = tr.state.field(inlineDiffField, false);
    if (!data) return Decoration.none;
    const docLen = tr.state.doc.length;
    const from = Math.max(0, Math.min(data.from, docLen));
    const to = Math.max(from, Math.min(data.to, docLen));
    const b = new RangeSetBuilder<Decoration>();

    if (to > from) {
      b.add(
        from,
        to,
        Decoration.mark({
          class: data.hideOriginal ? "cm-inline-diff-hidden" : "cm-inline-diff-del",
        }),
      );
    }
    b.add(to, to, Decoration.widget({ widget: new InlineDiffWidget(data), side: 1 }));
    return b.finish();
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function inlineDiffExtension(): Extension {
  return [inlineDiffField, inlineDiffDecorations];
}
