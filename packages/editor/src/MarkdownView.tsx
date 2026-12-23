import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Annotation, EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { dirname, frontMatterRange, joinPath, parseHeadings, type TFile, type Vault } from "@just-demo/vault";
import { cx, notice, startFileDrag } from "@just-demo/ui";
import { createEditorExtensions, hostCompartment, modeCompartment, modeExtension, type EditorOptions } from "./setup";
import { editorHost, refreshLivePreview, type EditorHost, type EmbedData } from "./live-preview";
import { renderMarkdown } from "./render";
import { mountEmbeds, type CustomEmbedInfo, type EmbedMounter } from "./embed-mount";
import { embedKindFor, isEmbeddableExtension } from "./embeds";
import { importAttachments } from "./attachments";
import type { Draggable } from "@just-demo/ui";
import { initiallyFoldedCallouts } from "./folding";
import { foldEffect } from "@codemirror/language";
import type { CompletionHost, LinkSuggestion } from "./completion";

export type ViewMode = "live" | "source" | "reading";

export interface DocStats {
  words: number;
  characters: number;
  selection: { words: number; characters: number } | null;
}

export interface MarkdownViewApi {
  focus(): void;
  scrollToLine(line: number): void;
  getEditorView(): EditorView | null;
  getMode(): ViewMode;
}

/**
 * Splitting a pane remounts its editor. Remember where the last one was, just long enough for the
 * replacement to pick up the caret and scroll position instead of jumping to the top.
 */
let lastPlace: { file: unknown; head: number; top: number; at: number } | null = null;

export interface MarkdownViewProps {
  vault: Vault;
  path: string;
  mode: ViewMode;
  /** True when this view sits in the active tab of the active group. */
  focused: boolean;
  /** Bump to move keyboard focus into the editor (e.g. after opening from the explorer). */
  focusRequest?: number;
  openLink: (target: string, sourcePath: string, opts: { newTab: boolean }) => void;
  openTag?: (tag: string) => void;
  showInlineTitle?: boolean;
  readableLineWidth?: boolean;
  onStats?: (stats: DocStats) => void;
  onCursorLine?: (line: number) => void;
  onApi?: (api: MarkdownViewApi | null) => void;
  /** Hand out the API even without focus, e.g. while a source opened beside this note has it. */
  primary?: boolean;
  extraKeys?: EditorOptions["extraKeys"];
  /** Scroll to a 0-based line (e.g. a heading from [[Note#Heading]]). Change `nonce` to repeat. */
  reveal?: { line: number; nonce: number } | null;
  /** "Default location for new attachments" (Obsidian's attachmentFolderPath). */
  attachmentFolderPath?: () => string;
  /** "Convert pasted HTML to Markdown". */
  convertHtml?: () => boolean;
  /** File types whose embeds the host draws (e.g. ["outline"]). */
  customEmbedTypes?: string[];
  /** Code block languages the host draws (e.g. ["vibe-outline"]). */
  customCodeBlocks?: string[];
  mountCustomEmbed?: (el: HTMLElement, info: CustomEmbedInfo, sourcePath: string) => (() => void) | void;
  /** Optional footer rendered inside the scrollable document flow (e.g. References). */
  footer?: ReactNode;
}

const fromVault = Annotation.define<boolean>();

