import { EditorSelection, Prec, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, type DecorationSet, type ViewUpdate } from "@codemirror/view";

export interface GhostVariant {
  text: string;
  citation?: string;
  citationId?: string;
  sourceBadge?: string;
  sourceBadgeTitle?: string;
  sourceSlotId?: string;
  sourcePath?: string;
}

export interface GhostSuggestionData {
  /** Document offset where the inline ghost text appears. */
  pos: number;
  /** Unconfirmed AI suggestion text shown inline in gray. */
  text: string;
  /** Optional inline citation shown in blue at the end (e.g. "(Liu & Chen, 2025, p 4)."). */
  citation?: string;
  /** Optional citation ID for opening the citation detail popover on click. */
  citationId?: string;
  /** Collaborator cursor badge label (e.g. "Jenni AI"). */
  authorLabel?: string;
  /** Optional small provenance badge shown on the ghost action bar (e.g. "근거: Notes 1건"). */
  sourceBadge?: string;
  /** Tooltip preview text for the provenance badge. */
  sourceBadgeTitle?: string;
  /** Slot ID to open in Notes sidebar when clicking the provenance badge. */
  sourceSlotId?: string;
  /** Page path for opening the slot in Notes sidebar. */
  sourcePath?: string;
  /** Show "+ 메모로 방향 지정" button on the ghost action bar. */
  showMemoAction?: boolean;
  /** History of suggestion variants for Jenni-style < > comparison. */
  variants?: GhostVariant[];
  /** Currently displayed index within `variants`. */
  variantIndex?: number;
}

export const setGhostSuggestion = StateEffect.define<GhostSuggestionData | null>();

export const ghostSuggestionField = StateField.define<GhostSuggestionData | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setGhostSuggestion)) return e.value;
    }
    // Typing or editing the doc clears unconfirmed ghost text.
    if (tr.docChanged) return null;
    if (value && value.pos > tr.state.doc.length) return null;
    return value;
  },
});

/** Accept the active ghost suggestion and commit it into real black document text. */
export function acceptGhostSuggestion(view: EditorView): boolean {
  const g = view.state.field(ghostSuggestionField, false);
  if (!g) return false;
  const full = g.citation ? `${g.text} ${g.citation}` : g.text;
  const pos = Math.min(g.pos, view.state.doc.length);
  const prevChar = pos > 0 ? view.state.sliceDoc(pos - 1, pos) : "";
  const needsSpace = prevChar !== "" && !/[\s\n]/.test(prevChar);
  const insert = (needsSpace ? " " : "") + full;
  view.dispatch({
    changes: { from: pos, to: pos, insert },
    selection: EditorSelection.cursor(pos + insert.length),
    effects: setGhostSuggestion.of(null),
    userEvent: "input.complete",
  });
  view.focus();
  window.dispatchEvent(new CustomEvent("jenni:ghost-accepted", { detail: { text: full, citationId: g.citationId } }));
  return true;
}

/** Dismiss the active ghost suggestion. */
export function dismissGhostSuggestion(view: EditorView): boolean {
  const g = view.state.field(ghostSuggestionField, false);
  if (!g) return false;
  view.dispatch({ effects: setGhostSuggestion.of(null) });
  return true;
}

class GhostSuggestionWidget extends WidgetType {
  constructor(readonly data: GhostSuggestionData) {
    super();
  }

  eq(other: GhostSuggestionWidget) {
    return (
      this.data.pos === other.data.pos &&
      this.data.text === other.data.text &&
      this.data.citation === other.data.citation &&
      this.data.authorLabel === other.data.authorLabel &&
      this.data.sourceBadge === other.data.sourceBadge &&
      this.data.sourceSlotId === other.data.sourceSlotId &&
      this.data.showMemoAction === other.data.showMemoAction &&
      this.data.variantIndex === other.data.variantIndex &&
      (this.data.variants?.length ?? 0) === (other.data.variants?.length ?? 0)
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "cm-ghost-inline";
    wrap.setAttribute("contenteditable", "false");

    // Purple collaborator caret + "Jenni AI" tag
    const caret = document.createElement("span");
    caret.className = "cm-ghost-caret";
    const badge = document.createElement("span");
    badge.className = "cm-ghost-badge";
    badge.textContent = this.data.authorLabel ?? "AI 제안";
    caret.appendChild(badge);
    wrap.appendChild(caret);

    // Gray unconfirmed suggestion text flowing inline
    const textSpan = document.createElement("span");
    textSpan.className = "cm-ghost-text";
    textSpan.textContent = this.data.text;
    wrap.appendChild(textSpan);

    // Optional blue inline citation
    if (this.data.citation) {
      wrap.appendChild(document.createTextNode(" "));
      const citBtn = document.createElement("button");
      citBtn.type = "button";
      citBtn.className = "cm-ghost-citation";
      citBtn.textContent = this.data.citation;
      citBtn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      citBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const r = citBtn.getBoundingClientRect();
        window.dispatchEvent(
          new CustomEvent("jenni:open-citation", {
            detail: { id: this.data.citationId ?? "liu-chen-2025", rect: { top: r.bottom + 6, left: r.left } },
          }),
        );
      });
      wrap.appendChild(citBtn);
    }

