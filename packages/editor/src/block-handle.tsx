import { startCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { EditorSelection, RangeSetBuilder, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { ReactNode } from "react";
import { notice, openMenu, type MenuItem } from "@just-demo/ui";
import {
  AtSign,
  Code,
  Copy,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Highlighter,
  List,
  ListOrdered,
  ListTodo,
  ListTree,
  MessageCircle,
  MessageSquarePlus,
  Quote,
  RefreshCw,
  ShieldCheck,
  StickyNote,
  Table,
  Trash2,
  Type,
  WandSparkles,
} from "lucide-react";
import {
  BLOCK_KIND_LABEL,
  blockAtLine,
  convertBlock,
  convertKindOf,
  deleteBlock,
  duplicateBlock,
  fencedRegions,
  insertBelow,
  isBlockHighlighted,
  moveBlock,
  toggleBlockHighlight,
  type ConvertKind,
  type MdBlock,
  type MoveResult,
} from "./blocks";

/*
 * Jenni's block handle: hover a block and three buttons show at its left —
 *   +    add a block below (opens the "/" menu there)
 *   ⋮⋮   drag to move the block (a list item moves with its children), click for block options
 *   ✨   AI edit of the block
 */

/* ---------- the highlighted block (while its menu is open or it is being dragged) ---------- */

const setSelectedBlock = StateEffect.define<{ from: number; to: number } | null>();

const selectedBlock = StateField.define<{ from: number; to: number } | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setSelectedBlock)) return e.value;
    if (value && tr.docChanged) return { from: tr.changes.mapPos(value.from, 1), to: tr.changes.mapPos(value.to, -1) };
    return value;
  },
});

const selectedLines = EditorView.decorations.compute([selectedBlock, "doc"], (state) => {
  const v = state.field(selectedBlock);
  if (!v || v.from > state.doc.length) return Decoration.none;
  const b = new RangeSetBuilder<Decoration>();
  const first = state.doc.lineAt(v.from).number;
  const last = state.doc.lineAt(Math.min(v.to, state.doc.length)).number;
  for (let n = first; n <= last; n++) {
    const cls = ["cm-block-selected", n === first && "is-first", n === last && "is-last"].filter(Boolean).join(" ");
    b.add(state.doc.line(n).from, state.doc.line(n).from, Decoration.line({ class: cls }));
  }
  return b.finish();
});

/* ---------- helpers ---------- */

const ICON = {
  plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
  grip: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/></svg>',
  comment:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/></svg>',
};

function button(cls: string, icon: string, label: string) {
  const b = document.createElement("div");
  b.className = `cm-block-handle-button ${cls}`;
  b.innerHTML = icon;
  b.setAttribute("aria-label", label);
  b.title = label;
  return b;
}

/** Doc range of a block (lines are 0-based in the block model). */
function rangeOf(view: EditorView, b: MdBlock) {
  const doc = view.state.doc;
  return { from: doc.line(b.from + 1).from, to: doc.line(b.to + 1).to };
}

