import { RangeSetBuilder, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";

export interface DiffSegment {
  kind: "equal" | "del" | "add";
  text: string;
}

export type DiffChunk =
  | { kind: "equal"; text: string }
  | { kind: "hunk"; id: number; del: string; add: string };

/** Word/whitespace-preserving LCS diff so only actually changed parts are marked red/green (Type.ai style). */
export function computeWordDiff(original: string, replacement: string): DiffSegment[] {
  const tokA = original.match(/\S+|\s+/g) ?? [];
  const tokB = replacement.match(/\S+|\s+/g) ?? [];
  const n = tokA.length;
  const m = tokB.length;
  if (n === 0 && m === 0) return [];
  if (n * m > 40000) {
    const fallback: DiffSegment[] = [];
    if (original) fallback.push({ kind: "del", text: original });
    if (replacement) fallback.push({ kind: "add", text: replacement });
    return fallback;
  }

  const W = m + 1;
  const dp = new Uint16Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (tokA[i] === tokB[j]) {
        dp[i * W + j] = dp[(i + 1) * W + (j + 1)] + 1;
      } else {
        dp[i * W + j] = Math.max(dp[(i + 1) * W + j], dp[i * W + (j + 1)]);
      }
    }
  }

  const raw: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (tokA[i] === tokB[j]) {
      raw.push({ kind: "equal", text: tokA[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * W + j] >= dp[i * W + (j + 1)]) {
      raw.push({ kind: "del", text: tokA[i] });
      i++;
    } else {
      raw.push({ kind: "add", text: tokB[j] });
      j++;
    }
  }
  while (i < n) raw.push({ kind: "del", text: tokA[i++] });
  while (j < m) raw.push({ kind: "add", text: tokB[j++] });

  const merged: DiffSegment[] = [];
  for (const seg of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === seg.kind) prev.text += seg.text;
    else merged.push({ ...seg });
  }
  return merged;
}

/** Group adjacent del/add segments into interactive per-hunk units for individual Accept (A) / Reject (R). */
export function computeDiffChunks(original: string, replacement: string): DiffChunk[] {
  const segs = computeWordDiff(original, replacement);
  const out: DiffChunk[] = [];
  let nextId = 0;
  let i = 0;
  while (i < segs.length) {
    const s = segs[i];
    if (s.kind === "equal") {
      out.push({ kind: "equal", text: s.text });
      i++;
      continue;
    }
    let del = "";
    let add = "";
    while (i < segs.length && segs[i].kind !== "equal") {
      if (segs[i].kind === "del") del += segs[i].text;
      else add += segs[i].text;
      i++;
    }
    out.push({ kind: "hunk", id: nextId++, del, add });
  }
  return out;
}

/** Resolve a single hunk (Accept keeps `add`, Reject restores `del`) and report if all hunks are now resolved. */
export function resolveDiffHunk(
  chunks: DiffChunk[],
  hunkId: number,
  action: "accept" | "reject",
): { original: string; replacement: string; done: boolean } {
  let nextOrig = "";
  let nextRepl = "";
  let remaining = 0;
  for (const ch of chunks) {
    if (ch.kind === "equal") {
      nextOrig += ch.text;
      nextRepl += ch.text;
    } else if (ch.id === hunkId) {
      const chosen = action === "accept" ? ch.add : ch.del;
      nextOrig += chosen;
      nextRepl += chosen;
    } else {
      nextOrig += ch.del;
      nextRepl += ch.add;
      remaining++;
    }
  }
  return { original: nextOrig, replacement: nextRepl, done: remaining === 0 };
}

const SVG_ACCEPT = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>`;
const SVG_SINGLE_CHECK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`;
const SVG_UNDO = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>`;
const SVG_REJECT = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
const SVG_EYE = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>`;
const SVG_EYE_OFF = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>`;
const SVG_CONTINUE = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 10 20 15 15 20"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/></svg>`;

let activeHunkPopoverCleanup: (() => void) | null = null;

function closeActiveHunkPopover() {
  activeHunkPopoverCleanup?.();
  activeHunkPopoverCleanup = null;
}

