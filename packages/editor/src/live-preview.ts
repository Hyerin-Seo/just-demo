import { syntaxTree } from "@codemirror/language";
import { EditorSelection, Facet, StateEffect, StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import type { SyntaxNode, SyntaxNodeRef } from "@lezer/common";
import { parseFrontMatter } from "@just-demo/vault";
import { calloutIcon, renderMarkdown, renderMath, renderProperties, type RenderContext } from "./render";
import { renderEmbedHtml, type EmbedData } from "./embeds";
import { mountEmbeds, type EmbedMounter } from "./embed-mount";
import type { Draggable } from "@just-demo/ui";
import { renderMermaid, renderMermaidIn } from "./mermaid";
import { parseWikiInner } from "./syntax";

/* ------------------------------------------------------------------ */
/* Host facet: how the editor talks to the vault / workspace           */
/* ------------------------------------------------------------------ */

export type { EmbedData };

export interface EditorHost {
  isResolved: (target: string) => boolean;
  getEmbed: (target: string) => EmbedData;
  openLink: (target: string, opts: { newTab: boolean }) => void;
  openTag?: (tag: string) => void;
  /**
   * Copy pasted/dropped files into the vault's attachment folder (Obsidian's importAttachments);
   * resolves to the link text of each new file.
   */
  importFiles?: (files: File[], opts?: { clipboard?: boolean }) => Promise<string[]>;
  /** Link texts for an in-app drag (`[[Note]]`, `![[pic.png]]`, `[[Note#Heading]]`). */
  linksForDraggable?: (d: Draggable) => string[];
  /** "Convert pasted HTML to Markdown" (Settings → Editor). Default on. */
  convertHtml?: () => boolean;
  /** Live parts of embeds (PDF viewer, outlines…). */
  mounter?: EmbedMounter;
  /** Vault search, for embedded search results. */
  search?: RenderContext["search"];
  /** Code block languages the host draws itself (shown as widgets, like ```query). */
  codeBlocks?: string[];
}

const noopHost: EditorHost = {
  isResolved: () => true,
  getEmbed: () => null,
  openLink: () => {},
};

export const editorHost = Facet.define<EditorHost, EditorHost>({
  combine: (values) => values[values.length - 1] ?? noopHost,
});

/** Dispatch this when link resolution may have changed (files created/renamed/deleted). */
export const refreshLivePreview = StateEffect.define<null>();

/* Obsidian reveals markup only in the focused editor (buildDeco: `hasFocus ? selection.ranges : []`). */
const setFocused = StateEffect.define<boolean>();
const focusField = StateField.define<boolean>({
  create: () => false,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setFocused)) return e.value;
    return v;
  },
});
const focusTracking = [focusField, EditorView.focusChangeEffect.of((_s, focusing) => setFocused.of(focusing))];

/* ------------------------------------------------------------------ */
/* Widgets                                                             */
/* ------------------------------------------------------------------ */

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const s = document.createElement("span");
    s.className = "list-bullet";
    s.textContent = "•";
    return s;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(o: CheckboxWidget) {
    return o.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("label");
    wrap.className = "task-list-label";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "task-list-item-checkbox";
    box.checked = this.checked;
    box.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(wrap);
      const line = view.state.doc.lineAt(pos);
      const m = /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/.exec(line.text);
      if (!m) return;
      const at = line.from + m[1].length + 1;
      view.dispatch({ changes: { from: at, to: at + 1, insert: m[2] === " " ? "x" : " " }, userEvent: "input.toggle" });
    });
    wrap.appendChild(box);
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const d = document.createElement("span");
    d.className = "cm-hr-widget";
    d.appendChild(document.createElement("hr"));
    return d;
  }
}

