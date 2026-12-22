import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, moveLineDown, moveLineUp, copyLineDown, selectLine } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, codeFolding, foldGutter, foldKeymap, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, GutterMarker, drawSelection, dropCursor, gutterLineClass, keymap } from "@codemirror/view";
import { RangeSetBuilder } from "@codemirror/state";
import { tags as t } from "@lezer/highlight";
import {
  deleteParagraph,
  insertMarkdownLink,
  insertWikiLink,
  linkifyPaste,
  smartIndent,
  smartOutdent,
  toggleBold,
  toggleCheckbox,
  toggleComment,
  toggleHighlight,
  toggleInlineCode,
  toggleItalic,
  toggleStrikethrough,
  wrapSelectionWith,
} from "./commands";
import { tagCompletion, wikiLinkCompletion, type CompletionHost } from "./completion";
import { markdownFolding } from "./folding";
import { editorHost, livePreview, sourceModeLinks, type EditorHost } from "./live-preview";
import { obsidianSyntax } from "./syntax";
import { htmlToMarkdown } from "./html-to-markdown";
import { dragManager } from "@just-demo/ui";
import { blockHandles, slashCompletion, slashGlyph } from "./block-handle";
import { citationLinksExtension } from "./citation-links";
import { commentHighlightsExtension } from "./comment-highlights";
import { ghostSuggestExtension } from "./ghost-suggest";
import { inlineDiffExtension } from "./inline-diff";
import { sectionZoomExtension } from "./section-zoom";

/** Highlight classes named after Obsidian's CodeMirror classes so its CSS conventions apply. */
export const obsidianHighlight = HighlightStyle.define([
  { tag: t.heading1, class: "cm-header cm-header-1" },
  { tag: t.heading2, class: "cm-header cm-header-2" },
  { tag: t.heading3, class: "cm-header cm-header-3" },
  { tag: t.heading4, class: "cm-header cm-header-4" },
  { tag: t.heading5, class: "cm-header cm-header-5" },
  { tag: t.heading6, class: "cm-header cm-header-6" },
  { tag: t.strong, class: "cm-strong" },
  { tag: t.emphasis, class: "cm-em" },
  { tag: t.strikethrough, class: "cm-strikethrough" },
  { tag: t.link, class: "cm-link" },
  { tag: t.url, class: "cm-url" },
  { tag: t.monospace, class: "cm-inline-code-text" },
  { tag: t.quote, class: "cm-quote" },
  { tag: t.processingInstruction, class: "cm-formatting" },
  { tag: t.contentSeparator, class: "cm-hr" },
  { tag: t.list, class: "cm-list" },
  { tag: t.labelName, class: "cm-hashtag-text" },
  { tag: t.comment, class: "cm-comment" },
  { tag: t.special(t.content), class: "cm-highlight-text" },
  { tag: t.meta, class: "cm-meta" },
  // Code inside fenced blocks
  { tag: t.keyword, class: "cm-keyword" },
  { tag: [t.string, t.special(t.string), t.regexp], class: "cm-string" },
  { tag: [t.number, t.bool, t.null, t.atom], class: "cm-value" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], class: "cm-function" },
  { tag: [t.propertyName, t.attributeName], class: "cm-property" },
  { tag: [t.operator], class: "cm-operator" },
  { tag: [t.typeName, t.className, t.tagName], class: "cm-tag" },
  { tag: [t.punctuation, t.bracket], class: "cm-punctuation" },
  { tag: [t.lineComment, t.blockComment], class: "cm-comment" },
  { tag: [t.definition(t.variableName)], class: "cm-def" },
]);

export type EditorMode = "live" | "source";

export interface EditorOptions {
  host: EditorHost & CompletionHost;
  mode: EditorMode;
  /** Extra keybindings (e.g. Mod-e to toggle Reading view) run before the defaults. */
  extraKeys?: Parameters<typeof keymap.of>[0];
  onDocChange?: (text: string) => void;
  onSelectionChange?: (state: EditorState) => void;
}

export const modeCompartment = new Compartment();
export const hostCompartment = new Compartment();

export function modeExtension(mode: EditorMode): Extension {
  return mode === "live"
    ? [
        livePreview(),
        blockHandles(),
        ghostSuggestExtension(),
        commentHighlightsExtension(),
        inlineDiffExtension(),
        sectionZoomExtension(),
        citationLinksExtension(),
      ]
    : sourceModeLinks();
}