/** Replace only the part of the doc that changed, so undo and folds stay put. */
function applyLines(view: EditorView, r: MoveResult, userEvent: string, select?: { lines: number }) {
  const old = view.state.doc.toString();
  const next = r.lines.join("\n");
  let p = 0;
  while (p < old.length && p < next.length && old[p] === next[p]) p++;
  let s = 0;
  while (s < old.length - p && s < next.length - p && old[old.length - 1 - s] === next[next.length - 1 - s]) s++;
  const lineStart = (n: number) => {
    let pos = 0;
    for (let i = 0; i < n && i < r.lines.length; i++) pos += r.lines[i].length + 1;
    return Math.min(pos, next.length);
  };
  const start = lineStart(r.at);
  const effects = select ? [setSelectedBlock.of({ from: start, to: lineStart(r.at + select.lines) - 1 })] : [];
  view.dispatch({
    changes: { from: p, to: old.length - s, insert: next.slice(p, next.length - s) },
    // The cursor goes to the end of the block's first line, off its Markdown marker.
    selection: EditorSelection.cursor(start + (r.lines[r.at]?.length ?? 0)),
    effects,
    userEvent,
    scrollIntoView: true,
  });
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/* ---------- the handle ---------- */

class BlockHandle {
  dom: HTMLElement;
  commentBtn: HTMLButtonElement;
  indicator: HTMLElement;
  area: HTMLElement;
  block: MdBlock | null = null;
  lines: string[];
  regions: MdBlock[];
  menuOpen = false;
  placeRaf: number | null = null;
  drag: {
    src: MdBlock;
    x: number;
    y: number;
    started: boolean;
    ghost?: HTMLElement;
    target?: { block: MdBlock; place: "before" | "after" } | null;
    raf?: number;
    pointerY?: number;
    pointerX?: number;
  } | null = null;

  constructor(readonly view: EditorView) {
    this.lines = view.state.doc.toJSON();
    this.regions = fencedRegions(this.lines);

    this.dom = document.createElement("div");
    this.dom.className = "cm-block-handle";
    this.dom.setAttribute("contenteditable", "false");
    const add = button("mod-add", ICON.plus, "클릭해 아래에 블록 추가");
    const grip = button("mod-drag", ICON.grip, "드래그해 옮기기 · 클릭해 블록 옵션");
    this.dom.append(add, grip);
    view.scrollDOM.appendChild(this.dom);

    // GitBook-style right-margin "Comment on block" trigger
    this.commentBtn = document.createElement("button");
    this.commentBtn.type = "button";
    this.commentBtn.className = "cm-block-comment-trigger";
    this.commentBtn.setAttribute("contenteditable", "false");
    this.commentBtn.setAttribute("aria-label", "Comment on block");
    this.commentBtn.title = "Comment on block";
    this.commentBtn.innerHTML = ICON.comment;
    view.scrollDOM.appendChild(this.commentBtn);

    this.indicator = document.createElement("div");
    this.indicator.className = "cm-block-drop-indicator";
    view.scrollDOM.appendChild(this.indicator);

    add.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    add.addEventListener("click", (e) => {
      e.stopPropagation();
      this.addBelow();
    });
    this.commentBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.commentBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.commentOnBlock();
    });
    grip.addEventListener("mousedown", (e) => this.gripDown(e));

    this.area = (view.dom.closest(".view-scroller") as HTMLElement) ?? view.dom;
    this.area.addEventListener("mousemove", this.onMove);
    this.area.addEventListener("mouseleave", this.onLeave);
    view.contentDOM.addEventListener("keydown", this.onKey);
  }

  schedulePlace(b: MdBlock) {
    if (this.placeRaf !== null) cancelAnimationFrame(this.placeRaf);
    this.placeRaf = requestAnimationFrame(() => {
      this.placeRaf = null;
      if (!this.drag && this.block && this.block.from === b.from && this.block.to === b.to) {
        this.place(this.block);
      }
    });
  }

  update(u: ViewUpdate) {
    if (u.docChanged) {
      this.lines = u.state.doc.toJSON();
      this.regions = fencedRegions(this.lines);
    }
    if (!this.drag && (u.selectionSet || u.docChanged)) {
      const n = u.state.doc.lineAt(u.state.selection.main.head).number - 1;
      const b = blockAtLine(this.lines, n, this.regions);
      if (b && b.kind !== "frontmatter") {
        this.block = b;
        this.schedulePlace(b);
        return;
      }
    }
    if (u.geometryChanged && this.block && !this.drag) this.schedulePlace(this.block);
  }

  destroy() {
    if (this.placeRaf !== null) cancelAnimationFrame(this.placeRaf);
    this.area.removeEventListener("mousemove", this.onMove);
    this.area.removeEventListener("mouseleave", this.onLeave);
    this.view.contentDOM.removeEventListener("keydown", this.onKey);
    this.endDrag(false);
    this.dom.remove();
    this.commentBtn.remove();
    this.indicator.remove();
  }

  onKey = () => {
    if (!this.menuOpen) this.hide();
  };

  onLeave = () => {
    if (!this.drag && !this.menuOpen) this.hide();
  };

  hide() {
    this.dom.classList.remove("is-visible");
    this.commentBtn.classList.remove("is-visible");
    this.block = null;
  }

  /** The block under a screen y, or null on a blank line / outside the text. */
  blockAtY(y: number): MdBlock | null {
    const view = this.view;
    const rect = view.contentDOM.getBoundingClientRect();
    if (y < rect.top || y > rect.bottom) return null;
    const lb = view.lineBlockAtHeight(y - view.documentTop);
    const n = view.state.doc.lineAt(lb.from).number - 1;
    const b = blockAtLine(this.lines, n, this.regions);
    return b && b.kind !== "frontmatter" ? b : null;
  }

  onMove = (e: MouseEvent) => {
    if (this.drag || this.menuOpen) return;
    if (this.dom.contains(e.target as Node) || this.commentBtn.contains(e.target as Node)) return;
    const b = this.blockAtY(e.clientY);
    if (!b) return this.hide();
    if (this.block && this.block.from === b.from && this.block.to === b.to && this.dom.classList.contains("is-visible")) return;
    this.block = b;
    this.place(b);
  };

  /** Where the block's text starts (after a list item's indent) and its first line's box. */
  firstLineBox(b: MdBlock) {
    const view = this.view;
    const line = view.state.doc.line(b.from + 1);
    const pos = line.from + (b.indent ? b.indent.length : 0);
    const c = view.coordsAtPos(pos, 1);
    const content = view.contentDOM.getBoundingClientRect();
    const lb = view.lineBlockAt(line.from);
    const top = view.documentTop + lb.top;
    if (c && c.bottom - c.top < lb.height + 1) return { left: b.indent ? c.left : content.left, top: c.top, bottom: c.bottom };
    // Rendered widgets (tables, embeds, frontmatter): use the line block box.
    return { left: content.left, top, bottom: top + Math.min(lb.height, 28) };
  }

  place(b: MdBlock) {
    if (b.from + 1 > this.view.state.doc.lines) return;
    let box: { left: number; top: number; bottom: number };
    try {
      box = this.firstLineBox(b);
    } catch {
      return;
    }
    const host = this.view.scrollDOM.getBoundingClientRect();
    const content = this.view.contentDOM.getBoundingClientRect();
    const scrollTop = this.view.scrollDOM.scrollTop;
    const scrollLeft = this.view.scrollDOM.scrollLeft;
    const w = this.dom.offsetWidth || 44;
    const h = this.dom.offsetHeight || 24;
    const gap = b.kind === "heading" ? 26 : 8; // headings keep room for their fold arrow
    const x = box.left - host.left + scrollLeft - w - gap;
    const y = (box.top + box.bottom) / 2 - host.top + scrollTop - h / 2;
    this.dom.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    this.dom.classList.add("is-visible");

    // Position GitBook-style "Comment on block" button cleanly inside the dedicated right gutter (aligned with slim comment pins)
    const padRight = parseFloat(getComputedStyle(this.view.contentDOM).paddingRight) || 0;
    const textRight = content.right - padRight;
    const rawCx = textRight - host.left + scrollLeft + 10;
    const maxCx = Math.max(8, this.view.scrollDOM.clientWidth + scrollLeft - 36);
    const cx = Math.min(rawCx, maxCx);
    const cy = (box.top + box.bottom) / 2 - host.top + scrollTop - 13;
    this.commentBtn.style.transform = `translate(${Math.round(cx)}px, ${Math.round(cy)}px)`;
    this.commentBtn.classList.add("is-visible");
  }

  /* ----- + : a new block below, with the "/" menu open ----- */
  addBelow() {
    const b = this.block;
    if (!b) return;
    const r = insertBelow(this.lines, b, "/");
    applyLines(this.view, r, "input.type");
    const line = this.view.state.doc.line(r.at + 1);
    this.view.dispatch({ selection: EditorSelection.cursor(line.to) });
    this.view.focus();
    startCompletion(this.view);
    this.hide();
  }

  /* ----- 💬+ : GitBook-style block comment ----- */
  commentOnBlock(b: MdBlock | null = this.block) {
    if (!b) return;
    const r = rangeOf(this.view, b);
    const text = this.view.state.sliceDoc(r.from, r.to).trim();
    const rect = this.commentBtn.getBoundingClientRect();
    window.dispatchEvent(
      new CustomEvent("jenni:open-comment-composer", {
        detail: {
          targetKind: "block",
          from: r.from,
          to: r.to,
          lineFrom: b.from + 1,
          lineTo: b.to + 1,
          quote: text,
          rect: { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom },
        },
      }),
    );
  }

  /* ----- ⋮⋮ : click = menu, drag = move ----- */
  gripDown(e: MouseEvent) {
    if (e.button !== 0 || !this.block) return;
    e.preventDefault();
    e.stopPropagation();
    this.drag = { src: this.block, x: e.clientX, y: e.clientY, started: false };
    window.addEventListener("mousemove", this.dragMove, true);
    window.addEventListener("mouseup", this.dragUp, true);
    window.addEventListener("keydown", this.dragKey, true);
  }

  dragKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && this.drag) {
      e.preventDefault();
      e.stopPropagation();
      this.endDrag(false);
    }
  };

  dragMove = (e: MouseEvent) => {
    const d = this.drag;
    if (!d) return;
    if (!d.started) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      d.started = true;
      this.dom.classList.remove("is-visible");
      this.view.dom.classList.add("is-dragging-block");
      this.view.dispatch({ effects: setSelectedBlock.of(rangeOf(this.view, d.src)) });
      const ghost = document.createElement("div");
      ghost.className = "cm-block-drag-ghost";
      const first = this.lines[d.src.from].trim();
      const more = d.src.to > d.src.from ? " …" : "";
      ghost.textContent = (first.length > 80 ? first.slice(0, 80) + "…" : first) + more;
      document.body.appendChild(ghost);
      d.ghost = ghost;
    }
    d.ghost!.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 6}px)`;
    d.pointerY = e.clientY;
    d.pointerX = e.clientX;
    this.updateTarget(e.clientX, e.clientY);
    this.autoScroll();
  };

  /** Pick the block and side to drop on, and draw the line there. */
  updateTarget(x: number, y: number) {
    const d = this.drag!;
    const view = this.view;
    const content = view.contentDOM.getBoundingClientRect();
    const cy = Math.min(Math.max(y, content.top + 1), content.bottom - 1);
    const lb = view.lineBlockAtHeight(cy - view.documentTop);
    let n = view.state.doc.lineAt(lb.from).number - 1;
    let t = blockAtLine(this.lines, n, this.regions);
    let place: "before" | "after" | null = null;
    if (!t || t.kind === "frontmatter") {
      // On a blank line: the next block below (before it), else the one above (after it).
      for (let k = n + 1; k < this.lines.length && !place; k++) {
        const b = blockAtLine(this.lines, k, this.regions);
        if (b && b.kind !== "frontmatter") (t = b), (place = "before");
      }
      for (let k = n - 1; k >= 0 && !place; k--) {
        const b = blockAtLine(this.lines, k, this.regions);
        if (b && b.kind !== "frontmatter") (t = b), (place = "after");
      }
    }
    if (!t) return this.showIndicator(null);
    const top = view.documentTop + view.lineBlockAt(view.state.doc.line(t.from + 1).from).top;
    const bottomBlock = view.lineBlockAt(view.state.doc.line(t.to + 1).to);
    const bottom = view.documentTop + bottomBlock.bottom;
    if (!place) place = y < (top + bottom) / 2 ? "before" : "after";
    // Below the last child of a list, the pointer's x picks the level: left of the child's
    // text means "after its parent" (as in Notion and outliners).
    while (place === "after" && t.indent) {
      const parent = this.parentItem(t);
      if (!parent || parent.to !== t.to) break;
      // Closer to the parent's left edge than to the child's: drop at the parent's level.
      if (x >= (this.firstLineBox(parent).left + this.firstLineBox(t).left) / 2) break;
      t = parent;
    }
    // Never inside the dragged node itself (after its own parent is fine: that is an outdent).
    const outdent = place === "after" && t.from < d.src.from && t.to >= d.src.to;
    if (!outdent) {
      if (t.from >= d.src.from && t.to <= d.src.to) return this.showIndicator(null);
      const ins = place === "before" ? t.from : t.to + 1;
      if (ins >= d.src.from && ins <= d.src.to + 1) return this.showIndicator(null);
    }
    d.target = { block: t, place };
    const host = view.scrollDOM.getBoundingClientRect();
    const box = this.firstLineBox(t);
    const lineY = (place === "before" ? top : bottom) - host.top;
    this.showIndicator({ x: box.left - host.left, y: lineY, width: content.right - box.left });
  }

  /** The list item a nested item sits under. */
  parentItem(t: MdBlock): MdBlock | null {
    const w = t.indent.replace(/\t/g, "    ").length;
    for (let k = t.from - 1; k >= 0; k--) {
      const l = this.lines[k];
      if (!l.trim()) continue;
      const lw = (/^\s*/.exec(l)![0]).replace(/\t/g, "    ").length;
      if (lw < w) {
        const b = blockAtLine(this.lines, k, this.regions);
        return b && b.to >= t.to ? b : null;
      }
    }
    return null;
  }

  showIndicator(at: { x: number; y: number; width: number } | null) {
    if (!at) {
      if (this.drag) this.drag.target = null;
      this.indicator.classList.remove("is-visible");
      return;
    }
    this.indicator.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y) - 1}px)`;
    this.indicator.style.width = `${Math.max(40, Math.round(at.width))}px`;
    this.indicator.classList.add("is-visible");
  }

  autoScroll() {
    const d = this.drag;
    if (!d || d.raf) return;
    const scroller = scrollParent(this.view.dom);
    if (!scroller) return;
    const step = () => {
      const dd = this.drag;
      if (!dd || dd.pointerY === undefined) return;
      const r = scroller.getBoundingClientRect();
      const edge = 48;
      let dy = 0;
      if (dd.pointerY < r.top + edge) dy = -Math.ceil((r.top + edge - dd.pointerY) / 4);
      else if (dd.pointerY > r.bottom - edge) dy = Math.ceil((dd.pointerY - (r.bottom - edge)) / 4);
      if (!dy) {
        dd.raf = undefined;
        return;
      }
      scroller.scrollTop += dy;
      this.updateTarget(dd.pointerX ?? 0, dd.pointerY);
      dd.raf = requestAnimationFrame(step);
    };
    d.raf = requestAnimationFrame(step);
  }

  dragUp = (e: MouseEvent) => {
    const d = this.drag;
    if (!d) return;
    e.stopPropagation();
    if (!d.started) {
      this.endDrag(false);
      this.openBlockMenu(d.src, e);
      return;
    }
    this.endDrag(true);
  };

  endDrag(apply: boolean) {
    const d = this.drag;
    window.removeEventListener("mousemove", this.dragMove, true);
    window.removeEventListener("mouseup", this.dragUp, true);
    window.removeEventListener("keydown", this.dragKey, true);
    if (!d) return;
    this.drag = null;
    if (d.raf) cancelAnimationFrame(d.raf);
    d.ghost?.remove();
    this.indicator.classList.remove("is-visible");
    this.view.dom.classList.remove("is-dragging-block");
    if (!d.started) return;
    const t = d.target;
    const r = apply && t ? moveBlock(this.lines, d.src, t.block, t.place) : null;
    if (r) {
      applyLines(this.view, r, "move.drop", { lines: d.src.to - d.src.from + 1 - countTrailingBlank(this.lines, d.src) });
      window.setTimeout(() => this.view.dispatch({ effects: setSelectedBlock.of(null) }), 700);
      this.view.focus();
    } else {
      this.view.dispatch({ effects: setSelectedBlock.of(null) });
    }
    this.hide();
  }

  /* ----- the block menu ----- */
  openBlockMenu(b: MdBlock, e: MouseEvent) {
    const view = this.view;
    view.dispatch({ effects: setSelectedBlock.of(rangeOf(view, b)) });
    this.menuOpen = true;
    const grip = this.dom.querySelector(".mod-drag") as HTMLElement;
    const r = grip?.getBoundingClientRect();
    const run = (fn: (lines: string[], b: MdBlock) => MoveResult | null, ev = "input") => () => {
      // Re-read the block: the doc may have changed while the menu was open.
      const fresh = blockAtLine(this.lines, b.from, this.regions);
      if (!fresh) return;
      const res = fn(this.lines, fresh);
      if (res) applyLines(view, res, ev);
      view.focus();
    };
    const current = convertKindOf(b);
    const conv = (title: string, kind: ConvertKind, icon: ReactNode): MenuItem => ({
      title,
      icon,
      checked: current === kind,
      onClick: run((l, fb) => (convertKindOf(fb) === kind ? null : convertBlock(l, fb, kind)), "input.convert"),
    });
    const br = rangeOf(this.view, b);
    const blockText = this.view.state.sliceDoc(br.from, br.to);
    const emitBlockAction = (action: string, label?: string) => () => {
      const endCoords = this.view.coordsAtPos(br.to) ?? this.view.coordsAtPos(br.from);
      const contentRect = this.view.contentDOM.getBoundingClientRect();
      const padL = parseFloat(window.getComputedStyle(this.view.contentDOM).paddingLeft) || 0;
      const padR = parseFloat(window.getComputedStyle(this.view.contentDOM).paddingRight) || 0;
      const rect = {
        top: Math.round((endCoords?.bottom ?? (r ? r.bottom : 240)) + 10),
        left: Math.round(contentRect.left + padL),
        width: Math.max(360, Math.round(contentRect.width - padL - padR)),
      };
      window.dispatchEvent(
        new CustomEvent("jenni:block-action", {
          detail: { action, label, text: blockText, from: br.from, to: br.to, rect },
        }),
      );
    };
    const canConvert = b.kind !== "hr" && b.kind !== "math";
    const highlighted = isBlockHighlighted(this.lines, b);
    const hasBodyText = Boolean(
      blockText.replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s*(?:\[.\]\s*)?/, "").trim(),
    );
    const items: MenuItem[] = [
      { heading: b.kind === "heading" ? `제목 ${b.level}` : BLOCK_KIND_LABEL[b.kind] },
      {
        title: "변환",
        icon: <RefreshCw />,
        disabled: !canConvert,
        submenu: [
          conv("텍스트", "paragraph", <Type />),
          conv("제목 1", "h1", <Heading1 />),
          conv("제목 2", "h2", <Heading2 />),
          conv("제목 3", "h3", <Heading3 />),
          conv("제목 4", "h4", <Heading4 />),
          conv("번호 목록", "ordered", <ListOrdered />),
          conv("글머리 기호 목록", "bullet", <List />),
          conv("할 일 목록", "task", <ListTodo />),
          conv("코드 블록", "code", <Code />),
          conv("표", "table", <Table />),
          conv("인용 블록", "quote", <Quote />),
        ],
      },
      {
        title: b.kind === "heading" ? "아웃라인에서 빼기" : "아웃라인에 추가",
        icon: <ListTree />,
        disabled: !canConvert,
        onClick: () => {
          const fresh = blockAtLine(this.lines, b.from, this.regions);
          if (!fresh) return;
          if (fresh.kind === "heading") {
            const res = convertBlock(this.lines, fresh, "paragraph");
            if (res) applyLines(view, res, "input.outline-remove");
            notice("아웃라인에서 제외했습니다");
            view.focus();
            return;
          }
          const firstLine = (this.lines[fresh.from] ?? "").trim();
          const isShortStandalone =
            fresh.from === fresh.to &&
            firstLine.length > 0 &&
            firstLine.length <= 40 &&
            !/[.!?。]$/.test(firstLine) &&
            !/^[-*+>\d]/.test(firstLine);
          if (isShortStandalone) {
            const res = convertBlock(this.lines, fresh, "h2");
            if (res) applyLines(view, res, "input.outline-add");
            notice("아웃라인 섹션으로 추가했습니다");
            view.focus();
            return;
          }
          // For longer paragraphs or lists, insert a `##` heading directly above the block
          const cleaned = firstLine
            .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "")
            .replace(/^\d+[.)]\s+/, "")
            .replace(/\*\*(.+?)\*\*/g, "$1")
            .replace(/\s+/g, " ")
            .trim();
          const title = cleaned.length > 24 ? `${cleaned.slice(0, 24).trim()}…` : cleaned || "새 섹션";
          const nextLines = [...this.lines];
          nextLines.splice(fresh.from, 0, `## ${title}`);
          applyLines(view, { lines: nextLines, at: fresh.from }, "input.outline-add");
          notice("아웃라인 섹션을 추가했습니다");
          view.focus();
        },
      },
      { title: "인용", icon: <AtSign />, onClick: emitBlockAction("cite") },
      {
        title: "강조",
        icon: <Highlighter />,
        disabled: b.kind === "code" || b.kind === "math" || b.kind === "table" || b.kind === "hr",
        submenu: [
          { title: "형광펜", checked: highlighted, onClick: highlighted ? undefined : run(toggleBlockHighlight) },
          { title: "강조 없음", checked: !highlighted, onClick: highlighted ? run(toggleBlockHighlight) : undefined },
        ],
      },
      { separator: true },
      { title: "AI 편집", icon: <WandSparkles />, onClick: emitBlockAction("ai-edit") },
      {
        title: "포스트잇",
        icon: <StickyNote />,
        onClick: () => {
          const line = this.view.state.doc.line(Math.max(1, Math.min(b.to + 1, this.view.state.doc.lines)));
          this.view.dispatch({ selection: EditorSelection.cursor(line.to) });
          window.dispatchEvent(new CustomEvent("jenni:open-slot-fill", { detail: { lineNo: line.number } }));
        },
      },
      { title: "코멘트 남기기", icon: <MessageSquarePlus />, onClick: () => this.commentOnBlock(b) },
      { title: "채팅에서 인용", icon: <MessageCircle />, onClick: emitBlockAction("ai-chat") },
      { title: "하이라이트", icon: <Highlighter />, onClick: emitBlockAction("highlight") },
      {
        title: "검토",
        icon: <ShieldCheck />,
        submenu: ["주장 신뢰도", "동료 심사", "출처 품질", "문체 톤", "교정"].map((t) => ({ title: t, onClick: emitBlockAction("review", t) })),
      },
      { separator: true },
      { title: "복제", icon: <Copy />, onClick: run(duplicateBlock, "input.duplicate") },
      { title: "삭제", icon: <Trash2 />, warning: true, onClick: run(deleteBlock, "delete.block") },
    ];
    openMenu({ x: r ? r.left : e.clientX, y: r ? r.bottom + 4 : e.clientY }, items, () => {
      this.menuOpen = false;
      view.dispatch({ effects: setSelectedBlock.of(null) });
      this.hide();
    });
  }
}