class CodeHeaderWidget extends WidgetType {
  constructor(readonly lang: string, readonly code: string) {
    super();
  }
  eq(o: CodeHeaderWidget) {
    return o.lang === this.lang && o.code === this.code;
  }
  toDOM() {
    const s = document.createElement("span");
    s.className = "code-block-flair";
    const lang = document.createElement("span");
    lang.className = "code-block-lang";
    lang.textContent = this.lang;
    const btn = document.createElement("button");
    btn.className = "code-block-copy";
    btn.textContent = "Copy";
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard?.writeText(this.code);
      btn.textContent = "Copied!";
      setTimeout(() => (btn.textContent = "Copy"), 1200);
    });
    s.append(lang, btn);
    return s;
  }
  ignoreEvent() {
    return true;
  }
}

/** Block widget that reveals its source when clicked (tables, properties, embeds). */
abstract class RevealWidget extends WidgetType {
  constructor(readonly revealPos: number) {
    super();
  }
  protected wire(view: EditorView, el: HTMLElement) {
    el.addEventListener("mousedown", (e) => {
      const t = e.target as HTMLElement;
      if (t.closest("a, .markdown-embed-link, input")) return;
      e.preventDefault();
      view.dispatch({ selection: EditorSelection.cursor(Math.min(this.revealPos, view.state.doc.length)), scrollIntoView: false });
      view.focus();
    });
  }
  ignoreEvent() {
    return true;
  }
}

class TableWidget extends RevealWidget {
  constructor(readonly source: string, pos: number, readonly host: EditorHost) {
    super(pos);
  }
  eq(o: TableWidget) {
    return o.source === this.source && o.revealPos === this.revealPos;
  }
  toDOM(view: EditorView) {
    const d = document.createElement("div");
    d.className = "cm-table-widget markdown-rendered";
    d.innerHTML = renderMarkdown(this.source, { isResolved: this.host.isResolved }, { frontmatter: false });
    this.wire(view, d);
    return d;
  }
}

class PropertiesWidget extends RevealWidget {
  constructor(readonly source: string, pos: number) {
    super(pos);
  }
  eq(o: PropertiesWidget) {
    return o.source === this.source;
  }
  toDOM(view: EditorView) {
    const d = document.createElement("div");
    d.className = "cm-properties-widget";
    const fm = parseFrontMatter(this.source);
    d.innerHTML = fm ? renderProperties(fm.data) : "";
    this.wire(view, d);
    return d;
  }
}

/** A cheap fingerprint of embed data (data: URLs can be megabytes). */
function embedKey(d: EmbedData): string {
  if (!d) return "null";
  const big = "src" in d ? `${d.src.length}:${d.src.slice(-48)}` : "text" in d ? d.text : "";
  return `${d.kind}|${d.title}|${"path" in d ? d.path : ""}|${big}`;
}

/** Embeds you interact with in place; Live Preview gives them an "Edit this block" button instead of revealing on click. */
const INTERACTIVE_EMBEDS = new Set(["pdf", "audio", "video", "custom", "markdown", "canvas"]);

class EmbedWidget extends RevealWidget {
  private readonly key: string;
  constructor(readonly inner: string, readonly data: EmbedData, pos: number, readonly host: EditorHost) {
    super(pos);
    this.key = embedKey(data);
  }
  eq(o: EmbedWidget) {
    return o.inner === this.inner && o.key === this.key && o.revealPos === this.revealPos;
  }
  toDOM(view: EditorView) {
    const host = this.host;
    const wrap = document.createElement("span");
    wrap.innerHTML = renderEmbedHtml(this.inner, this.data, {
      renderNote: (text) => renderMarkdown(text, { isResolved: host.isResolved, getEmbed: host.getEmbed, search: host.search, depth: 1 }, { frontmatter: false }),
    });
    const d = (wrap.firstElementChild as HTMLElement | null) ?? wrap;
    d.classList.add("cm-embed-block");
    d.querySelector(".markdown-embed-content")?.classList.add("markdown-rendered");
    const link = d.querySelector(".markdown-embed-link");
    if (link) {
      link.setAttribute("data-link", link.getAttribute("data-href") ?? "");
      link.classList.add("is-live");
    }
    if (this.data && INTERACTIVE_EMBEDS.has(this.data.kind)) d.appendChild(editBlockButton(view, () => this.revealPos - 2));
    else this.wire(view, d);
    // Mount after the widget is attached so viewers can measure themselves.
    queueMicrotask(() => {
      const dispose = mountEmbeds(d, host.mounter ?? {});
      disposers.set(d, dispose);
      view.requestMeasure();
    });
    return d;
  }
  destroy(dom: HTMLElement) {
    disposers.get(dom)?.();
    disposers.delete(dom);
  }
}
const disposers = new WeakMap<HTMLElement, () => void>();