const WORD_RE = /[\p{L}\p{N}]+(?:['’.\-][\p{L}\p{N}]+)*/gu;
export function countWords(text: string): number {
  return (text.match(WORD_RE) ?? []).length;
}
function statsOf(state: EditorState): DocStats {
  const text = state.doc.toString();
  const body = text.replace(/^---\n[\s\S]*?\n---(\n|$)/, "");
  const sel = state.selection.ranges.filter((r) => !r.empty);
  const selText = sel.map((r) => state.sliceDoc(r.from, r.to)).join("\n");
  return {
    words: countWords(body),
    characters: body.length,
    selection: sel.length ? { words: countWords(selText), characters: selText.length } : null,
  };
}

/** Replace the editor document with `next`, changing only the differing middle so cursors survive. */
function minimalReplace(view: EditorView, next: string) {
  const cur = view.state.doc.toString();
  if (cur === next) return;
  let start = 0;
  while (start < cur.length && start < next.length && cur[start] === next[start]) start++;
  let endCur = cur.length;
  let endNext = next.length;
  while (endCur > start && endNext > start && cur[endCur - 1] === next[endNext - 1]) {
    endCur--;
    endNext--;
  }
  view.dispatch({ changes: { from: start, to: endCur, insert: next.slice(start, endNext) }, annotations: [fromVault.of(true)] });
}

function useVaultHost(vault: Vault, getPath: () => string, propsRef: { current: MarkdownViewProps }) {
  return useMemo<EditorHost & CompletionHost>(() => {
    const mounter: EmbedMounter = {
      readFile: (p) => {
        const f = vault.getFileByPath(p);
        return f ? vault.read(f) : null;
      },
      linkTextFor: (p) => {
        const f = vault.getFileByPath(p);
        return f ? vault.generateLinkText(f, getPath()) : p;
      },
      mountCustom: (el, info) => propsRef.current.mountCustomEmbed?.(el, info, getPath()),
    };
    return {
      isResolved: (target) => !!vault.resolveLink(target, getPath()),
      getEmbed: (target): EmbedData => {
        const f = vault.resolveLink(target, getPath());
        if (!f) return null;
        return embedFor(vault, f, propsRef.current.customEmbedTypes);
      },
      openLink: (target, opts) => propsRef.current.openLink(target, getPath(), opts),
      openTag: (tag) => propsRef.current.openTag?.(tag),
      linkSuggestions: (): LinkSuggestion[] =>
        vault
          .getFiles()
          .sort((a, b) => b.stat.mtime - a.stat.mtime)
          .flatMap((f) => {
            const linktext = vault.generateLinkText(f, getPath());
            const main = { linktext, title: f.extension === "md" ? f.basename : f.name, detail: dirname(f.path) || "/" };
            if (f.extension !== "md") return [main];
            // Aliases from front matter are offered too and insert [[Note|alias]], as in Obsidian.
            const raw = vault.getFrontMatter(f)?.aliases;
            const aliases = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(String).filter(Boolean);
            return [main, ...aliases.map((a) => ({ linktext: `${linktext}|${a}`, title: a, detail: `↪ ${f.basename}` }))];
          }),
      importFiles: async (files, opts) => {
        const p = propsRef.current;
        const created = await importAttachments(vault, files, {
          sourcePath: getPath(),
          attachmentFolderPath: p.attachmentFolderPath?.() ?? "/",
          clipboard: opts?.clipboard,
        });
        return created.map((f) => vault.generateLinkText(f, getPath()));
      },
      linksForDraggable: (d) => linksForDraggable(vault, d, getPath()),
      convertHtml: () => propsRef.current.convertHtml?.() ?? true,
      mounter,
      search: (q) => searchForEmbed(vault, q),
      get codeBlocks() {
        return propsRef.current.customCodeBlocks;
      },
      headingSuggestions: (target) => {
        const f = target ? vault.resolveLink(target, getPath()) : vault.getFileByPath(getPath());
        return f && f.extension === "md" ? vault.getHeadings(f).map((h) => h.text) : [];
      },
      tagSuggestions: () => [...vault.getAllTags().keys()].sort(),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault]);
}

/** What an embed of `f` shows. `customTypes` are extensions the host renders itself (e.g. "outline"). */
export function embedFor(vault: Vault, f: TFile, customTypes: string[] = []): EmbedData {
  if (customTypes.includes(f.extension)) return { kind: "custom", type: f.extension, title: f.basename, path: f.path };
  const kind = embedKindFor(f.extension);
  const fileCard: EmbedData = { kind: "file", title: f.name, path: f.path };
  if (kind === "file") return fileCard;
  const raw = vault.read(f);
  switch (kind) {
    case "markdown":
      return { kind, text: raw, title: f.basename, path: f.path };
    case "canvas":
      return { kind, text: raw, title: f.basename, path: f.path };
    case "image": {
      const src = raw.startsWith("data:") ? raw : f.extension === "svg" ? `data:image/svg+xml;utf8,${encodeURIComponent(raw)}` : "";
      return src ? { kind, src, title: f.name } : fileCard;
    }
    case "audio":
    case "video":
      return raw.startsWith("data:") ? { kind, src: raw, title: f.name } : fileCard;
    case "pdf":
      return raw.startsWith("data:") ? { kind, src: raw, title: f.basename, path: f.path } : fileCard;
  }
}

/**
 * Link text for an in-app drag dropped into a note (Obsidian's VS(): files become links,
 * embeddable files — images, audio, video, PDF — become embeds; headings link with #).
 */
export function linksForDraggable(vault: Vault, d: Draggable, sourcePath: string): string[] {
  const link = (f: TFile, subpath = "") => {
    const text = `[[${vault.generateLinkText(f, sourcePath)}${subpath}]]`;
    return isEmbeddableExtension(f.extension) && !subpath ? `!${text}` : text;
  };
  const file = (p: string) => vault.getFileByPath(p);
  switch (d.type) {
    case "file": {
      const f = file(d.path);
      return f ? [link(f)] : [];
    }
    case "files":
      return d.paths.map(file).filter((f): f is TFile => !!f).map((f) => link(f));
    case "heading": {
      const f = file(d.path);
      if (!f) return [];
      // Same note: Obsidian links just the heading ([[#Heading]]).
      const target = f.path === sourcePath ? "" : vault.generateLinkText(f, sourcePath);
      return [`[[${target}#${d.heading.replace(/[#|^:[\]]/g, " ").trim()}]]`];
    }
    case "link": {
      const hash = d.linktext.indexOf("#");
      const target = hash === -1 ? d.linktext : d.linktext.slice(0, hash);
      const f = vault.resolveLink(target, d.sourcePath);
      return [f ? `[[${vault.generateLinkText(f, sourcePath)}${hash === -1 ? "" : d.linktext.slice(hash)}]]` : `[[${d.linktext}]]`];
    }
  }
}

/** Vault search shaped for embedded search results. */
export function searchForEmbed(vault: Vault, q: string) {
  return vault.search(q).map((r) => ({
    path: r.file.path,
    title: r.file.extension === "md" ? r.file.basename : r.file.name,
    matches: r.matches.map((m) => ({ text: m.text, from: m.from, length: m.length })),
  }));
}

export function MarkdownView(props: MarkdownViewProps) {
  const { vault, path, mode } = props;
  const parentRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const fileRef = useRef<TFile | null>(vault.getFileByPath(path));
  const pathRef = useRef(path);
  pathRef.current = path;
  const propsRef = useRef(props);
  propsRef.current = props;
  const [version, setVersion] = useState(0);
  const readingRef = useRef<HTMLDivElement>(null);

  const host = useVaultHost(vault, () => pathRef.current, propsRef);

  /* ---------- create / swap the editor ---------- */
  useLayoutEffect(() => {
    const file = vault.getFileByPath(path);
    // Same TFile object after a rename → keep the editor (cursor, undo history).
    if (viewRef.current && file && file === fileRef.current) return;
    fileRef.current = file;
    viewRef.current?.destroy();
    const initial = file ? vault.read(file) : "";
    // Like Obsidian, the caret starts in the body, so the properties block stays rendered.
    const fmr = frontMatterRange(initial);
    const resume = file && lastPlace?.file === file && performance.now() - lastPlace.at < 500 ? lastPlace : null;
    lastPlace = null;
    let saveTimer: number | null = null;
    let pendingDoc: string | null = null;
    const flushSave = () => {
      if (saveTimer !== null) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      if (pendingDoc === null) return;
      const text = pendingDoc;
      pendingDoc = null;
      const f = fileRef.current;
      if (f && vault.getFileByPath(f.path) === f) vault.modify(f, text);
    };

    let statsTimer: number | null = null;
    let lastCursorLine = -1;
    const view = new EditorView({
      parent: parentRef.current!,
      state: EditorState.create({
        doc: initial,
        selection: EditorSelection.cursor(
          resume ? Math.min(resume.head, initial.length) : fmr ? Math.min(fmr.end, initial.length) : 0,
        ),
        extensions: createEditorExtensions({
          host,
          mode: mode === "source" ? "source" : "live",
          extraKeys: propsRef.current.extraKeys,
          onDocChange: () => {},
          onSelectionChange: (state) => {
            if (!propsRef.current.focused) return;
            const line = state.doc.lineAt(state.selection.main.head).number - 1;
            if (line !== lastCursorLine) {
              lastCursorLine = line;
              propsRef.current.onCursorLine?.(line);
            }
          },
        }).concat(
          EditorView.updateListener.of((u) => {
            if (!u.docChanged) return;
            if (propsRef.current.focused) {
              if (statsTimer !== null) window.clearTimeout(statsTimer);
              statsTimer = window.setTimeout(() => {
                statsTimer = null;
                if (viewRef.current) propsRef.current.onStats?.(statsOf(viewRef.current.state));
              }, 260);
            }
            if (u.transactions.every((tr) => tr.annotation(fromVault))) return;
            pendingDoc = u.state.doc.toString();
            if (saveTimer !== null) window.clearTimeout(saveTimer);
            saveTimer = window.setTimeout(flushSave, 220);
          }),
          EditorView.domEventHandlers({
            blur: () => {
              flushSave();
            },
          }),
        ),
      }),
    });
    viewRef.current = view;
    // A different file starts at the top (the scroller element is reused between files).
    const scroller = parentRef.current!.closest<HTMLElement>(".view-scroller");
    if (scroller) scroller.scrollTop = 0;
    if (readingRef.current) readingRef.current.scrollTop = 0;
    const folded = initiallyFoldedCallouts(view.state);
    if (folded.length) view.dispatch({ effects: folded.map((r) => foldEffect.of(r)) });
    // Until the first frame the restored scroll isn't applied yet, so a remount before that must reuse it.
    let settled = false;
    requestAnimationFrame(() => (settled = true));
    if (resume?.top) {
      view.dispatch({ effects: EditorView.scrollIntoView(Math.min(resume.top, initial.length), { y: "start" }) });
    }
    if (propsRef.current.focused) {
      propsRef.current.onStats?.(statsOf(view.state));
      lastCursorLine = view.state.doc.lineAt(view.state.selection.main.head).number - 1;
      propsRef.current.onCursorLine?.(lastCursorLine);
    }
    return () => {
      if (statsTimer !== null) window.clearTimeout(statsTimer);
      flushSave();
      if (file) {
        const above = scroller ? scroller.getBoundingClientRect().top - view.documentTop : 0;
        lastPlace = {
          file,
          head: view.state.selection.main.head,
          top: !settled && resume ? resume.top : above > 0 ? view.lineBlockAtHeight(above).from : 0,
          at: performance.now(),
        };
      }
    };
  }, [path, vault, host]);

  useEffect(
    () => () => {
      viewRef.current?.destroy();
      viewRef.current = null;
    },
    [],
  );

  /* ---------- mode ---------- */
  useEffect(() => {
    const v = viewRef.current;
    if (!v || mode === "reading") return;
    v.dispatch({ effects: modeCompartment.reconfigure(modeExtension(mode === "source" ? "source" : "live")) });
  }, [mode]);

  /* ---------- vault → editor sync (other panes, renames, link resolution) ---------- */
  useEffect(
    () =>
      vault.subscribe((e) => {
        const v = viewRef.current;
        const f = fileRef.current;
        if (e.type === "modify" && f && e.file === f && v) {
          const next = vault.read(f);
          if (v.state.doc.toString() !== next) minimalReplace(v, next);
          if (propsRef.current.mode === "reading") setVersion((n) => n + 1);
          return;
        }
        if (e.type === "create" || e.type === "delete" || e.type === "rename") {
          v?.dispatch({ effects: refreshLivePreview.of(null) });
          setVersion((n) => n + 1);
          return;
        }
        if (e.type === "modify" && v && f && e.file !== f) {
          // Embeds of the changed file need a refresh.
          if (v.state.doc.toString().includes(e.file.basename)) {
            v.dispatch({ effects: refreshLivePreview.of(null) });
            if (propsRef.current.mode === "reading") setVersion((n) => n + 1);
          }
        }
      }),
    [vault],
  );

  useEffect(() => {
    viewRef.current?.dispatch({ effects: hostCompartment.reconfigure([editorHost.of(host)]) });
  }, [host]);

  /* ---------- focus & stats when the tab becomes active ---------- */
  useEffect(() => {
    if (props.focused && viewRef.current) props.onStats?.(statsOf(viewRef.current.state));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focused, mode]);
  useEffect(() => {
    if (!props.focusRequest || !props.focused) return;
    if (mode === "reading") readingRef.current?.focus();
    else viewRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focusRequest]);

  /* ---------- API for outline / commands ---------- */
  const api = useMemo<MarkdownViewApi>(
    () => ({
      focus: () => viewRef.current?.focus(),
      getEditorView: () => viewRef.current,
      getMode: () => propsRef.current.mode,
      scrollToLine: (line: number) => {
        if (propsRef.current.mode === "reading") {
          const text = fileRef.current ? vault.read(fileRef.current) : "";
          const idx = parseHeadings(text).findIndex((h) => h.line === line);
          let el: Element | null | undefined = idx === -1 ? null : readingRef.current?.querySelectorAll("h1,h2,h3,h4,h5,h6")[idx];
          if (!el) el = findRenderedLine(readingRef.current, text.split("\n")[line] ?? "");
          el?.scrollIntoView({ block: "start", behavior: "smooth" });
          return;
        }
        const v = viewRef.current;
        if (!v) return;
        const l = v.state.doc.line(Math.min(line + 1, v.state.doc.lines));
        v.dispatch({ selection: EditorSelection.cursor(l.from), effects: EditorView.scrollIntoView(l.from, { y: "start", yMargin: 40 }) });
        v.focus();
      },
    }),
    [vault],
  );
  useEffect(() => {
    if (!props.focused && !props.primary) return;
    props.onApi?.(api);
    // The status bar and outline follow whichever editor has focus.
    const v = viewRef.current;
    if (v && mode !== "reading") {
      props.onStats?.(statsOf(v.state));
      props.onCursorLine?.(v.state.doc.lineAt(v.state.selection.main.head).number - 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focused, props.primary, api]);
  useEffect(() => {
    if (props.reveal) requestAnimationFrame(() => api.scrollToLine(props.reveal!.line));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.reveal?.nonce]);

  /* ---------- inline title ---------- */
  const file = vault.getFileByPath(path);
  const title = file ? (file.extension === "md" ? file.basename : file.name) : path;

  const commitTitle = (raw: string) => {
    const f = fileRef.current;
    if (!f) return;
    const next = raw.replace(/\n/g, " ").trim();
    if (!next || next === f.basename) return false;
    try {
      vault.rename(f, joinPath(dirname(f.path), `${next}.${f.extension}`));
      return true;
    } catch (err) {
      notice(String((err as Error).message));
      return false;
    }
  };

  /* ---------- reading view ---------- */
  const html = useMemo(() => {
    if (mode !== "reading" || !file) return "";
    return renderMarkdown(vault.read(file), {
      isResolved: (t) => !!vault.resolveLink(t, path),
      getEmbed: (t) => {
        const f = vault.resolveLink(t, path);
        return f ? embedFor(vault, f, props.customEmbedTypes) : null;
      },
      search: (q) => searchForEmbed(vault, q),
      codeBlocks: props.customCodeBlocks,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, file, path, version]);

  useEffect(() => {
    if (mode !== "reading" || !readingRef.current) return;
    return mountEmbeds(readingRef.current, host.mounter ?? {});
  }, [html, mode, host]);

  const onReadingClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const t = e.target as HTMLElement;
      const link = t.closest<HTMLElement>("a.internal-link, .markdown-embed-link, .file-embed[data-href], .canvas-embed[data-href], .internal-query a[data-href], .search-result-file-title[data-href]");
      if (link?.dataset.href !== undefined && (link.tagName === "A" || link.matches(".markdown-embed-link, .file-embed, .canvas-embed"))) {
        e.preventDefault();
        propsRef.current.openLink(link.dataset.href, pathRef.current, { newTab: e.ctrlKey || e.metaKey || e.button === 1 });
        return;
      }
      const footLink = t.closest<HTMLAnchorElement>("a.footnote-link");
      if (footLink) {
        e.preventDefault();
        const id = footLink.getAttribute("href")!.slice(1);
        readingRef.current?.querySelector(`[id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" });
        return;
      }
      const calloutTitle = t.closest<HTMLElement>(".callout.is-collapsible > .callout-title");
      if (calloutTitle) {
        calloutTitle.parentElement!.classList.toggle("is-collapsed");
        return;
      }
      const tag = t.closest<HTMLElement>("a.tag");
      if (tag) {
        e.preventDefault();
        propsRef.current.openTag?.(tag.dataset.tag ?? "");
        return;
      }
      if (t.matches("input.task-list-item-checkbox") && fileRef.current) {
        const boxes = Array.from(readingRef.current?.querySelectorAll("input.task-list-item-checkbox") ?? []);
        const nth = boxes.indexOf(t as HTMLInputElement);
        const f = fileRef.current;
        let seen = -1;
        let inFence = false;
        vault.process(f, (text) =>
          text
            .split("\n")
            .map((line) => {
              if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
              if (inFence) return line;
              const m = /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/.exec(line);
              if (!m) return line;
              seen++;
              if (seen !== nth) return line;
              return m[1] + (m[2] === " " ? "[x]" : "[ ]") + line.slice(m[0].length);
            })
            .join("\n"),
        );
        return;
      }
      if (t.matches(".copy-code-button")) {
        const code = t.parentElement?.querySelector("code")?.textContent ?? "";
        void navigator.clipboard?.writeText(code);
        t.textContent = "Copied!";
        setTimeout(() => (t.textContent = "Copy"), 1200);
      }
    },
    [vault],
  );

  const showTitle = props.showInlineTitle !== false;
  const readable = props.readableLineWidth !== false;

  return (
    <div className={cx("markdown-view", readable && "is-readable-line-width")} data-mode={mode === "reading" ? "preview" : "source"} data-path={path}>
      <div className={cx("markdown-source-view mod-cm6", mode === "live" && "is-live-preview")} style={mode === "reading" ? { display: "none" } : undefined}>
        <div className="view-scroller">
          <div className="view-sizer">
            {showTitle && <InlineTitle title={title} onCommit={commitTitle} onEnter={() => viewRef.current?.focus()} />}
            <div ref={parentRef} className="editor-host" />
            {props.footer}
          </div>
        </div>
      </div>
      {mode === "reading" && (
        <div
          className="markdown-reading-view view-scroller"
          ref={readingRef}
          tabIndex={-1}
          onClick={onReadingClick}
          onAuxClick={onReadingClick}
          onDragStart={(e) => {
            // Links in Reading view can be dragged into a note or onto a tab, as in Obsidian.
            const a = (e.target as HTMLElement).closest?.<HTMLElement>("a.internal-link[data-href]");
            if (!a) return;
            const linktext = a.dataset.href!;
            const f = vault.resolveLink(linktext.split("#")[0], pathRef.current);
            startFileDrag(e.nativeEvent, f ? [f.path] : [], vault.name, { type: "link", linktext, sourcePath: pathRef.current });
          }}
        >
          <div className="view-sizer markdown-preview-view">
            {showTitle && <InlineTitle title={title} onCommit={commitTitle} onEnter={() => {}} />}
            <div className="markdown-rendered" dangerouslySetInnerHTML={{ __html: html }} />
            {props.footer}
          </div>
        </div>
      )}
    </div>
  );
}

function InlineTitle(props: { title: string; onCommit: (v: string) => boolean | undefined; onEnter: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current && document.activeElement !== ref.current) ref.current.textContent = props.title;
  }, [props.title]);
  return (
    <div
      ref={ref}
      className="inline-title"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          (e.currentTarget as HTMLElement).blur();
          props.onEnter();
        } else if (e.key === "Escape") {
          e.preventDefault();
          (e.currentTarget as HTMLElement).textContent = props.title;
          (e.currentTarget as HTMLElement).blur();
        }
      }}
      onBlur={(e) => {
        const ok = props.onCommit(e.currentTarget.textContent ?? "");
        if (!ok) e.currentTarget.textContent = props.title;
      }}
    />
  );
}

/**
 * Reading view has no source positions: find the rendered block for a source line by its text
 * (block ids, list markers and inline Markdown stripped). Used for #^block links and search hits.
 */
function findRenderedLine(root: HTMLElement | null, line: string): Element | null {
  if (!root) return null;
  const plain = line
    .replace(/\s\^[\w-]+\s*$/, "")
    .replace(/^\s*(?:>\s*)*(?:[-*+]\s+(?:\[.\]\s+)?|\d+[.)]\s+)?/, "")
    .replace(/!?\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2")
    .replace(/[*_~=`]/g, "")
    .trim()
    .slice(0, 24);
  if (!plain) return null;
  for (const el of root.querySelectorAll(".markdown-rendered p, .markdown-rendered li, .markdown-rendered blockquote, .markdown-rendered td, p, li")) {
    if (el.closest(".internal-embed")) continue;
    if ((el.textContent ?? "").includes(plain)) return el;
  }
  return null;
}