const foldMarker = (open: boolean) => {
  const el = document.createElement("span");
  el.className = `cm-fold-indicator${open ? "" : " is-collapsed"}`;
  el.innerHTML =
    '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8L12 17L21 8"></path></svg>';
  return el;
};

export function obsidianKeymap(): Extension {
  return Prec.high(
    keymap.of([
      { key: "Mod-b", run: toggleBold },
      { key: "Mod-i", run: toggleItalic },
      { key: "Mod-k", run: insertMarkdownLink },
      { key: "Mod-Enter", run: toggleCheckbox },
      { key: "Mod-/", run: toggleComment },
      { key: "Mod-d", run: deleteParagraph },
      { key: "Mod-Shift-x", run: toggleStrikethrough },
      { key: "Mod-Shift-h", run: toggleHighlight },
      { key: "Mod-Shift-c", run: toggleInlineCode },
      { key: "Mod-Shift-k", run: insertWikiLink },
      { key: "Mod-]", run: smartIndent },
      { key: "Mod-[", run: smartOutdent },
      { key: "Alt-ArrowUp", run: moveLineUp },
      { key: "Alt-ArrowDown", run: moveLineDown },
      { key: "Shift-Alt-ArrowDown", run: copyLineDown },
      { key: "Mod-l", run: selectLine, preventDefault: true },
    ]),
  );
}