function editBlockButton(view: EditorView, pos: () => number): HTMLElement {
  const edit = document.createElement("div");
  edit.className = "edit-block-button";
  edit.setAttribute("aria-label", "Edit this block");
  edit.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 16 4-4-4-4"/><path d="m6 8-4 4 4 4"/><path d="m14.5 4-5 16"/></svg>`;
  edit.addEventListener("mousedown", (e) => {
    e.preventDefault();
    view.dispatch({ selection: EditorSelection.cursor(Math.min(pos(), view.state.doc.length)) });
    view.focus();
  });
  return edit;
}

/** ```query results and host-drawn code blocks in Live Preview, with "Edit this block". */
class CodeBlockWidget extends RevealWidget {
  constructor(readonly lang: string, readonly source: string, pos: number, readonly host: EditorHost) {
    super(pos);
  }
  eq(o: CodeBlockWidget) {
    return o.lang === this.lang && o.source === this.source && o.revealPos === this.revealPos;
  }
  toDOM(view: EditorView) {
    const host = this.host;
    const d = document.createElement("div");
    d.className = `cm-embed-block cm-lang-${this.lang} markdown-rendered`;
    d.innerHTML = renderMarkdown("```" + this.lang + "\n" + this.source + "\n```", { isResolved: host.isResolved, getEmbed: host.getEmbed, search: host.search, codeBlocks: host.codeBlocks }, { frontmatter: false });
    d.appendChild(editBlockButton(view, () => this.revealPos));
    d.addEventListener("click", (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>("[data-href]");
      if (!a) return;
      e.preventDefault();
      host.openLink(a.dataset.href!, { newTab: e.ctrlKey || e.metaKey });
    });
    queueMicrotask(() => {
      disposers.set(d, mountEmbeds(d, host.mounter ?? {}));
      view.requestMeasure();
    });
    return d;
  }
  destroy(dom: HTMLElement) {
    disposers.get(dom)?.();
    disposers.delete(dom);
  }
  ignoreEvent() {
    return true;
  }
}

class ImageWidget extends WidgetType {
  constructor(readonly src: string, readonly alt: string) {
    super();
  }
  eq(o: ImageWidget) {
    return o.src === this.src && o.alt === this.alt;
  }
  toDOM() {
    const img = document.createElement("img");
    img.className = "cm-image-widget";
    img.src = this.src;
    // ![250](url), ![250x100](url), ![alt|250](url)
    const m = /^(?:(.*)\|)?(\d+)(?:x(\d+))?$/.exec(this.alt);
    img.alt = m ? (m[1] ?? "") : this.alt;
    if (m) {
      img.width = Number(m[2]);
      if (m[3]) img.height = Number(m[3]);
    }
    return img;
  }
}

class MathWidget extends RevealWidget {
  constructor(readonly tex: string, readonly display: boolean, pos: number) {
    super(pos);
  }
  eq(o: MathWidget) {
    return o.tex === this.tex && o.display === this.display && o.revealPos === this.revealPos;
  }
  toDOM(view: EditorView) {
    const d = document.createElement(this.display ? "div" : "span");
    d.className = `math ${this.display ? "math-block cm-math-block" : "math-inline"}`;
    d.innerHTML = renderMath(this.tex, this.display);
    this.wire(view, d);
    return d;
  }
}

