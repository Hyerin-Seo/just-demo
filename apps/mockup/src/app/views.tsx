import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { LayoutGrid, FileOutput, ArrowLeft, ArrowRight, BookOpen, EllipsisVertical, FilePlus2, FolderInput, Link, ListFilter, Pencil, PanelLeft, Search, SquareSplitHorizontal, SquareSplitVertical, Trash2, Code2, Eye } from "lucide-react";
import { MarkdownView, PdfViewer, embedFor, type ViewMode } from "@just-demo/editor";
import { OutlineLeaf, toggleOutlineViewMode } from "../outline/OutlineLeaf";
import { OUTLINE_CODE_BLOCK, mountOutlineEmbed } from "../outline/outline-embed";
import { createSiblingFile, readOutlineText } from "../outline/outline-document";
import { toOutlineText } from "@vibe/outliner/core";
import type { ViewContext } from "@just-demo/tab-layout";
import { dirname } from "@just-demo/vault";
import { cx, notice, openConfirm, openMenu, type MenuItem } from "@just-demo/ui";
import { activeEditor, createNewNote, explorer, layout, openLinkText, openSearch, setTabMode, settings, tabRequests, ui, useStore, vault } from "./store";
import { formatHotkey, openQuickSwitcher } from "./commands";
import {
  EditorReferencesSection,
  EditorSelectionBar,
  EditorWordCountBadge,
} from "../jenni/EditorChrome";
import { EditorCommentLayer } from "../jenni/CommentOverlay";
import { DocActionBar } from "../jenni/TopDocHeader";
import { EditorZoomBreadcrumb, ScaffoldSidebar, sectionZoomStore } from "../jenni/ScaffoldSidebar";
import { WebViewerLeaf } from "../jenni/WebViewerLeaf";
import { SourceReaderPanel } from "../jenni/SourceReaderPanel";
import type { CitationItem } from "../jenni/types";
import { PdfAiOverlay } from "../jenni/PdfAiOverlay";
import { useInlineGhost } from "../jenni/useInlineGhost";

function useVaultStructureVersion() {
  const versionRef = useRef(0);
  return useSyncExternalStore(
    useCallback(
      (fn: () => void) =>
        vault.subscribe((e) => {
          if (e.type === "modify") return;
          versionRef.current += 1;
          fn();
        }),
      [],
    ),
    () => versionRef.current,
  );
}

export function LeafView({ ctx }: { ctx: ViewContext }) {
  useVaultStructureVersion();
  const { tab } = ctx;
  if (tab.view.type === "empty") return <EmptyView tabId={tab.id} />;
  if (tab.view.type === "webviewer") {
    return (
      <div className="workspace-leaf-content" data-type="webviewer">
        <WebViewerLeaf ctx={ctx} />
      </div>
    );
  }
  if (tab.view.type === "source-reader") {
    return (
      <div className="workspace-leaf-content" data-type="source-reader">
        <SourceReaderPanel
          mode="tab"
          tabItem={tab.view.citation as CitationItem | undefined}
          tabPage={typeof tab.view.page === "number" ? tab.view.page : undefined}
          tabNonce={typeof tab.view.nonce === "number" ? tab.view.nonce : undefined}
          onCloseTab={() => layout.closeTab(tab.id)}
        />
      </div>
    );
  }
  const path = tab.view.path ?? "";
  const file = vault.getFileByPath(path);
  const isMd = tab.view.type === "markdown";
  return (
    <div className="workspace-leaf-content" data-type={tab.view.type}>
      {isMd ? <DocActionBar ctx={ctx} /> : <ViewHeader ctx={ctx} />}
      <div className="view-content">
        {!file ? (
          <div className="empty-state">
            <div className="empty-state-title">File not found</div>
          </div>
        ) : tab.view.type === "markdown" ? (
          <MarkdownLeaf ctx={ctx} path={path} />
        ) : tab.view.type === "pdf" ? (
          <PdfLeaf path={path} page={(tab.view.page as number) ?? 1} selection={tab.view.selection as string | null | undefined} nonce={tab.view.nonce as number | undefined} />
        ) : tab.view.type === "audio" || tab.view.type === "video" ? (
          <MediaLeaf path={path} kind={tab.view.type} />
        ) : tab.view.type === "outline" ? (
          <OutlineLeaf key={path} tabId={tab.id} path={path} zoom={(tab.view.zoom as string | null) ?? null} nonce={tab.view.nonce as number | undefined} />
        ) : tab.view.type === "image" ? (
          <div className="image-container">
            {(() => {
              const e = embedFor(vault, file);
              return e && e.kind === "image" ? <img src={e.src} alt={file.name} /> : <div className="empty-state-title">Cannot display {file.name}</div>;
            })()}
          </div>
        ) : (
          <UnsupportedView path={path} />
        )}
      </div>
    </div>
  );
}