function countTrailingBlank(lines: string[], b: MdBlock) {
  let n = 0;
  for (let i = b.to; i > b.from && lines[i].trim() === ""; i--) n++;
  return n;
}

/** Block handles for Live Preview. */
export function blockHandles(): Extension {
  return [selectedBlock, selectedLines, ViewPlugin.fromClass(BlockHandle)];
}

/* ---------- "/" menu: turn the current line into a block (Jenni's slash menu, 블록 section) ---------- */

interface SlashItem {
  label: string;
  /** Small text glyph (T, H1..H4) OR SVG icon key matching Jenni's monochrome stroke icons. */
  glyph?: string;
  iconKey?: string;
  /** Text that replaces the line up to the cursor; ‸ marks where the cursor goes. */
  insert: string;
}

const SLASH_SVGS: Record<string, string> = {
  continue:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>',
  chat:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
  memo:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/></svg>',
  comment:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/></svg>',
  highlight:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>',
  bullet:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="3.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="3.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="3.5" cy="18" r="1" fill="currentColor" stroke="none"/></svg>',
  ordered:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>',
  todo:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m9 12 2 2 4-4"/></svg>',
  code:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="m10 9-3 3 3 3"/><path d="m14 9 3 3-3 3"/></svg>',
  table:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="4" x2="9" y2="20"/><line x1="15" y1="4" x2="15" y2="20"/></svg>',
  quote:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 11H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6c0 2.6-1.5 4.2-4 5"/><path d="M19 11h-4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v6c0 2.6-1.5 4.2-4 5"/></svg>',
  callout:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><circle cx="12" cy="16" r="0.8" fill="currentColor" stroke="none"/></svg>',
  math:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M15.5 8H9l4 4-4 4h6.5"/></svg>',
  hr:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
};