class MermaidWidget extends RevealWidget {
  constructor(readonly source: string, pos: number) {
    super(pos);
  }
  eq(o: MermaidWidget) {
    return o.source === this.source;
  }
  toDOM(view: EditorView) {
    const d = document.createElement("div");
    d.className = "mermaid-block cm-mermaid-widget is-loading";
    void renderMermaid(this.source).then((svg) => {
      d.classList.remove("is-loading");
      d.innerHTML = svg;
      view.requestMeasure();
    });
    this.wire(view, d);
    return d;
  }
}

class CalloutTitleWidget extends WidgetType {
  constructor(readonly type: string, readonly showLabel: boolean) {
    super();
  }
  eq(o: CalloutTitleWidget) {
    return o.type === this.type && o.showLabel === this.showLabel;
  }
  toDOM() {
    const s = document.createElement("span");
    s.className = "callout-icon-inline";
    s.textContent = calloutIcon(this.type) + (this.showLabel ? " " + this.type.charAt(0).toUpperCase() + this.type.slice(1) : " ");
    return s;
  }
}

/* ------------------------------------------------------------------ */
/* Decoration builder                                                  */
/* ------------------------------------------------------------------ */

const hidden = Decoration.replace({});
const line = (cls: string, attrs?: Record<string, string>) => Decoration.line({ class: cls, attributes: attrs });
const mark = (cls: string, attrs?: Record<string, string>) => Decoration.mark({ class: cls, attributes: attrs });

export function frontMatterLines(state: EditorState): { from: number; to: number } | null {
  const doc = state.doc;
  if (doc.lines < 2 || doc.line(1).text !== "---") return null;
  for (let n = 2; n <= doc.lines; n++) {
    const t = doc.line(n).text;
    if (t === "---" || t === "...") return { from: 0, to: doc.line(n).to };
  }
  return null;
}