function MarkdownLeaf({ ctx, path }: { ctx: ViewContext; path: string }) {
  const s = useStore(settings);
  const req = useStore(tabRequests);
  const zoom = useStore(sectionZoomStore);
  const isSectionZoomed = zoom.active?.path === path;
  const mode = (ctx.tab.view.mode as ViewMode) ?? s.defaultMode;
  const shellRef = useRef<HTMLDivElement>(null);
  useInlineGhost(path, ctx.focused);
  const scaffoldOpen = ctx.tab.view.scaffoldOpen !== false;
  return (
    <div className="jenni-md-shell" ref={shellRef}>
      <ScaffoldSidebar
        path={path}
        open={scaffoldOpen}
        onClose={() => layout.updateViewState(ctx.tab.id, { scaffoldOpen: false })}
      />
      <div className={cx("jenni-md-main", isSectionZoomed && "is-section-zoomed")}>
        {!scaffoldOpen && (
          <button
            type="button"
            className="gb-scaffold-float-btn"
            title="스캐폴드 목차 열기"
            onClick={() => layout.updateViewState(ctx.tab.id, { scaffoldOpen: true })}
          >
            <ListFilter size={14} />
            <span>스캐폴드</span>
          </button>
        )}
        <EditorZoomBreadcrumb path={path} />
        <MarkdownView
          vault={vault}
          path={path}
          mode={mode}
          focused={ctx.focused}
          focusRequest={req.focus[ctx.tab.id]}
          reveal={req.reveal[ctx.tab.id] ?? null}
          showInlineTitle={s.showInlineTitle}
          readableLineWidth={s.readableLineWidth}
          openLink={(t, src, o) => openLinkText(t, src, o.newTab)}
          openTag={(tag) => openSearch(`#${tag}`)}
          onStats={(stats) => {
            const cur = ui.get().stats;
            if (!cur || cur.words !== stats.words || cur.characters !== stats.characters) ui.set({ stats });
          }}
          onCursorLine={(cursorLine) => ui.get().cursorLine !== cursorLine && ui.set({ cursorLine })}
          onApi={(api) => (activeEditor.api = api)}
          attachmentFolderPath={() => settings.get().attachmentFolderPath}
          convertHtml={() => settings.get().autoConvertHtml}
          customEmbedTypes={CUSTOM_EMBED_TYPES}
          customCodeBlocks={CUSTOM_CODE_BLOCKS}
          mountCustomEmbed={mountOutlineEmbed}
          footer={<EditorReferencesSection />}
        />
        <EditorCommentLayer path={path} shellRef={shellRef} />
        <EditorWordCountBadge />
      </div>
      <EditorSelectionBar containerRef={shellRef} />
    </div>
  );
}

export const CUSTOM_EMBED_TYPES = ["outline"];
export const CUSTOM_CODE_BLOCKS = [OUTLINE_CODE_BLOCK];