    // Floating action bar directly beneath the inline ghost suggestion: [수락 →] [제안 다듬기] [👍] [👎]
    const barRow = document.createElement("span");
    barRow.className = "cm-ghost-bar-row";

    const bar = document.createElement("span");
    bar.className = "cm-ghost-bar";

    const acceptBtn = document.createElement("button");
    acceptBtn.type = "button";
    acceptBtn.className = "cm-ghost-accept";
    acceptBtn.innerHTML =
      '<span>수락</span><span class="cm-ghost-accept-key"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span>';
    acceptBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    acceptBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      acceptGhostSuggestion(view);
    });

    const refineBtn = document.createElement("button");
    refineBtn.type = "button";
    refineBtn.className = "cm-ghost-refine";
    refineBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3"/><path d="M18.36 5.64l-2.12 2.12"/><path d="M21 12h-3"/><path d="M18.36 18.36l-2.12-2.12"/><path d="M12 18v3"/><path d="M7.76 16.24l-2.12 2.12"/><path d="M6 12H3"/><path d="M7.76 7.76L5.64 5.64"/></svg><span>제안 다듬기</span>';
    refineBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    refineBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const barRect = barRow.getBoundingClientRect();
      const contentRect = view.contentDOM.getBoundingClientRect();
      const padL = parseFloat(window.getComputedStyle(view.contentDOM).paddingLeft) || 0;
      const padR = parseFloat(window.getComputedStyle(view.contentDOM).paddingRight) || 0;
      const left = Math.round(contentRect.left + padL);
      const width = Math.max(320, Math.round(contentRect.width - padL - padR));
      window.dispatchEvent(
        new CustomEvent("jenni:open-ghost-refine", {
          detail: {
            rect: { top: Math.round(barRect.top), left, width },
            currentText: this.data.text,
          },
        }),
      );
    });

    const divider = document.createElement("span");
    divider.className = "cm-ghost-divider";

    const thumbUp = document.createElement("button");
    thumbUp.type = "button";
    thumbUp.className = "cm-ghost-thumb";
    thumbUp.title = "좋아요";
    thumbUp.innerHTML =
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>';
    thumbUp.addEventListener("mousedown", (e) => e.preventDefault());
    thumbUp.addEventListener("click", (e) => {
      e.stopPropagation();
      thumbUp.classList.toggle("is-active");
      thumbDown.classList.remove("is-active");
    });

    const thumbDown = document.createElement("button");
    thumbDown.type = "button";
    thumbDown.className = "cm-ghost-thumb";
    thumbDown.title = "싫어요 (제안 숨기기)";
    thumbDown.innerHTML =
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/></svg>';
    thumbDown.addEventListener("mousedown", (e) => e.preventDefault());
    thumbDown.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissGhostSuggestion(view);
    });

    bar.append(acceptBtn, refineBtn);

    // Jenni-style < > version switcher when 2+ variants exist
    const variants = this.data.variants;
    const vIdx = this.data.variantIndex ?? 0;
    if (variants && variants.length > 1) {
      const navDivider = document.createElement("span");
      navDivider.className = "cm-ghost-divider";

      const navGroup = document.createElement("span");
      navGroup.className = "cm-ghost-nav-group";

      const switchVariant = (nextIdx: number) => {
        const clamped = Math.max(0, Math.min(variants.length - 1, nextIdx));
        const target = variants[clamped];
        if (!target) return;
        view.dispatch({
          effects: setGhostSuggestion.of({
            ...this.data,
            text: target.text,
            citation: target.citation,
            citationId: target.citationId,
            sourceBadge: target.sourceBadge,
            sourceBadgeTitle: target.sourceBadgeTitle,
            sourceSlotId: target.sourceSlotId,
            sourcePath: target.sourcePath,
            variantIndex: clamped,
          }),
        });
      };

      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "cm-ghost-nav-btn";
      prevBtn.disabled = vIdx <= 0;
      prevBtn.title = `이전 제안 (${vIdx}/${variants.length})`;
      prevBtn.innerHTML =
        '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
      prevBtn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      prevBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (vIdx > 0) switchVariant(vIdx - 1);
      });

      const countSpan = document.createElement("span");
      countSpan.className = "cm-ghost-nav-count";
      countSpan.textContent = `${vIdx + 1}/${variants.length}`;

      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "cm-ghost-nav-btn";
      nextBtn.disabled = vIdx >= variants.length - 1;
      nextBtn.title = `다음 제안 (${vIdx + 2}/${variants.length})`;
      nextBtn.innerHTML =
        '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';
      nextBtn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      nextBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (vIdx < variants.length - 1) switchVariant(vIdx + 1);
      });

      navGroup.append(prevBtn, countSpan, nextBtn);
      bar.append(navDivider, navGroup);
    }

    if (this.data.showMemoAction) {
      const memoBtn = document.createElement("button");
      memoBtn.type = "button";
      memoBtn.className = "cm-ghost-memo-btn";
      memoBtn.title = "이 줄에 메모를 적어 Notes에 저장하고 그 근거로 다시 이어쓰기";
      memoBtn.textContent = "+ 메모로 방향 지정";
      memoBtn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      memoBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pos = this.data.pos;
        const lineNo = view.state.doc.lineAt(Math.min(pos, view.state.doc.length)).number;
        dismissGhostSuggestion(view);
        window.dispatchEvent(new CustomEvent("jenni:open-slot-fill", { detail: { lineNo } }));
      });
      bar.appendChild(memoBtn);
    }

    bar.append(divider, thumbUp, thumbDown);
    barRow.appendChild(bar);

    // Quiet secondary provenance link beneath the bar (opens inline Context popover right here)
    if (this.data.sourceBadge) {
      const srcLink = document.createElement("button");
      srcLink.type = "button";
      srcLink.className = "cm-ghost-source-caption";
      srcLink.textContent = this.data.sourceBadge;
      srcLink.title = this.data.sourceBadgeTitle || "클릭해서 연결된 Context 인라인으로 열기";
      srcLink.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      srcLink.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.data.sourceSlotId) {
          window.dispatchEvent(
            new CustomEvent("jenni:open-inline-note", {
              detail: { slotId: this.data.sourceSlotId, path: this.data.sourcePath },
            }),
          );
        }
      });
      barRow.appendChild(srcLink);
    }

    wrap.appendChild(barRow);

    return wrap;
  }

  ignoreEvent() {
    return true;
  }
}