export function createEditorExtensions(opts: EditorOptions): Extension[] {
  return [
    hostCompartment.of([editorHost.of(opts.host)]),
    markdown({ base: markdownLanguage, codeLanguages: languages, extensions: [obsidianSyntax], addKeymap: false }),
    syntaxHighlighting(obsidianHighlight),
    history(),
    drawSelection(),
    dropCursor(),
    EditorView.lineWrapping,
    EditorState.allowMultipleSelections.of(true),
    EditorView.clickAddsSelectionRange.of((e) => e.altKey),
    indentUnit.of("\t"),
    EditorState.tabSize.of(4),
    closeBrackets(),
    markdownLanguage.data.of({ closeBrackets: { brackets: ["(", "[", "{", "`"] } }),
    autocompletion({
      override: [wikiLinkCompletion(opts.host), tagCompletion(opts.host), slashCompletion],
      icons: false,
      defaultKeymap: true,
      closeOnBlur: true,
      maxRenderedOptions: 50,
      addToOptions: [slashGlyph],
      optionClass: (c) => (c.type === "slash" ? "mod-slash" : ""),
    }),
    search({ top: true }),
    highlightSelectionMatches({ minSelectionLength: 3, wholeWords: true }),
    markdownFolding,
    codeFolding({ placeholderText: "…" }),
    foldGutter({ markerDOM: foldMarker }),
    headingGutterClass,
    modeCompartment.of(modeExtension(opts.mode)),
    EditorView.contentAttributes.of({ spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" }),
    EditorView.inputHandler.of((view, from, to, text) => {
      if (text.length !== 1) return false;
      const tr = wrapSelectionWith(view.state, text);
      if (!tr) return false;
      view.dispatch(tr);
      return true;
    }),
    EditorView.domEventHandlers({
      // Obsidian's handlePaste: Markdown/HTML first, then "URL over a selection" links, then files.
      paste(e, view) {
        const dt = e.clipboardData;
        if (!dt) return false;
        const converted = convertDataTransfer(view, dt);
        const text = converted ?? dt.getData("text/plain");
        if (text) {
          const tr = linkifyPaste(view.state, text);
          if (tr) {
            e.preventDefault();
            view.dispatch(tr);
            return true;
          }
        }
        if (converted) {
          e.preventDefault();
          insertText(view, converted, null);
          return true;
        }
        if (dt.files.length && insertAttachments(view, [...dt.files], null, true)) {
          e.preventDefault();
          return true;
        }
        return false;
      },
      // Obsidian's handleDrop: in-app drags insert links; Alt drops open the file in this tab instead.
      // From outside: HTML/Markdown is converted (unless Shift), otherwise files are copied into the vault.
      drop(e, view) {
        const host = view.state.facet(editorHost);
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const d = dragManager.draggable;
        if (d) {
          e.preventDefault();
          if (e.altKey) return true; // the tab handles it (opens the file there)
          const links = host.linksForDraggable?.(d) ?? [];
          if (links.length) insertText(view, links.join("\n"), pos);
          return true;
        }
        const dt = e.dataTransfer;
        if (!dt) return false;
        // Outliner bullet dragged into a Markdown note → insert as nested `- ` list.
        if (dt.types.includes("application/x-vibe-outline-nodes")) {
          const plain = dt.getData("text/plain");
          if (plain) {
            e.preventDefault();
            insertText(view, plain, pos);
            return true;
          }
        }
        if (!e.shiftKey) {
          const converted = convertDataTransfer(view, dt);
          if (converted) {
            e.preventDefault();
            insertText(view, converted, pos);
            return true;
          }
        }
        if (dt.files.length && insertAttachments(view, [...dt.files], pos)) {
          e.preventDefault();
          return true;
        }
        return false;
      },
      dragover(e) {
        // Show "link" for in-app file drags (Alt = open in tab, so let the pane take it).
        if (dragManager.draggable && e.dataTransfer && !e.altKey) e.dataTransfer.dropEffect = "link";
        return false;
      },
    }),
    keymap.of(opts.extraKeys ?? []),
    obsidianKeymap(),
    keymap.of([
      { key: "Tab", run: smartIndent, shift: smartOutdent },
      ...closeBracketsKeymap,
      ...completionKeymap,
      ...markdownKeymap,
      ...searchKeymap,
      { key: "Mod-h", run: (v) => searchKeymap.find((k) => k.key === "Mod-f")!.run!(v) },
      ...foldKeymap,
      ...historyKeymap,
      ...defaultKeymap,
    ]),
    EditorView.updateListener.of((u) => {
      if (u.docChanged) opts.onDocChange?.(u.state.doc.toString());
      if (u.selectionSet || u.docChanged) opts.onSelectionChange?.(u.state);
    }),
  ];
}

/* Tag heading rows of the gutter (cm-fold-h1…h6) so the fold arrow lines up with heading text. */
class HeadingGutterClass extends GutterMarker {
  constructor(readonly level: number) {
    super();
    this.elementClass = `cm-fold-h${level}`;
  }
  eq(o: HeadingGutterClass) {
    return o.level === this.level;
  }
}
const headingClasses = [1, 2, 3, 4, 5, 6].map((n) => new HeadingGutterClass(n));
const headingGutterClass = gutterLineClass.compute(["doc"], (state) => {
  const b = new RangeSetBuilder<GutterMarker>();
  let fence: string | null = null;
  for (let i = 1; i <= state.doc.lines; i++) {
    const line = state.doc.line(i);
    const f = /^\s*(`{3,}|~{3,})/.exec(line.text);
    if (f) fence = fence === null ? f[1][0] : fence === f[1][0] ? null : fence;
    if (fence !== null) continue;
    const m = /^(#{1,6})\s/.exec(line.text);
    if (m) b.add(line.from, line.from, headingClasses[m[1].length - 1]);
  }
  return b.finish();
});

/** Insert text at a drop position, or over the selection. */
function insertText(view: EditorView, text: string, pos: number | null) {
  const sel = pos === null ? view.state.selection.main : { from: pos, to: pos };
  view.dispatch({ changes: { from: sel.from, to: sel.to, insert: text }, selection: { anchor: sel.from + text.length }, userEvent: "input.paste" });
  view.focus();
}

/**
 * Pasted or dropped files are copied into the vault's attachment folder and embedded as
 * `![[name]]`, separated by a blank line (Obsidian's insertFiles / insertAttachmentEmbed).
 */
function insertAttachments(view: EditorView, files: File[], pos: number | null, clipboard = false): boolean {
  const host = view.state.facet(editorHost);
  if (!files.length || !host.importFiles) return false;
  void host.importFiles(files, { clipboard }).then((names) => {
    const text = names.map((n) => `![[${n}]]`).join("\n\n");
    if (text) insertText(view, text, pos);
  });
  return true;
}

/** text/markdown as is; text/html converted to Markdown when the setting is on (Obsidian's handleDataTransfer). */
function convertDataTransfer(view: EditorView, dt: DataTransfer): string | null {
  const md = dt.getData("text/markdown");
  if (md) return md;
  const html = dt.getData("text/html");
  if (!html) return null;
  const host = view.state.facet(editorHost);
  if (host.convertHtml && !host.convertHtml()) return null;
  // A lone <img> that comes with a file is an image paste: let the file path handle it.
  if (dt.files.length && /^\s*(<meta[^>]*>\s*)?<img [^>]+>\s*$/i.test(html)) return null;
  const out = htmlToMarkdown(html);
  return out.trim() ? out : null;
}