function buildDecorations(state: EditorState): DecorationSet {
  const host = state.facet(editorHost);
  const doc = state.doc;
  const out: Range<Decoration>[] = [];
  // Without focus tracking installed (tests, static rendering) the selection always counts.
  const sel = state.field(focusField, false) === false ? [] : state.selection.ranges;
  const touches = (from: number, to: number) => sel.some((r) => r.from <= to && r.to >= from);
  const lineTouched = (pos: number) => {
    const l = doc.lineAt(pos);
    return touches(l.from, l.to);
  };

  const fm = frontMatterLines(state);
  if (fm) {
    if (!touches(fm.from, fm.to)) {
      out.push(Decoration.replace({ widget: new PropertiesWidget(doc.sliceString(fm.from, fm.to) + "\n", 4), block: true }).range(fm.from, fm.to));
    } else {
      for (let n = 1; n <= doc.lineAt(fm.to).number; n++) out.push(line("cm-frontmatter-line").range(doc.line(n).from));
    }
  }
  const fmEnd = fm ? fm.to : -1;

  syntaxTree(state).iterate({
    enter: (node: SyntaxNodeRef) => {
      if (node.from <= fmEnd) return node.to > fmEnd ? undefined : false;
      const name = node.name;

      if (/^ATXHeading(\d)$/.test(name)) {
        const level = name.slice(-1);
        out.push(line(`HyperMD-header HyperMD-header-${level}`).range(doc.lineAt(node.from).from));
        const markNode = node.node.getChild("HeaderMark");
        if (markNode && markNode.from === doc.lineAt(node.from).from && !lineTouched(node.from)) {
          const end = Math.min(markNode.to + 1, doc.lineAt(node.from).to);
          out.push(hidden.range(markNode.from, end));
        }
        return;
      }
      if (/^SetextHeading(\d)$/.test(name)) {
        out.push(line(`HyperMD-header HyperMD-header-${name.slice(-1)}`).range(doc.lineAt(node.from).from));
        return;
      }

      switch (name) {
        case "Emphasis":
        case "StrongEmphasis":
        case "Strikethrough": {
          if (touches(node.from, node.to)) return;
          const markName = name === "Strikethrough" ? "StrikethroughMark" : "EmphasisMark";
          for (const m of node.node.getChildren(markName)) out.push(hidden.range(m.from, m.to));
          return;
        }
        case "Highlight": {
          const marks = node.node.getChildren("HighlightMark");
          if (marks.length === 2) {
            out.push(mark("cm-highlight").range(marks[0].to, marks[1].from));
            if (!touches(node.from, node.to)) for (const m of marks) out.push(hidden.range(m.from, m.to));
          }
          return false;
        }
        case "InlineCode": {
          const marks = node.node.getChildren("CodeMark");
          if (marks.length === 2 && marks[1].from > marks[0].to) {
            out.push(mark("cm-inline-code").range(marks[0].to, marks[1].from));
            if (!touches(node.from, node.to)) for (const m of marks) out.push(hidden.range(m.from, m.to));
          }
          return false;
        }
        case "Comment":
          out.push(mark("cm-comment").range(node.from, node.to));
          return false;
        case "Hashtag": {
          const tag = doc.sliceString(node.from + 1, node.to);
          out.push(mark("cm-hashtag is-live", { "data-tag": tag }).range(node.from, node.to));
          return false;
        }
        case "WikiLink": {
          const inner = doc.sliceString(node.from + 2, node.to - 2);
          const p = parseWikiInner(inner);
          const resolved = !p.target || host.isResolved(p.target);
          const live = !touches(node.from, node.to);
          const cls = `cm-hmd-internal-link${resolved ? "" : " is-unresolved"}${live ? " is-live" : ""}`;
          const attrs = { "data-link": p.target + p.subpath };
          if (live) {
            const showFrom = node.from + 2 + p.displayFrom;
            out.push(hidden.range(node.from, showFrom));
            if (node.to - 2 > showFrom) out.push(mark(cls, attrs).range(showFrom, node.to - 2));
            out.push(hidden.range(node.to - 2, node.to));
          } else {
            out.push(mark("cm-formatting-link").range(node.from, node.from + 2));
            out.push(mark(cls, attrs).range(node.from + 2, node.to - 2));
            out.push(mark("cm-formatting-link").range(node.to - 2, node.to));
          }
          return false;
        }
        case "Embed": {
          const inner = doc.sliceString(node.from + 3, node.to - 2);
          const { target } = parseWikiInner(inner);
          if (!touches(node.from, node.to)) {
            out.push(Decoration.replace({ widget: new EmbedWidget(inner, host.getEmbed(target), node.to, host) }).range(node.from, node.to));
          } else out.push(mark("cm-hmd-internal-link cm-embed-source").range(node.from, node.to));
          return false;
        }
        case "Link": {
          const marks = node.node.getChildren("LinkMark");
          const url = node.node.getChild("URL");
          if (marks.length >= 2 && marks[1].from >= marks[0].to) {
            const href = url ? doc.sliceString(url.from, url.to) : "";
            const external = /^[a-z][a-z0-9+.-]*:/i.test(href);
            const live = !touches(node.from, node.to) && marks.length >= 4;
            const cls = (external ? "cm-link external-link" : "cm-hmd-internal-link") + (live ? " is-live" : "");
            const attrs: Record<string, string> = external ? { "data-href": href } : { "data-link": safeDecode(href) };
            if (live) {
              out.push(hidden.range(node.from, marks[0].to));
              if (marks[1].from > marks[0].to) out.push(mark(cls, attrs).range(marks[0].to, marks[1].from));
              out.push(hidden.range(marks[1].from, node.to));
            } else if (marks[1].from > marks[0].to) out.push(mark(cls, attrs).range(marks[0].to, marks[1].from));
          }
          return false;
        }
        case "Image": {
          const url = node.node.getChild("URL");
          const marks = node.node.getChildren("LinkMark");
          if (url && !touches(node.from, node.to)) {
            const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : "";
            out.push(Decoration.replace({ widget: new ImageWidget(doc.sliceString(url.from, url.to), alt) }).range(node.from, node.to));
          }
          return false;
        }
        case "URL": {
          const parent = node.node.parent?.name;
          if (parent === "Link" || parent === "Image") return;
          const href = doc.sliceString(node.from, node.to);
          out.push(mark("cm-url external-link is-live", { "data-href": href }).range(node.from, node.to));
          return;
        }
        case "HorizontalRule":
          if (!lineTouched(node.from)) out.push(Decoration.replace({ widget: new HrWidget() }).range(node.from, node.to));
          return false;
        case "ListItem": {
          const markNode = node.node.getChild("ListMark");
          if (!markNode) return;
          const isBullet = node.node.parent?.name === "BulletList";
          const task = node.node.getChild("Task");
          const taskMarker = task?.getChild("TaskMarker");
          const lineFrom = doc.lineAt(node.from).from;
          if (taskMarker) {
            const checked = /x/i.test(doc.sliceString(taskMarker.from, taskMarker.to));
            out.push(line(`HyperMD-task-line${checked ? " is-checked" : ""}`, { "data-task": checked ? "x" : " " }).range(lineFrom));
            const end = Math.min(taskMarker.to + 1, doc.lineAt(taskMarker.from).to);
            if (!touches(markNode.from, taskMarker.to))
              out.push(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(isBullet ? markNode.from : taskMarker.from, end));
          } else if (isBullet) {
            const end = Math.min(markNode.to + 1, doc.lineAt(markNode.from).to);
            if (!touches(markNode.from, markNode.to)) out.push(Decoration.replace({ widget: new BulletWidget() }).range(markNode.from, end));
          } else {
            out.push(mark("cm-formatting-list-ol").range(markNode.from, markNode.to));
          }
          out.push(line("HyperMD-list-line").range(lineFrom));
          return;
        }
        case "Blockquote": {
          const first = doc.lineAt(node.from);
          const callout = /^\s*>\s*\[!([\w-]+)\]([+-]?)(\s*)(.*)$/.exec(first.text);
          const blockTouched = touches(node.from, node.to);
          const lastLine = doc.lineAt(node.to).number;
          for (let n = first.number; n <= lastLine; n++) {
            const l = doc.line(n);
            if (!/^\s*>/.test(l.text)) continue;
            const cls = callout
              ? `HyperMD-quote cm-callout-line${n === first.number ? " cm-callout-title-line" : ""}${n === lastLine ? " cm-callout-last" : ""}`
              : "HyperMD-quote";
            out.push(line(cls, callout ? { "data-callout": callout[1].toLowerCase() } : undefined).range(l.from));
          }
          if (callout && !blockTouched) {
            const start = first.text.indexOf("[!");
            const close = first.text.indexOf("]", start);
            const end = first.from + close + 1 + callout[2].length + callout[3].length;
            out.push(Decoration.replace({ widget: new CalloutTitleWidget(callout[1].toLowerCase(), !callout[4]) }).range(first.from + start, end));
          }
          return;
        }
        case "QuoteMark": {
          if (lineTouched(node.from)) {
            out.push(mark("cm-formatting-quote").range(node.from, node.to));
            return;
          }
          const l = doc.lineAt(node.from);
          const end = doc.sliceString(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
          out.push(hidden.range(node.from, Math.min(end, l.to)));
          return;
        }
        case "FencedCode": {
          const firstLine = doc.lineAt(node.from);
          const lastLine = doc.lineAt(node.to);
          const marks = node.node.getChildren("CodeMark");
          const closed = marks.length >= 2 && doc.lineAt(marks[marks.length - 1].from).number === lastLine.number && lastLine.number > firstLine.number;
          const infoNode = node.node.getChild("CodeInfo");
          const blockLang = infoNode ? doc.sliceString(infoNode.from, infoNode.to).trim() : "";
          const host = state.facet(editorHost);
          const rendered = blockLang === "query" || !!host.codeBlocks?.includes(blockLang);
          if (closed && (blockLang === "mermaid" || blockLang === "math" || rendered) && !touches(firstLine.from, lastLine.to)) {
            const textNode = node.node.getChild("CodeText");
            const src = textNode ? doc.sliceString(textNode.from, textNode.to) : "";
            const widget = rendered
              ? new CodeBlockWidget(blockLang, src, firstLine.to, host)
              : blockLang === "mermaid"
                ? new MermaidWidget(src, firstLine.to)
                : new MathWidget(src, true, firstLine.to);
            out.push(Decoration.replace({ widget, block: true }).range(firstLine.from, lastLine.to));
            return false;
          }
          for (let n = firstLine.number; n <= lastLine.number; n++) {
            const cls =
              "HyperMD-codeblock HyperMD-codeblock-bg" +
              (n === firstLine.number ? " HyperMD-codeblock-begin" : "") +
              (n === lastLine.number && closed ? " HyperMD-codeblock-end" : "");
            out.push(line(cls).range(doc.line(n).from));
          }
          if (!touches(node.from, node.to) && closed) {
            const info = node.node.getChild("CodeInfo");
            const lang = info ? doc.sliceString(info.from, info.to) : "";
            const codeText = node.node.getChild("CodeText");
            const code = codeText ? doc.sliceString(codeText.from, codeText.to) : "";
            if (firstLine.to > firstLine.from)
              out.push(Decoration.replace({ widget: new CodeHeaderWidget(lang, code) }).range(firstLine.from, firstLine.to));
            if (lastLine.to > lastLine.from) out.push(hidden.range(lastLine.from, lastLine.to));
          }
          return;
        }
        case "Table": {
          const from = doc.lineAt(node.from).from;
          const to = doc.lineAt(node.to).to;
          if (!touches(from, to)) {
            out.push(Decoration.replace({ widget: new TableWidget(doc.sliceString(from, to), from, host), block: true }).range(from, to));
            return false;
          }
          for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) out.push(line("HyperMD-table-row").range(doc.line(n).from));
          return false;
        }
      }
      return;
    },
  });

  addMathAndFootnotes(state, out, touches);
  return Decoration.set(out, true);
}