const SLASH_ITEMS: SlashItem[] = [
  { label: "텍스트", glyph: "T", insert: "‸" },
  { label: "제목 1", glyph: "H1", insert: "# ‸" },
  { label: "제목 2", glyph: "H2", insert: "## ‸" },
  { label: "제목 3", glyph: "H3", insert: "### ‸" },
  { label: "제목 4", glyph: "H4", insert: "#### ‸" },
  { label: "글머리 기호 목록", iconKey: "bullet", insert: "- ‸" },
  { label: "번호 목록", iconKey: "ordered", insert: "1. ‸" },
  { label: "할 일 목록", iconKey: "todo", insert: "- [ ] ‸" },
  { label: "코드 블록", iconKey: "code", insert: "```\n‸\n```" },
  { label: "표", iconKey: "table", insert: "| ‸ |  |\n| --- | --- |\n|  |  |" },
  { label: "인용 블록", iconKey: "quote", insert: "> ‸" },
  { label: "콜아웃", iconKey: "callout", insert: "> [!note]\n> ‸" },
  { label: "수식", iconKey: "math", insert: "$$\n‸\n$$" },
  { label: "구분선", iconKey: "hr", insert: "---\n‸" },
];

/** GitBook-style "/" at the start of a line OR after whitespace (inline / end-of-sentence). */
export function slashCompletion(ctx: CompletionContext): CompletionResult | null {
  const line = ctx.state.doc.lineAt(ctx.pos);
  const before = line.text.slice(0, ctx.pos - line.from);
  const lineStartMatch = /^(\s*)(?:(?:[-*+]|\d+[.)])(?: \[.\])?\s+|>\s?)?\/([^\s/]*)$/.exec(before);
  const inlineMatch = !lineStartMatch ? /(?:^|\s)\/([^\s/]*)$/.exec(before) : null;
  if (!lineStartMatch && !inlineMatch) return null;

  const isLineStart = Boolean(lineStartMatch);
  const indent = lineStartMatch ? lineStartMatch[1] : (/^(\s*)/.exec(line.text)?.[1] ?? "");
  const query = lineStartMatch ? lineStartMatch[2] : inlineMatch![1];
  const from = ctx.pos - query.length;

  const stripSlash = (view: EditorView, to: number) => {
    const slashStart = to - query.length - 1;
    view.dispatch({
      changes: { from: slashStart, to, insert: "" },
      selection: EditorSelection.cursor(slashStart),
      userEvent: "input.complete",
    });
    return slashStart;
  };

  const aiChatOption: Completion & { glyph?: string; iconKey?: string } = {
    label: "채팅에서 인용",
    detail: "Ctrl+L",
    type: "slash",
    iconKey: "chat",
    boost: SLASH_ITEMS.length + 25,
    section: "AI · 작성",
    apply: (view: EditorView, _c: Completion, _f: number, to: number) => {
      const pos = stripSlash(view, to);
      const curLine = view.state.doc.lineAt(pos).text.trim();
      window.requestAnimationFrame(() => {
        window.dispatchEvent(new CustomEvent("jenni:block-action", { detail: { action: "ai-chat", text: curLine } }));
      });
    },
  };

  const fillOption: Completion & { glyph?: string; iconKey?: string } = {
    label: "포스트잇",
    detail: "Alt+\\",
    type: "slash",
    iconKey: "memo",
    boost: SLASH_ITEMS.length + 30,
    section: "AI · 작성",
    apply: (view: EditorView, _c: Completion, _f: number, to: number) => {
      const slashStart = stripSlash(view, to);
      const lineNo = view.state.doc.lineAt(slashStart).number;
      window.requestAnimationFrame(() => {
        window.dispatchEvent(new CustomEvent("jenni:open-slot-fill", { detail: { lineNo } }));
      });
    },
  };

  const commentOption: Completion & { glyph?: string; iconKey?: string } = {
    label: "코멘트 남기기",
    detail: "Ctrl+Shift+M",
    type: "slash",
    iconKey: "comment",
    boost: SLASH_ITEMS.length + 15,
    section: "AI · 작성",
    apply: (view: EditorView, _c: Completion, _f: number, to: number) => {
      const pos = stripSlash(view, to);
      const ln = view.state.doc.lineAt(pos);
      const coords = view.coordsAtPos(pos);
      window.requestAnimationFrame(() => {
        window.dispatchEvent(
          new CustomEvent("jenni:open-comment", {
            detail: {
              targetKind: "block",
              quote: ln.text.trim() || `L${ln.number}`,
              lineFrom: ln.number,
              lineTo: ln.number,
              rect: coords ? { top: coords.bottom + 6, left: coords.left } : { top: 240, left: 420 },
            },
          }),
        );
      });
    },
  };

  const highlightOption: Completion & { glyph?: string; iconKey?: string } = {
    label: "하이라이트",
    detail: "H",
    type: "slash",
    iconKey: "highlight",
    boost: SLASH_ITEMS.length + 10,
    section: "AI · 작성",
    apply: (view: EditorView, _c: Completion, _f: number, to: number) => {
      const pos = stripSlash(view, to);
      const ln = view.state.doc.lineAt(pos);
      const coords = view.coordsAtPos(pos);
      window.requestAnimationFrame(() => {
        window.dispatchEvent(
          new CustomEvent("jenni:block-action", {
            detail: {
              action: "highlight",
              text: ln.text.trim() || `L${ln.number}`,
              from: ln.from,
              to: ln.to,
              rect: coords ? { top: coords.top, left: coords.left, bottom: coords.bottom } : { top: 240, left: 420 },
            },
          }),
        );
      });
    },
  };

  return {
    from,
    validFor: /^[^\s/]*$/,
    options: [
      aiChatOption,
      fillOption,
      commentOption,
      highlightOption,
      ...SLASH_ITEMS.map(
        (it, i): Completion & { glyph?: string; iconKey?: string } => ({
          label: it.label,
          type: "slash",
          glyph: it.glyph,
          iconKey: it.iconKey,
          boost: SLASH_ITEMS.length - i,
          section: "블록",
          apply: (view: EditorView, _c: Completion, _f: number, to: number) => {
            const text = it.insert
              .split("\n")
              .map((l) => indent + l)
              .join("\n");
            const at = text.indexOf("‸");
            const clean = text.replace("‸", "");
            if (isLineStart) {
              view.dispatch({
                changes: { from: line.from, to, insert: clean },
                selection: EditorSelection.cursor(line.from + at),
                userEvent: "input.complete",
              });
            } else {
              const slashStart = to - query.length - 1;
              const prefix = "\n";
              view.dispatch({
                changes: { from: slashStart, to, insert: prefix + clean },
                selection: EditorSelection.cursor(slashStart + prefix.length + at),
                userEvent: "input.complete",
              });
            }
          },
        }),
      ),
    ],
  };
}

/** Glyph cell for "/" menu rows (monochrome stroke SVG or typography glyph matching Jenni AI). */
export const slashGlyph = {
  position: 20,
  render(c: Completion): Node | null {
    if (c.type !== "slash") return null;
    const item = c as Completion & { glyph?: string; iconKey?: string };
    const el = document.createElement("span");
    el.className = "cm-slash-glyph";
    if (item.iconKey && SLASH_SVGS[item.iconKey]) {
      el.innerHTML = SLASH_SVGS[item.iconKey];
    } else {
      el.textContent = item.glyph ?? "";
    }
    return el;
  },
};
