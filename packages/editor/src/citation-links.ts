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

/** Matches NotebookLM-style bracket citations `[1]`, `[1..36]`, `[1, 2, 3]` AND legacy parenthetical citations `(배재한, 2015)` / `(문서명, p.1)`. */
const CITATION_RE = /\[\d+(?:\s*(?:\.\.|[-–,])\s*\d+)*\]|\([^()\n]{2,56}(?:,\s*(?:19|20)\d{2}[a-z]?(?:,\s*p\.?\s*\d+(?:[-–]\d+)?)?|(?:,|·)\s*p\.?\s*\d+)\)/g;

const PAGE_SIZE = 5;

function parseCitationNumbers(raw: string, fallbackNum: number): number[] {
  const bracket = raw.match(/^\[([\d\s.,\-–]+)\]$/);
  if (!bracket) return [fallbackNum];
  const nums: number[] = [];
  const seen = new Set<number>();
  for (const part of bracket[1].split(",")) {
    const p = part.trim();
    const range = p.match(/^(\d+)\s*(?:\.\.|[-–])\s*(\d+)$/);
    if (range) {
      const start = Math.max(1, Number(range[1]));
      const end = Math.min(Math.max(start, Number(range[2])), start + 99);
      for (let n = start; n <= end; n++) {
        if (!seen.has(n)) {
          seen.add(n);
          nums.push(n);
        }
      }
    } else if (/^\d+$/.test(p)) {
      const n = Number(p);
      if (n >= 1 && !seen.has(n)) {
        seen.add(n);
        nums.push(n);
      }
    }
  }
  return nums.length > 0 ? nums : [fallbackNum];
}

class NlmCitationGroupWidget extends WidgetType {
  constructor(
    readonly rawLabel: string,
    readonly numbers: number[],
  ) {
    super();
  }

  eq(other: NlmCitationGroupWidget): boolean {
    return (
      this.rawLabel === other.rawLabel &&
      this.numbers.length === other.numbers.length &&
      this.numbers.every((n, i) => n === other.numbers[i])
    );
  }

  toDOM(): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "cm-nlm-cite-group";
    wrap.dataset.citationLabel = this.rawLabel;
    let page = 0;
    const totalPages = Math.max(1, Math.ceil(this.numbers.length / PAGE_SIZE));

    const render = () => {
      wrap.innerHTML = "";
      const start = page * PAGE_SIZE;
      const slice = this.numbers.slice(start, start + PAGE_SIZE);

      if (totalPages > 1 && page > 0) {
        const prev = document.createElement("button");
        prev.type = "button";
        prev.className = "cm-nlm-cite-chip is-nav";
        prev.textContent = "‹";
        prev.title = "이전 출처 목록";
        prev.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        prev.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          page = Math.max(0, page - 1);
          render();
        });
        wrap.appendChild(prev);
      }

      for (const num of slice) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cm-nlm-cite-chip cm-jenni-citation";
        btn.dataset.citationLabel = this.rawLabel;
        btn.dataset.sourceIndex = String(num);
        btn.textContent = String(num);
        btn.draggable = true;
        btn.addEventListener("mouseenter", () => {
          window.dispatchEvent(
            new CustomEvent("jenni:editor-citation-hover-enter", {
              detail: { label: this.rawLabel, sourceIndex: num, el: btn },
            }),
          );
        });
        btn.addEventListener("mouseleave", () => {
          window.dispatchEvent(new CustomEvent("jenni:editor-citation-hover-leave"));
        });
        btn.addEventListener("mousedown", (e) => {
          e.stopPropagation();
        });
        btn.addEventListener("dragstart", (e) => {
          e.stopPropagation();
          if (!e.dataTransfer) return;
          const payload = {
            kind: "highlight",
            title: `출처 [${num}]`,
            excerpt: `각주 [${num}] (${this.rawLabel})`,
            insertText: `[${num}]`,
            sourceRef: `출처 [${num}]`,
          };
          e.dataTransfer.setData("application/x-just-demo-harvest-clip", JSON.stringify(payload));
          e.dataTransfer.setData("text/plain", `[${num}]`);
          e.dataTransfer.effectAllowed = "copy";
        });
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const rect = btn.getBoundingClientRect();
          window.dispatchEvent(
            new CustomEvent("jenni:editor-citation-click", {
              detail: {
                label: this.rawLabel,
                sourceIndex: num,
                rect: { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right },
              },
            }),
          );
        });
        wrap.appendChild(btn);
      }

      if (totalPages > 1 && page < totalPages - 1) {
        const next = document.createElement("button");
        next.type = "button";
        next.className = "cm-nlm-cite-chip is-nav";
        next.textContent = "›";
        next.title = `다음 출처 (${start + PAGE_SIZE + 1}~${this.numbers[this.numbers.length - 1]})`;
        next.addEventListener("mousedown", (e) => {
          e.preventDefault();
          e.stopPropagation();
        });
        next.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          page = Math.min(totalPages - 1, page + 1);
          render();
        });
        wrap.appendChild(next);
      }
    };

    render();
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildCitationDecos(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  let seqCounter = 0;
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.sliceDoc(from, to);
    CITATION_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CITATION_RE.exec(text)) !== null) {
      const start = from + m.index;
      const end = start + m[0].length;
      seqCounter++;
      const numbers = parseCitationNumbers(m[0], seqCounter);
      b.add(
        start,
        end,
        Decoration.replace({
          widget: new NlmCitationGroupWidget(m[0], numbers),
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
  mouseup() {
    return false;
  },
});

export function citationLinksExtension(): Extension {
  return [libraryHighlightField, citationMarkPlugin, libraryMatchDecos, citationEvents];
}