const CODE_NODES = /^(FencedCode|CodeBlock|InlineCode|CodeText|Comment|CommentBlock|HTMLBlock)$/;
function inCode(state: EditorState, pos: number): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) if (CODE_NODES.test(n.name)) return true;
  return false;
}

/** $math$, $$display math$$ and [^footnotes] are not in the Lezer grammar, so they are found by pattern. */
function addMathAndFootnotes(state: EditorState, out: Range<Decoration>[], touches: (from: number, to: number) => boolean) {
  const doc = state.doc;
  const text = doc.toString();
  const fm = frontMatterLines(state);
  const start = fm ? fm.to : 0;
  const taken: Array<[number, number]> = [];
  const block = /\$\$([\s\S]+?)\$\$/g;
  block.lastIndex = start;
  for (let m: RegExpExecArray | null; (m = block.exec(text)); ) {
    const from = m.index;
    const to = from + m[0].length;
    if (inCode(state, from)) continue;
    taken.push([from, to]);
    if (touches(from, to)) {
      out.push(mark("cm-math").range(from, to));
      continue;
    }
    const a = doc.lineAt(from);
    const b = doc.lineAt(to);
    const wholeLines = a.from === from && b.to === to;
    out.push(Decoration.replace({ widget: new MathWidget(m[1].trim(), true, from + 2), block: wholeLines }).range(from, to));
  }
  const inline = /(?<![$\\])\$(?!\s)([^$\n]+?)(?<!\s)\$(?![\d$])/g;
  inline.lastIndex = start;
  for (let m: RegExpExecArray | null; (m = inline.exec(text)); ) {
    const from = m.index;
    const to = from + m[0].length;
    if (taken.some(([a, b]) => from < b && to > a) || inCode(state, from)) continue;
    if (touches(from, to)) out.push(mark("cm-math").range(from, to));
    else out.push(Decoration.replace({ widget: new MathWidget(m[1], false, from + 1) }).range(from, to));
  }
  const foot = /\[\^([^\]\s]+)\](:?)/g;
  foot.lastIndex = start;
  for (let m: RegExpExecArray | null; (m = foot.exec(text)); ) {
    const from = m.index;
    if (inCode(state, from)) continue;
    const isDef = m[2] === ":" && doc.lineAt(from).from === from;
    if (isDef) out.push(line("HyperMD-footnote").range(from));
    out.push(mark(isDef ? "cm-footnote-label" : "cm-footref", { "data-footref": m[1] }).range(from, from + m[0].length - m[2].length));
  }
  // Block ids (" ^id" at the end of a line, or "^id" alone) are shown faint, like Obsidian.
  const blockId = /(^|[ \t])\^([A-Za-z0-9-]+)[ \t]*$/gm;
  blockId.lastIndex = start;
  for (let m: RegExpExecArray | null; (m = blockId.exec(text)); ) {
    const from = m.index + m[1].length;
    if (inCode(state, from)) continue;
    out.push(mark("cm-blockid").range(from, from + 1 + m[2].length));
  }
}