/** Obsidian's PDF view: the same viewer as embeds, full height, opened at #page=N. */
function PdfLeaf({ path, page, selection, nonce }: { path: string; page: number; selection?: string | null; nonce?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const viewer = useRef<PdfViewer | null>(null);
  const file = vault.getFileByPath(path)!;
  const data = vault.read(file);
  useEffect(() => {
    if (!ref.current) return;
    const v = new PdfViewer(ref.current, {
      data,
      linktext: vault.generateLinkText(file, "", true),
      title: file.basename,
      page,
      selection,
      copy: (text) => {
        void navigator.clipboard?.writeText(text);
        notice("Copied to clipboard");
      },
    });
    viewer.current = v;
    return () => {
      v.destroy();
      viewer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, data]);
  useEffect(() => {
    viewer.current?.showSelection(page, selection);
    viewer.current?.goToPage(page);
  }, [page, selection, nonce]);
  if (!data.startsWith("data:")) return <UnsupportedView path={path} />;
  return (
    <div className="pdf-ai-shell">
      <div className="pdf-container" ref={ref} />
      <PdfAiOverlay hostRef={ref} path={path} title={file.basename} />
    </div>
  );
}

/** Audio and video files open in a player, like Obsidian's audio / video views. */
function MediaLeaf({ path, kind }: { path: string; kind: "audio" | "video" }) {
  const file = vault.getFileByPath(path)!;
  const src = vault.read(file);
  if (!src.startsWith("data:")) return <UnsupportedView path={path} />;
  return (
    <div className={kind === "audio" ? "audio-container" : "video-container"}>
      {kind === "audio" ? <audio controls src={src} /> : <video controls src={src} />}
    </div>
  );
}

function ViewHeader({ ctx }: { ctx: ViewContext }) {
  const { tab } = ctx;
  const path = tab.view.path ?? "";
  const file = vault.getFileByPath(path);
  const parents = dirname(path) ? dirname(path).split("/") : [];
  const isMd = tab.view.type === "markdown";
  const isOutline = tab.view.type === "outline";
  const mode = (tab.view.mode as ViewMode) ?? settings.get().defaultMode;
  const reading = mode === "reading";

  const toggleReading = () => {
    if (reading) setTabMode(tab.id, ((tab.view.lastEditMode as ViewMode) ?? settings.get().defaultMode) as ViewMode);
    else {
      layout.updateViewState(tab.id, { lastEditMode: mode });
      setTabMode(tab.id, "reading");
    }
  };

  const more = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const items: MenuItem[] = [];
    if (isMd) {
      items.push(
        { title: reading ? "Editing view" : "Reading view", icon: reading ? <Pencil /> : <BookOpen />, hotkey: formatHotkey("Mod+E"), onClick: toggleReading },
        { title: "Source mode", icon: <Code2 />, checked: mode === "source", disabled: reading, onClick: () => setTabMode(tab.id, mode === "source" ? "live" : "source") },
        { separator: true },
      );
    }
    if (isOutline) {
      items.push(
        { title: "불릿 / 보드 전환", icon: <LayoutGrid />, onClick: () => toggleOutlineViewMode(path) },
        { title: "Markdown 노트로 내보내기", icon: <FileOutput />, onClick: () => exportOutline(path) },
        { separator: true },
      );
    }
    items.push(
      { title: "Split right", icon: <SquareSplitHorizontal />, onClick: () => layout.splitTab(tab.id, "right") },
      { title: "Split down", icon: <SquareSplitVertical />, onClick: () => layout.splitTab(tab.id, "down") },
      { title: "Open in new tab", icon: <FilePlus2 />, onClick: () => layout.duplicateTab(tab.id) },
      { separator: true },
      {
        title: "Rename...",
        icon: <Pencil />,
        hotkey: "F2",
        onClick: () => {
          const el = document.querySelector(".workspace-leaf.mod-active .inline-title") as HTMLElement | null;
          el?.focus();
        },
      },
      {
        title: "Move file to...",
        icon: <FolderInput />,
        onClick: () => window.dispatchEvent(new CustomEvent("run-command", { detail: "move" })),
      },
      {
        title: "Copy path",
        icon: <Link />,
        onClick: () => {
          void navigator.clipboard?.writeText(path);
          notice("Path copied to clipboard");
        },
      },
      {
        title: "Reveal file in navigation",
        icon: <PanelLeft />,
        onClick: () => {
          settings.set({ leftOpen: true, leftTab: "files" });
          explorer.reveal(path);
          explorer.clickSelect(path, {});
        },
      },
      ...(isMd ? ([{ title: "Find...", icon: <Search />, hotkey: formatHotkey("Mod+F"), onClick: () => window.dispatchEvent(new CustomEvent("run-command", { detail: "find" })) }] as MenuItem[]) : []),
      { separator: true },
      {
        title: "Delete file",
        icon: <Trash2 />,
        warning: true,
        onClick: async () => {
          if (!file) return;
          if (settings.get().confirmDelete) {
            const r = await openConfirm({ title: "Delete file", message: `Are you sure you want to delete "${file.basename}"?`, confirmText: "Delete", warning: true });
            if (!r.ok) return;
          }
          vault.trash(file);
        },
      },
    );
    openMenu({ x: r.right - 220, y: r.bottom + 4 }, items);
  };

  return (
    <div className="view-header">
      <div className="view-header-left">
        <div className="view-header-nav-buttons">
          <button className={cx("clickable-icon", !tab.back.length && "is-disabled")} aria-label="Navigate back" title="Navigate back" disabled={!tab.back.length} onClick={() => layout.goBack(tab.id)}>
            <ArrowLeft />
          </button>
          <button className={cx("clickable-icon", !tab.forward.length && "is-disabled")} aria-label="Navigate forward" title="Navigate forward" disabled={!tab.forward.length} onClick={() => layout.goForward(tab.id)}>
            <ArrowRight />
          </button>
        </div>
      </div>
      <div className="view-header-title-container">
        <div className="view-header-title-parent">
          {parents.map((p, i) => (
            <span key={i}>
              <span
                className="view-header-breadcrumb"
                onClick={() => {
                  const folder = parents.slice(0, i + 1).join("/");
                  settings.set({ leftOpen: true, leftTab: "files" });
                  explorer.reveal(folder + "/x");
                  explorer.setFocused(folder);
                }}
              >
                {p}
              </span>
              <span className="view-header-breadcrumb-separator">/</span>
            </span>
          ))}
        </div>
        <div className="view-header-title">{file ? file.basename : path}</div>
      </div>
      <div className="view-actions">
        {isMd && (
          <button className="clickable-icon view-action" aria-label={reading ? "Currently in reading view. Click to edit" : "Currently editing. Click to switch to reading view"} title={reading ? "Edit (Ctrl+E)" : "Reading view (Ctrl+E)"} onClick={toggleReading}>
            {reading ? <Pencil /> : <BookOpen />}
          </button>
        )}
        {isOutline && (
          <button className="clickable-icon view-action" aria-label="불릿 / 보드 전환" title="불릿 / 보드 전환" onClick={() => toggleOutlineViewMode(path)}>
            <LayoutGrid />
          </button>
        )}
        <button className="clickable-icon view-action" aria-label="More options" title="More options" onClick={more}>
          <EllipsisVertical />
        </button>
      </div>
    </div>
  );
}

function EmptyView({ tabId }: { tabId: string }) {
  const actions = [
    { label: "Create new note", hotkey: "Mod+N", run: () => createNewNote("current") },
    { label: "Go to file", hotkey: "Mod+O", run: openQuickSwitcher },
    { label: "See recent files", hotkey: "Mod+O", run: openQuickSwitcher },
    { label: "Close", hotkey: "", run: () => layout.closeTab(tabId) },
  ];
  return (
    <div className="workspace-leaf-content" data-type="empty">
      <div className="view-header">
        <div className="view-header-title-container">
          <div className="view-header-title">New tab</div>
        </div>
      </div>
      <div className="view-content">
        <div className="empty-state">
          <div className="empty-state-container">
            <div className="empty-state-title">No file is open</div>
            <div className="empty-state-action-list">
              {actions.map((a) => (
                <div key={a.label} className="empty-state-action" onClick={a.run}>
                  {a.label}
                  {a.hotkey && ` (${formatHotkey(a.hotkey)})`}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function UnsupportedView({ path }: { path: string }) {
  const file = vault.getFileByPath(path)!;
  const text = vault.read(file);
  const printable = !/[\u0000-\u0008]/.test(text) && !text.startsWith("data:");
  return (
    <div className="unsupported-view">
      <div className="unsupported-note">
        <Eye size={14} /> <b>.{file.extension}</b> 파일은 이 목업에서 읽기 전용 원문으로만 보여 줍니다.
      </div>
      {printable ? <pre className="unsupported-raw">{text}</pre> : <div className="empty-state-title">Binary file</div>}
    </div>
  );
}

export function exportOutline(path: string) {
  const f = vault.getFileByPath(path);
  if (!f) return;
  const { project } = readOutlineText(vault.read(f), f.basename);
  if (project) createSiblingFile(vault, f, `${f.basename}.md`, toOutlineText(project.rootNodes));
}