const ghostDecorations = EditorView.decorations.from(ghostSuggestionField, (data): DecorationSet => {
  if (!data) return Decoration.none;
  return Decoration.set([
    Decoration.widget({
      widget: new GhostSuggestionWidget(data),
      side: 1,
    }).range(data.pos),
  ]);
});

const ghostKeymap = Prec.highest(
  keymap.of([
    {
      key: "Tab",
      run: (view) => acceptGhostSuggestion(view),
    },
    {
      key: "Enter",
      run: (view) => {
        const g = view.state.field(ghostSuggestionField, false);
        if (!g) return false;
        return acceptGhostSuggestion(view);
      },
    },
    {
      key: "ArrowRight",
      run: (view) => {
        const g = view.state.field(ghostSuggestionField, false);
        if (!g) return false;
        const sel = view.state.selection.main;
        if (!sel.empty || sel.head !== g.pos) return false;
        return acceptGhostSuggestion(view);
      },
    },
    {
      key: "Escape",
      run: (view) => dismissGhostSuggestion(view),
    },
  ]),
);

const ghostSelectionWatcher = ViewPlugin.fromClass(
  class {
    update(u: ViewUpdate) {
      if (!u.selectionSet || u.docChanged) return;
      const g = u.state.field(ghostSuggestionField, false);
      if (!g) return;
      const head = u.state.selection.main.head;
      // Keep the suggestion while the cursor stays on the same line; dismiss if user clicks elsewhere.
      const ghostLine = u.state.doc.lineAt(Math.min(g.pos, u.state.doc.length)).number;
      const headLine = u.state.doc.lineAt(head).number;
      if (ghostLine !== headLine) {
        queueMicrotask(() => {
          u.view.dispatch({ effects: setGhostSuggestion.of(null) });
        });
      }
    }
  },
);

export function ghostSuggestExtension(): Extension {
  return [ghostSuggestionField, ghostDecorations, ghostKeymap, ghostSelectionWatcher];
}