function safeDecode(s: string) {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
}

const livePreviewField = StateField.define<DecorationSet>({
  create: (state) => buildDecorations(state),
  update(deco, tr) {
    const treeChanged = syntaxTree(tr.state) !== syntaxTree(tr.startState);
    if (tr.docChanged || tr.selection || treeChanged || tr.effects.some((e) => e.is(refreshLivePreview) || e.is(setFocused))) return buildDecorations(tr.state);
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Click handling for rendered links, tags and external URLs. */
const linkClicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0 && e.button !== 1) return false;
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-link], [data-href], [data-tag]");
    if (!el || !view.contentDOM.contains(el)) return false;
    const live = el.classList.contains("is-live");
    const mod = e.ctrlKey || e.metaKey;
    if (!live && !mod && e.button === 0) return false;
    e.preventDefault();
    const host = view.state.facet(editorHost);
    const newTab = mod || e.button === 1;
    if (el.dataset.link !== undefined) host.openLink(el.dataset.link, { newTab });
    else if (el.dataset.tag !== undefined) host.openTag?.(el.dataset.tag);
    else if (el.dataset.href) window.open(el.dataset.href, "_blank", "noopener");
    return true;
  },
});

/** Live Preview: Obsidian's default editing mode. Leave it out for Source mode. */
export function livePreview(): Extension {
  return [focusTracking, livePreviewField, linkClicks, EditorView.editorAttributes.of({ class: "is-live-preview" })];
}