function openHunkPopover(
  anchorEl: HTMLElement,
  delText: string,
  onResolve: (action: "accept" | "reject") => void,
) {
  closeActiveHunkPopover();
  const rect = anchorEl.getBoundingClientRect();
  const pop = document.createElement("div");
  pop.className = "cm-diff-hunk-pop";
  const top = Math.min(window.innerHeight - 130, Math.max(12, rect.bottom + 6));
  const left = Math.min(window.innerWidth - 210, Math.max(12, rect.left));
  pop.style.top = `${Math.round(top)}px`;
  pop.style.left = `${Math.round(left)}px`;

  const mkRow = (svg: string, label: string, keyLabel: string, cls: string, action: "accept" | "reject") => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `cm-diff-hunk-row ${cls}`;
    btn.innerHTML = `<span class="cm-diff-hunk-row-left">${svg}<span>${label}</span></span><kbd class="cm-diff-hunk-kbd">${keyLabel}</kbd>`;
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeActiveHunkPopover();
      onResolve(action);
    });
    return btn;
  };

  pop.appendChild(mkRow(SVG_SINGLE_CHECK, "Accept", "A", "is-accept", "accept"));
  pop.appendChild(mkRow(SVG_UNDO, "Reject", "R", "is-reject", "reject"));

  if (delText.trim()) {
    const foot = document.createElement("div");
    foot.className = "cm-diff-hunk-orig";
    foot.textContent = delText.trim();
    pop.appendChild(foot);
  }

  document.body.appendChild(pop);
  anchorEl.classList.add("is-hunk-active");

  const onDown = (e: MouseEvent) => {
    const t = e.target as Node | null;
    if (t && (pop.contains(t) || anchorEl.contains(t))) return;
    closeActiveHunkPopover();
  };
  const onKey = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (k === "a") {
      e.preventDefault();
      e.stopPropagation();
      closeActiveHunkPopover();
      onResolve("accept");
    } else if (k === "r") {
      e.preventDefault();
      e.stopPropagation();
      closeActiveHunkPopover();
      onResolve("reject");
    } else if (e.key === "Escape") {
      e.preventDefault();
      closeActiveHunkPopover();
    }
  };
  document.addEventListener("mousedown", onDown, true);
  window.addEventListener("keydown", onKey, true);
  activeHunkPopoverCleanup = () => {
    anchorEl.classList.remove("is-hunk-active");
    pop.remove();
    document.removeEventListener("mousedown", onDown, true);
    window.removeEventListener("keydown", onKey, true);
  };
}

export interface InlineDiffData {
  from: number;
  to: number;
  original: string;
  replacement: string;
  /** When true (eye toggle), hides red deleted tokens so you can preview the clean final sentence */
  hideOriginal?: boolean;
  onAccept?: () => void;
  onReject?: () => void;
  /** Optional one-click switch from Diff (replace) to Ghost Text (continue after original) */
  onSwitchToContinue?: () => void;
}

export const setInlineDiff = StateEffect.define<InlineDiffData | null>();