/** Source mode keeps every character visible but links still respond to Ctrl/Cmd+click. */
function buildSourceMarks(state: EditorState): DecorationSet {
  const host = state.facet(editorHost);
  const doc = state.doc;
  const out: Range<Decoration>[] = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name === "WikiLink" && node.to - node.from > 4) {
        const p = parseWikiInner(doc.sliceString(node.from + 2, node.to - 2));
        const resolved = !p.target || host.isResolved(p.target);
        out.push(mark(`cm-hmd-internal-link${resolved ? "" : " is-unresolved"}`, { "data-link": p.target + p.subpath }).range(node.from + 2, node.to - 2));
        return false;
      }
      if (node.name === "Hashtag") {
        out.push(mark("cm-hashtag", { "data-tag": doc.sliceString(node.from + 1, node.to) }).range(node.from, node.to));
        return false;
      }
      if (node.name === "URL") {
        out.push(mark("cm-url", { "data-href": doc.sliceString(node.from, node.to) }).range(node.from, node.to));
        return false;
      }
      return;
    },
  });
  return Decoration.set(out, true);
}

const sourceMarksField = StateField.define<DecorationSet>({
  create: (state) => buildSourceMarks(state),
  update(deco, tr) {
    if (tr.docChanged || syntaxTree(tr.state) !== syntaxTree(tr.startState) || tr.effects.some((e) => e.is(refreshLivePreview)))
      return buildSourceMarks(tr.state);
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** Link clicks still work in Source mode (Ctrl/Cmd+click). */
export function sourceModeLinks(): Extension {
  return [sourceMarksField, linkClicks, EditorView.editorAttributes.of({ class: "is-source-mode" })];
}

export { buildDecorations as buildLivePreviewDecorations };