export const inlineDiffField = StateField.define<InlineDiffData | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setInlineDiff)) {
        if (!e.value) closeActiveHunkPopover();
        return e.value;
      }
    }
    if (value && tr.docChanged) {
      closeActiveHunkPopover();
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

    const chunks = computeDiffChunks(this.data.original, this.data.replacement);
    const applyHunk = (hunkId: number, action: "accept" | "reject") => {
      const cur = view.state.field(inlineDiffField, false);
      if (!cur) return;
      const curChunks = computeDiffChunks(cur.original, cur.replacement);
      const res = resolveDiffHunk(curChunks, hunkId, action);
      if (res.done) {
        const from = Math.max(0, Math.min(cur.from, view.state.doc.length));
        const to = Math.max(from, Math.min(cur.to, view.state.doc.length));
        view.dispatch({
          changes: { from, to, insert: res.replacement },
          effects: setInlineDiff.of(null),
          selection: { anchor: from + res.replacement.length },
          scrollIntoView: true,
        });
        cur.onAccept?.();
      } else {
        view.dispatch({
          effects: setInlineDiff.of({ ...cur, original: res.original, replacement: res.replacement }),
        });
      }
    };

    for (const ch of chunks) {
      if (ch.kind === "equal") {
        const eq = document.createElement("span");
        eq.className = "cm-inline-diff-eq";
        eq.textContent = ch.text;
        wrap.appendChild(eq);
        continue;
      }
      const hunkEl = document.createElement("span");
      hunkEl.className = "cm-inline-diff-hunk";
      hunkEl.title = "클릭해 이 부분만 Accept (A) / Reject (R)";
      if (ch.del && !this.data.hideOriginal) {
        const del = document.createElement("span");
        del.className = "cm-inline-diff-del";
        del.textContent = ch.del;
        hunkEl.appendChild(del);
      }
      if (ch.add) {
        const add = document.createElement("span");
        add.className = "cm-inline-diff-add";
        add.textContent = ch.add;
        hunkEl.appendChild(add);
      }
      hunkEl.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openHunkPopover(hunkEl, ch.del, (action) => applyHunk(ch.id, action));
      });
      wrap.appendChild(hunkEl);
    }

    // Type.ai-style clean floating white icon-chip toolbar [ ✓✓ | ✕ | 👁 ] (+ optional →)
    const bar = document.createElement("span");
    bar.className = "cm-inline-diff-toolbar";

    const mkIconBtn = (svg: string, title: string, cls: string, onClick: () => void) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cm-inline-diff-btn ${cls}`;
      btn.title = title;
      btn.setAttribute("aria-label", title);
      btn.innerHTML = svg;
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeActiveHunkPopover();
        onClick();
      });
      return btn;
    };

    bar.appendChild(
      mkIconBtn(SVG_ACCEPT, "전체 수락 (본문에 반영)", "is-accept", () => {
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
      mkIconBtn(SVG_REJECT, "전체 취소 (원문 유지)", "is-reject", () => {
        const cur = view.state.field(inlineDiffField, false);
        view.dispatch({ effects: setInlineDiff.of(null) });
        cur?.onReject?.();
      }),
    );

    bar.appendChild(
      mkIconBtn(
        this.data.hideOriginal ? SVG_EYE_OFF : SVG_EYE,
        this.data.hideOriginal ? "원문 삭제 표시 같이 보기" : "결과 문장만 미리보기",
        this.data.hideOriginal ? "is-eye is-active" : "is-eye",
        () => {
          const cur = view.state.field(inlineDiffField, false);
          if (!cur) return;
          view.dispatch({
            effects: setInlineDiff.of({ ...cur, hideOriginal: !cur.hideOriginal }),
          });
        },
      ),
    );

    if (this.data.onSwitchToContinue) {
      bar.appendChild(
        mkIconBtn(SVG_CONTINUE, "원문을 유지하고 뒤에 이어쓰기로 전환", "is-switch", () => {
          const cur = view.state.field(inlineDiffField, false);
          view.dispatch({ effects: setInlineDiff.of(null) });
          cur?.onSwitchToContinue?.();
        }),
      );
    }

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

    // Use Decoration.mark + Decoration.widget (never Decoration.replace!) so CM6 Live Preview
    // marks (`**bold**`) and citation chip widgets (`[10]`) inside [from, to] never collide or blank the line!
    const startLine = tr.state.doc.lineAt(from);
    const endLine = tr.state.doc.lineAt(to);
    const coversFullLine = startLine.number === endLine.number && to === endLine.to;
    if (coversFullLine) {
      b.add(startLine.from, startLine.from, Decoration.line({ class: "cm-inline-diff-full-line" }));
    }
    if (to > from) {
      b.add(from, to, Decoration.mark({ class: "cm-inline-diff-hidden" }));
    }
    b.add(to, to, Decoration.widget({ widget: new InlineDiffWidget(data), side: 1 }));
    return b.finish();
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function inlineDiffExtension(): Extension {
  return [inlineDiffField, inlineDiffDecorations];
}
