import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileOutput, ArrowLeft, ArrowRight, Bookmark, BookMarked, BookOpen, MoreHorizontal, FilePlus2, FolderInput, Highlighter, Link, ListFilter, MessageCircle, MessageSquarePlus, Pencil, PanelLeft, Scan, Search, SquareSplitHorizontal, SquareSplitVertical, Trash2, Code2, Eye, X } from "lucide-react";
import { MarkdownView, embedFor, type ViewMode } from "@just-demo/editor";
import { OutlineLeaf } from "../outline/OutlineLeaf";
import { OUTLINE_CODE_BLOCK, mountOutlineEmbed } from "../outline/outline-embed";
import { createSiblingFile, readOutlineText } from "../outline/outline-document";
import { toOutlineText } from "@vibe/outliner/core";
import type { ViewContext } from "@just-demo/tab-layout";
import { dirname } from "@just-demo/vault";
import { cx, notice, openConfirm, openMenu, type MenuItem } from "@just-demo/ui";
import { activeEditor, createNewNote, explorer, getWritingTab, layout, openLinkText, openSearch, setTabMode, settings, tabRequests, ui, useLive, useStore, vault } from "./store";
import { formatHotkey, openQuickSwitcher } from "./commands";
import {
  EditorReferencesSection,
  EditorSelectionBar,
  EditorWordCountBadge,
} from "../jenni/EditorChrome";
import { EditorCommentLayer } from "../jenni/CommentOverlay";
import { EditorSlotMemoLayer } from "../jenni/SlotMemoOverlay";
import { DocActionBar } from "../jenni/TopDocHeader";
import { BreadcrumbBar } from "../jenni/BreadcrumbBar";
import { DocRemindButton } from "../jenni/FileTreeProbe";
import { EditorZoomBreadcrumb, ScaffoldSidebar, sectionZoomStore } from "../jenni/ScaffoldSidebar";
import { WebViewerLeaf } from "../jenni/WebViewerLeaf";
import { SourceReaderPanel } from "../jenni/SourceReaderPanel";
import {
  commentsStore,
  openNewCommentPopover,
  openThreadPopover,
  type CommentAuthorRole,
} from "../jenni/comments-store";
import { avatarStore } from "../jenni/avatar-store";
import { addChatContextChip, addChatImageAttachment, jenniUi, openCitationPopover, type SourceOrigin } from "../jenni/store";
import { bookmarksStore, toggleBookmark } from "../jenni/tab-groups-store";
import {
  HARVEST_CLIP_MIME,
  addPdfHighlightMark,
  clearActiveHarvestDrag,
  harvestToLibrary,
  hasHarvestDrag,
  matchLibraryOrMediaForFile,
  pdfHighlightStore,
  readHarvestDragPayload,
  readwisePrefsStore,
  removePdfHighlightMark,
  resolveHarvestTargetDocPath,
  saveClipImageToVault,
  setActiveHarvestDrag,
  setReadwisePrefs,
  updatePdfHighlightMark,
  type HarvestClipDragPayload,
  type PdfHighlightMark,
  type PdfHighlightRectPct,
} from "../jenni/doc-library-store";
import { ReadwiseHighlightPopover } from "../jenni/ReadwiseHighlightPopover";
import { inboxFilterStore, openInboxForSource } from "../jenni/ReadwiseNotebookPanel";
import type { CitationItem } from "../jenni/types";
import { PdfSourceLeaf } from "../jenni/PdfSourceLeaf";
import { useInlineGhost } from "../jenni/useInlineGhost";

function useVaultStructureVersion() {
  const versionRef = useRef(0);
  return useLive(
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
          tabPassageId={typeof tab.view.passageId === "string" ? tab.view.passageId : undefined}
          tabOrigin={(tab.view.origin as SourceOrigin | undefined) ?? null}
          onCloseTab={() => layout.closeTab(tab.id)}
        />
      </div>
    );
  }
  const path = tab.view.path ?? "";
  const file = vault.getFileByPath(path);
  const isMd = tab.view.type === "markdown";
  if (tab.view.type === "pdf" && file && vault.read(file).startsWith("data:")) {
    const { nav, more } = viewHeaderParts(ctx);
    return (
      <div className="workspace-leaf-content" data-type="pdf">
        <PdfSourceLeaf
          key={path}
          path={path}
          page={(tab.view.page as number) ?? 1}
          selection={tab.view.selection as string | null | undefined}
          nonce={tab.view.nonce as number | undefined}
          leading={tab.back.length || tab.forward.length ? nav : null}
          trailing={more}
        />
      </div>
    );
  }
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
        ) : tab.view.type === "audio" || tab.view.type === "video" ? (
          <MediaLeaf path={path} kind={tab.view.type} />
        ) : tab.view.type === "outline" ? (
          <OutlineTabLeaf key={path} ctx={ctx} path={path} />
        ) : tab.view.type === "image" ? (
          <ImageLeaf path={path} />
        ) : (
          <UnsupportedView path={path} />
        )}
      </div>
    </div>
  );
}

const useCloseScaffold = (tabId: string) => useCallback(() => layout.updateViewState(tabId, { scaffoldOpen: false }), [tabId]);

/** True when this tab sits in a secondary (right/bottom) split pane rather than the primary left document pane. */
function isSecondarySplitTab(tabId: string): boolean {
  const groups = layout.getGroups();
  if (groups.length <= 1) return false;
  const primaryGroup = groups[0];
  return !primaryGroup.tabs.some((t) => t.id === tabId);
}

function OutlineTabLeaf({ ctx, path }: { ctx: ViewContext; path: string }) {
  const defaultOpen = !isSecondarySplitTab(ctx.tab.id) && !ctx.tab.view.beside;
  const scaffoldOpen = ctx.tab.view.scaffoldOpen === undefined ? defaultOpen : ctx.tab.view.scaffoldOpen !== false;
  const closeScaffold = useCloseScaffold(ctx.tab.id);
  return (
    <div className="jenni-md-shell">
      <ScaffoldSidebar
        path={path}
        hideOutline
        open={scaffoldOpen}
        onClose={closeScaffold}
      />
      <div className="jenni-md-main">
        {!scaffoldOpen && (
          <button
            type="button"
            className="gb-scaffold-float-btn"
            title="라이브러리 · 포스트잇 사이드바 열기"
            onClick={() => layout.updateViewState(ctx.tab.id, { scaffoldOpen: true })}
          >
            <BookOpen size={14} />
            <span>자료 · 포스트잇</span>
          </button>
        )}
        <OutlineLeaf
          key={path}
          tabId={ctx.tab.id}
          path={path}
          zoom={(ctx.tab.view.zoom as string | null) ?? null}
          nonce={ctx.tab.view.nonce as number | undefined}
        />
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
  const defaultOpen = !isSecondarySplitTab(ctx.tab.id) && !ctx.tab.view.beside;
  const scaffoldOpen = ctx.tab.view.scaffoldOpen === undefined ? defaultOpen : ctx.tab.view.scaffoldOpen !== false;
  const closeScaffold = useCloseScaffold(ctx.tab.id);
  const handleHarvestDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasHarvestDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleHarvestDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const clip = readHarvestDragPayload(e.dataTransfer);
    if (!clip) return;
    e.preventDefault();
    e.stopPropagation();
    clearActiveHarvestDrag();

    const savedImgPath = clip.thumbnailDataUrl
      ? saveClipImageToVault(clip.thumbnailDataUrl, clip.title || "pdf-clip")
      : null;
    const cleanExcerpt = (clip.excerpt || clip.title).replace(/\s*\n+\s*/g, " ").trim();
    const cite = clip.sourceRef ? ` (${clip.sourceRef.replace(/\s*·\s*p\./i, ", p.")})` : "";
    const snippet = savedImgPath
      ? `![[${savedImgPath}]]\n> ${cleanExcerpt}${cite}\n`
      : `> ${cleanExcerpt}${cite}\n`;

    const view = activeEditor.api?.getEditorView();
    if (view && getWritingTab()?.view.path === path) {
      const pos = view.state.selection.main.to;
      const prefix = pos > 0 && view.state.sliceDoc(pos - 1, pos) !== "\n" ? "\n\n" : "\n";
      view.dispatch({
        changes: { from: pos, to: pos, insert: prefix + snippet },
        selection: { anchor: pos + prefix.length + snippet.length },
        scrollIntoView: true,
      });
    } else {
      const f = vault.getFileByPath(path);
      if (f) {
        const cur = vault.read(f);
        vault.modify(f, cur.trimEnd() ? `${cur.trimEnd()}\n\n${snippet}` : snippet);
      }
    }

    harvestToLibrary(
      {
        kind: clip.kind,
        origin: "user",
        title: clip.title,
        insertText: clip.insertText,
        meta: clip.sourceRef ? `발췌 · ${clip.sourceRef}` : "발췌 하이라이트",
        excerpt: clip.excerpt,
        path: clip.path,
        url: clip.url,
        page: clip.page,
        sourceRef: clip.sourceRef,
        thumbnailDataUrl: clip.thumbnailDataUrl,
      },
      { targetDocPath: path, silent: true },
    );
    notice("발췌 내용을 본문과 라이브러리에 추가했습니다.");
  };

  return (
    <div className="jenni-md-shell" ref={shellRef}>
      <ScaffoldSidebar
        path={path}
        open={scaffoldOpen}
        onClose={closeScaffold}
      />
      <div
        className={cx("jenni-md-main", isSectionZoomed && "is-section-zoomed")}
        onDragOver={handleHarvestDragOver}
        onDrop={handleHarvestDrop}
      >
        {!scaffoldOpen && (
          <button
            type="button"
            className="gb-scaffold-float-btn"
            title="Storyline 목차 열기"
            onClick={() => layout.updateViewState(ctx.tab.id, { scaffoldOpen: true })}
          >
            <ListFilter size={14} />
            <span>Storyline</span>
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
          openLink={(t, src, o) => {
            if (!o.newTab) {
              const target = t.split("#")[0]?.trim() ?? "";
              const f = target ? vault.resolveLink(target, src) : null;
              if (f) {
                const { isLibraryOrMedia, libItem } = matchLibraryOrMediaForFile(f.path, src);
                if (isLibraryOrMedia) {
                  const ext = f.extension.toLowerCase();
                  const isImg = ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext);
                  const isPdf = ext === "pdf";
                  const isVid = ["mp4", "webm", "mov", "m4v", "ogv"].includes(ext);
                  const ev = window.event as MouseEvent | undefined;
                  const view = activeEditor.api?.getEditorView();
                  const coords = view ? view.coordsAtPos(view.state.selection.main.head) : null;
                  const top = ev?.clientY ? ev.clientY + 12 : coords ? coords.bottom + 8 : 220;
                  const left = ev?.clientX ? Math.max(16, ev.clientX - 40) : coords ? coords.left : 420;
                  openCitationPopover(
                    {
                      id: libItem?.id ?? `vault-link-${f.path}`,
                      inlineLabel: libItem?.insertText ?? `[[${f.path}]]`,
                      narrativeLabel: libItem?.title ?? f.name,
                      title: libItem?.title ?? f.name,
                      authors: f.path.includes("/") ? f.path.split("/").slice(0, -1).join("/") : "볼트 자료",
                      venue:
                        libItem?.meta ??
                        (isImg ? "볼트 이미지" : isPdf ? "볼트 PDF" : isVid ? "볼트 동영상" : "볼트 자료"),
                      year: 2026,
                      type: "볼트 자료",
                      openAccess: true,
                      abstract:
                        libItem?.excerpt ||
                        `${f.path} — 아래 '임베드로 전환'을 누르면 본문에 바로 펼쳐지고, '보기'를 누르면 오른쪽 분할 탭에서 열립니다.`,
                      vaultPath: f.path,
                      url: libItem?.url,
                      previewKind: isImg ? "image" : isPdf ? "pdf" : undefined,
                    },
                    { top, left },
                  );
                  return;
                }
              }
            }
            openLinkText(t, src, o.newTab);
          }}
          openTag={(tag) => openSearch(`#${tag}`)}
          onStats={(stats) => {
            const cur = ui.get().stats;
            if (!cur || cur.words !== stats.words || cur.characters !== stats.characters) ui.set({ stats });
          }}
          onCursorLine={(cursorLine) => ui.get().cursorLine !== cursorLine && ui.set({ cursorLine })}
          onApi={(api) => (activeEditor.api = api)}
          primary={getWritingTab()?.id === ctx.tab.id}
          attachmentFolderPath={() => settings.get().attachmentFolderPath}
          convertHtml={() => settings.get().autoConvertHtml}
          customEmbedTypes={CUSTOM_EMBED_TYPES}
          customCodeBlocks={CUSTOM_CODE_BLOCKS}
          mountCustomEmbed={mountOutlineEmbed}
          footer={<EditorReferencesSection />}
        />
        <EditorCommentLayer path={path} shellRef={shellRef} />
        <EditorSlotMemoLayer path={path} shellRef={shellRef} />
        <EditorWordCountBadge />
      </div>
      <EditorSelectionBar containerRef={shellRef} />
    </div>
  );
}

export const CUSTOM_EMBED_TYPES = ["outline"];
export const CUSTOM_CODE_BLOCKS = [OUTLINE_CODE_BLOCK];

function formatMediaTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** Image viewer with Readwise + Heptabase area highlight marks, 8-way resize & direct drag-and-drop harvesting. */
function ImageLeaf({ path }: { path: string }) {
  const file = vault.getFileByPath(path)!;
  const emb = embedFor(vault, file);
  const imgRef = useRef<HTMLImageElement>(null);
  const [cropMode, setCropMode] = useState(false);
  const [dragBox, setDragBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [activeMarkPop, setActiveMarkPop] = useState<{ mark: PdfHighlightMark; top: number; left: number } | null>(null);
  const [resizingMark, setResizingMark] = useState<{ markId: string; rect: PdfHighlightRectPct } | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const hlState = useStore(pdfHighlightStore);
  const rwPrefs = useStore(readwisePrefsStore);
  const imgMarks = hlState.marks.filter((m) => m.pdfPath === path);
  const cState = useStore(commentsStore);
  const avatars = useStore(avatarStore);
  const imgThreads = cState.threads.filter((t) => t.pagePath === path && !t.resolved);

  useEffect(() => {
    if (!cropMode && !activeMarkPop) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest(".pdf-hl-pill, .rw-hl-pop-wrap, .pdf-harvest-mark")) return;
      setActiveMarkPop(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCropMode(false);
        setDragBox(null);
        setActiveMarkPop(null);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [cropMode, activeMarkPop]);

  if (!emb || emb.kind !== "image") {
    return (
      <div className="image-container">
        <div className="empty-state-title">Cannot display {file.name}</div>
      </div>
    );
  }

  const cropImageByPct = (img: HTMLImageElement, rc: PdfHighlightRectPct): string | undefined => {
    if (!img.naturalWidth || !img.naturalHeight) return undefined;
    const sx = Math.max(0, Math.floor((rc.leftPct / 100) * img.naturalWidth));
    const sy = Math.max(0, Math.floor((rc.topPct / 100) * img.naturalHeight));
    const sw = Math.max(1, Math.min(img.naturalWidth - sx, Math.ceil((rc.widthPct / 100) * img.naturalWidth)));
    const sh = Math.max(1, Math.min(img.naturalHeight - sy, Math.ceil((rc.heightPct / 100) * img.naturalHeight)));
    const off = document.createElement("canvas");
    off.width = sw;
    off.height = sh;
    const ctx = off.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    return off.toDataURL("image/png");
  };

  const startResizeMark = (
    e: React.MouseEvent,
    mark: PdfHighlightMark,
    orig: PdfHighlightRectPct,
    dir: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w",
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const img = imgRef.current;
    if (!img) return;
    const r = img.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const minPct = 3;
    let latest: PdfHighlightRectPct = { ...orig };
    setResizingMark({ markId: mark.id, rect: latest });

    const onMove = (ev: MouseEvent) => {
      const dxPct = ((ev.clientX - startX) / r.width) * 100;
      const dyPct = ((ev.clientY - startY) / r.height) * 100;
      let left = orig.leftPct;
      let top = orig.topPct;
      let right = orig.leftPct + orig.widthPct;
      let bottom = orig.topPct + orig.heightPct;

      if (dir.includes("w")) left = Math.max(0, Math.min(right - minPct, orig.leftPct + dxPct));
      if (dir.includes("e")) right = Math.min(100, Math.max(left + minPct, orig.leftPct + orig.widthPct + dxPct));
      if (dir.includes("n")) top = Math.max(0, Math.min(bottom - minPct, orig.topPct + dyPct));
      if (dir.includes("s")) bottom = Math.min(100, Math.max(top + minPct, orig.topPct + orig.heightPct + dyPct));

      latest = { leftPct: left, topPct: top, widthPct: right - left, heightPct: bottom - top };
      setResizingMark({ markId: mark.id, rect: latest });
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setResizingMark(null);
      const nextThumb = cropImageByPct(img, latest) ?? mark.thumbnailDataUrl;
      updatePdfHighlightMark(mark.id, { rects: [latest], thumbnailDataUrl: nextThumb });
      const freshRect = img.getBoundingClientRect();
      const boxLeft = freshRect.left + (latest.leftPct / 100) * freshRect.width;
      const boxBottom = freshRect.top + ((latest.topPct + latest.heightPct) / 100) * freshRect.height;
      setActiveMarkPop({
        mark: { ...mark, rects: [latest], thumbnailDataUrl: nextThumb },
        top: Math.min(window.innerHeight - 52, boxBottom + 6),
        left: Math.min(window.innerWidth - 280, Math.max(16, boxLeft)),
      });
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const finishCrop = (box: { left: number; top: number; width: number; height: number }) => {
    const img = imgRef.current;
    if (!img || box.width < 12 || box.height < 12) return;
    const r = img.getBoundingClientRect();
    const x1 = Math.max(r.left, box.left);
    const y1 = Math.max(r.top, box.top);
    const x2 = Math.min(r.right, box.left + box.width);
    const y2 = Math.min(r.bottom, box.top + box.height);
    const w = x2 - x1;
    const h = y2 - y1;
    if (w < 8 || h < 8 || !img.naturalWidth || !img.naturalHeight) return;

    const scaleX = img.naturalWidth / r.width;
    const scaleY = img.naturalHeight / r.height;
    const sx = Math.max(0, Math.floor((x1 - r.left) * scaleX));
    const sy = Math.max(0, Math.floor((y1 - r.top) * scaleY));
    const sw = Math.min(img.naturalWidth - sx, Math.ceil(w * scaleX));
    const sh = Math.min(img.naturalHeight - sy, Math.ceil(h * scaleY));

    const off = document.createElement("canvas");
    off.width = Math.max(1, sw);
    off.height = Math.max(1, sh);
    const ctx = off.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, off.width, off.height);
    const dataUrl = off.toDataURL("image/png");

    const created = addPdfHighlightMark({
      pdfPath: path,
      page: 1,
      rects: [
        {
          leftPct: Math.max(0, ((x1 - r.left) / r.width) * 100),
          topPct: Math.max(0, ((y1 - r.top) / r.height) * 100),
          widthPct: Math.min(100, (w / r.width) * 100),
          heightPct: Math.min(100, (h / r.height) * 100),
        },
      ],
      mediaKind: "image",
      title: `${file.basename} 영역 캡처`,
      excerpt: `${file.name} 영역 캡처`,
      thumbnailDataUrl: dataUrl,
    });

    setCropMode(false);
    setActiveMarkPop({
      mark: created,
      top: Math.min(window.innerHeight - 52, y2 + 6),
      left: Math.min(window.innerWidth - 280, Math.max(16, x1)),
    });
    notice("영역 하이라이트를 저장했습니다 — 그대로 드래그해 문서나 라이브러리에 끌어다 놓으세요.");
  };

  const onOverlayMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    startRef.current = { x: e.clientX, y: e.clientY };
    setDragBox({ left: e.clientX, top: e.clientY, width: 0, height: 0 });
    const onMove = (ev: MouseEvent) => {
      const s = startRef.current;
      if (!s) return;
      setDragBox({
        left: Math.min(s.x, ev.clientX),
        top: Math.min(s.y, ev.clientY),
        width: Math.abs(ev.clientX - s.x),
        height: Math.abs(ev.clientY - s.y),
      });
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const s = startRef.current;
      startRef.current = null;
      setDragBox(null);
      if (!s) return;
      finishCrop({
        left: Math.min(s.x, ev.clientX),
        top: Math.min(s.y, ev.clientY),
        width: Math.abs(ev.clientX - s.x),
        height: Math.abs(ev.clientY - s.y),
      });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const buildImgPayload = (m?: PdfHighlightMark): HarvestClipDragPayload => ({
    kind: m ? "highlight" : "image",
    title: m?.title || file.name,
    excerpt: m?.excerpt || file.name,
    insertText: `![[${path}]]`,
    path,
    sourceRef: file.name,
    thumbnailDataUrl: m?.thumbnailDataUrl ?? emb.src,
    color: m?.color ?? "yellow",
  });

  return (
    <div className="media-harvest-shell">
      <div className="media-harvest-bar">
        <button
          type="button"
          className={cx("pdf-ai-toolbar-btn", cropMode && "is-active")}
          title={cropMode ? "영역 캡처 종료 (Esc)" : "영역 캡처 (드래그해 하이라이트 생성 후 문서·라이브러리로 드래그 앤 드롭)"}
          onClick={() => {
            setActiveMarkPop(null);
            setCropMode((v) => !v);
          }}
        >
          {cropMode ? <X size={13} /> : <Scan size={13} />}
          <span>{cropMode ? "선택 종료" : "영역 캡처"}</span>
        </button>
        <button
          type="button"
          className={cx("pdf-ai-toolbar-btn", inboxFilterStore.get().sourcePath === path && "is-active")}
          title="좌측 수집함에서 이 이미지의 하이라이트만 모아보기"
          onClick={() => openInboxForSource(path, file.basename)}
        >
          <BookMarked size={13} />
          <span>수집함{imgMarks.length > 0 ? ` (${imgMarks.length})` : ""}</span>
        </button>
      </div>
      <div className="rw-split-body">
        <div className="image-container rw-split-main">
        <div className="image-harvest-stage">
          <img
            ref={imgRef}
            src={emb.src}
            alt={file.name}
            draggable={!cropMode}
            onDragStart={(e) => {
              if (cropMode) return;
              const payload = buildImgPayload();
              setActiveHarvestDrag(payload);
              e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
              e.dataTransfer.setData("text/plain", `![[${path}]]`);
              e.dataTransfer.effectAllowed = "copy";
            }}
            onDragEnd={() => clearActiveHarvestDrag()}
          />
          {(imgMarks.length > 0 || imgThreads.length > 0) && (
            <div className="pdf-harvest-marks-layer">
              {imgMarks.map((m) =>
                m.rects.map((origRc, idx) => {
                  const rc = resizingMark && resizingMark.markId === m.id && idx === 0 ? resizingMark.rect : origRc;
                  const isSelected = activeMarkPop?.mark.id === m.id || resizingMark?.markId === m.id;
                  return (
                    <div
                      key={`${m.id}-${idx}`}
                      className={cx("pdf-harvest-mark is-area", `mod-${m.color ?? "yellow"}`, isSelected && "is-selected")}
                      style={{
                        left: `${rc.leftPct}%`,
                        top: `${rc.topPct}%`,
                        width: `${rc.widthPct}%`,
                        height: `${rc.heightPct}%`,
                      }}
                      draggable={!resizingMark}
                      title="드래그해 문서·라이브러리로 끌어다 놓기 · 모서리 핸들로 크기 재조정"
                      onDragStart={(e) => {
                        if (resizingMark) {
                          e.preventDefault();
                          return;
                        }
                        e.stopPropagation();
                        setActiveMarkPop(null);
                        const payload = buildImgPayload(m);
                        setActiveHarvestDrag(payload);
                        e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
                        e.dataTransfer.setData("text/plain", `![[${path}]]`);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onDragEnd={() => clearActiveHarvestDrag()}
                      onClick={(e) => {
                        e.stopPropagation();
                        const r = e.currentTarget.getBoundingClientRect();
                        setActiveMarkPop({
                          mark: m,
                          top: Math.min(window.innerHeight - 52, r.bottom + 6),
                          left: Math.min(window.innerWidth - 280, Math.max(16, r.left)),
                        });
                      }}
                    >
                      {(["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const).map((dir) => (
                        <span
                          key={dir}
                          className={cx("pdf-mark-handle", `is-${dir}`)}
                          draggable={false}
                          onMouseDown={(e) => startResizeMark(e, m, rc, dir)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      ))}
                    </div>
                  );
                }),
              )}
              {imgThreads.map((thread, tIdx) => {
                const matchedMark = thread.nodeId ? imgMarks.find((m) => m.id === thread.nodeId) : undefined;
                const rc = matchedMark?.rects[0];
                const leftPct = rc ? Math.min(95, rc.leftPct + rc.widthPct) : 92;
                const topPct = rc ? Math.max(2, rc.topPct) : Math.min(88, 6 + tIdx * 10);
                const leadRole: CommentAuthorRole = thread.replies[0]?.authorRole ?? "user";
                const replyCount = thread.replies.length;
                const isActive =
                  cState.selectedThreadId === thread.id ||
                  cState.activePopover?.threadId === thread.id ||
                  cState.focusedThreadId === thread.id;
                const isPopoverOpen = cState.activePopover?.threadId === thread.id;
                const working = cState.workingByThread[thread.id];
                return (
                  <button
                    key={thread.id}
                    type="button"
                    data-pin-thread={thread.id}
                    className={cx(
                      "fg-canvas-pin",
                      isActive && "is-active",
                      isPopoverOpen && "is-popover-open",
                      working && "is-working",
                    )}
                    style={{
                      position: "absolute",
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      transform: "translate(-50%, -35%)",
                      pointerEvents: "auto",
                      zIndex: 8,
                    }}
                    title={
                      working
                        ? `${working.author}: ${working.step}`
                        : `#${thread.pinNumber ?? ""} · ${thread.replies[0]?.author ?? "Comment"} (${replyCount})`
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveMarkPop(null);
                      const r = e.currentTarget.getBoundingClientRect();
                      openThreadPopover(thread.id, { top: r.top, left: r.left, right: r.right, bottom: r.bottom });
                      if (settings.get().rightOpen && jenniUi.get().rightPanelMode === "comments") {
                        const row = document.querySelector<HTMLElement>(`[data-comment-row="${thread.id}"]`);
                        row?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                      }
                    }}
                  >
                    <span className={cx("fg-avatar", `mod-${leadRole}`, "is-sm")} aria-hidden="true">
                      <img src={avatars[leadRole]} alt="" className="fg-avatar-img" />
                    </span>
                    {replyCount > 1 && <span className="fg-canvas-pin-count">{replyCount}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        </div>
      </div>
      {cropMode && (
        <div className="pdf-ai-capture-overlay" onMouseDown={onOverlayMouseDown}>
          {dragBox && dragBox.width > 2 && dragBox.height > 2 && (
            <div
              className="pdf-ai-capture-rect"
              style={{ left: dragBox.left, top: dragBox.top, width: dragBox.width, height: dragBox.height }}
            />
          )}
        </div>
      )}
      {activeMarkPop && (
        <ReadwiseHighlightPopover
          markId={activeMarkPop.mark.id}
          top={activeMarkPop.top}
          left={activeMarkPop.left}
          onClose={() => setActiveMarkPop(null)}
          onQuoteToChat={(m) => {
            addChatContextChip({
              kind: "quote",
              label: `${file.name} (영역)`,
              path,
              detail: `${file.name} 영역 캡처${m.note ? `\n메모: ${m.note}` : ""}`,
            });
            addChatImageAttachment({
              dataUrl: m.thumbnailDataUrl ?? emb.src,
              label: `${file.name} (영역)`,
              path,
            });
            notice("AI 채팅 입력창에 인라인 칩으로 추가했습니다.");
          }}
          onComment={(m, rect) => {
            setActiveMarkPop(null);
            openNewCommentPopover({
              pagePath: path,
              targetKind: "node",
              nodeId: m.id,
              quote: m.title || `${file.name} 영역 캡처`,
              rect: { top: rect.top, left: rect.left, right: rect.left + 160, bottom: rect.top + 24 },
            });
          }}
        />
      )}
    </div>
  );
}

/** Audio and video files open in a player with Readwise persistent timestamp highlights & H shortcut. */
function MediaLeaf({ path, kind }: { path: string; kind: "audio" | "video" }) {
  const file = vault.getFileByPath(path)!;
  const src = vault.read(file);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const hlState = useStore(pdfHighlightStore);
  const rwPrefs = useStore(readwisePrefsStore);
  const mediaMarks = hlState.marks.filter((m) => m.pdfPath === path);

  const captureMoment = () => {
    const el = kind === "video" ? videoRef.current : audioRef.current;
    const sec = el?.currentTime ?? 0;
    const stamp = formatMediaTime(sec);
    let thumb: string | undefined;
    if (kind === "video" && videoRef.current && videoRef.current.videoWidth > 0) {
      try {
        const v = videoRef.current;
        const c = document.createElement("canvas");
        const scale = Math.min(1, 480 / v.videoWidth);
        c.width = Math.max(1, Math.round(v.videoWidth * scale));
        c.height = Math.max(1, Math.round(v.videoHeight * scale));
        c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
        thumb = c.toDataURL("image/png");
      } catch {
        /* ignore */
      }
    }
    addPdfHighlightMark({
      pdfPath: path,
      page: 1,
      rects: [],
      mediaKind: kind,
      timestampSec: sec,
      timestampLabel: stamp,
      title: `${file.basename} (${stamp})`,
      excerpt: `${file.name} ${stamp} 구간 하이라이트`,
      thumbnailDataUrl: thumb,
    });
    notice(`${stamp} 지점을 Readwise 하이라이트로 저장했습니다 (H).`);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        captureMoment();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, kind]);

  if (!src.startsWith("data:")) return <UnsupportedView path={path} />;

  const seekTo = (sec?: number) => {
    if (sec === undefined) return;
    const el = kind === "video" ? videoRef.current : audioRef.current;
    if (el) {
      el.currentTime = sec;
      void el.play().catch(() => {});
    }
  };

  return (
    <div className="media-harvest-shell">
      <div className="media-harvest-bar">
        <button
          type="button"
          className="pdf-ai-toolbar-btn"
          title={kind === "video" ? "현재 재생 프레임 하이라이트 저장 (H)" : "현재 재생 시점 하이라이트 저장 (H)"}
          onClick={captureMoment}
        >
          <Scan size={13} />
          <span>{kind === "video" ? "프레임 하이라이트 (H)" : "구간 하이라이트 (H)"}</span>
        </button>
        <button
          type="button"
          className={cx("pdf-ai-toolbar-btn", inboxFilterStore.get().sourcePath === path && "is-active")}
          title="좌측 수집함에서 이 미디어의 하이라이트만 모아보기"
          onClick={() => openInboxForSource(path, file.basename)}
        >
          <BookMarked size={13} />
          <span>수집함{mediaMarks.length > 0 ? ` (${mediaMarks.length})` : ""}</span>
        </button>
      </div>
      <div className="rw-split-body">
        <div className="rw-split-main rw-media-col">
          <div className={kind === "audio" ? "audio-container" : "video-container"}>
            {kind === "audio" ? <audio ref={audioRef} controls src={src} /> : <video ref={videoRef} controls src={src} />}
          </div>
          {mediaMarks.length > 0 && (
            <div className="media-captured-strip">
              {mediaMarks.map((m) => {
                const stamp = m.timestampLabel ?? "00:00";
                const payload: HarvestClipDragPayload = {
                  kind: "highlight",
                  title: m.title || `${file.basename} (${stamp})`,
                  excerpt: m.excerpt,
                  insertText: `[[${path}]] (${stamp})`,
                  path,
                  sourceRef: `${file.name} · ${stamp}`,
                  thumbnailDataUrl: m.thumbnailDataUrl,
                };
                return (
                  <div
                    key={m.id}
                    className="media-captured-chip"
                    draggable
                    title="클릭: 해당 시점으로 이동 · 드래그: 문서·라이브러리로 인용"
                    onClick={() => seekTo(m.timestampSec)}
                    onDragStart={(e) => {
                      setActiveHarvestDrag(payload);
                      e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
                      e.dataTransfer.setData("text/plain", payload.insertText);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onDragEnd={() => clearActiveHarvestDrag()}
                  >
                    {m.thumbnailDataUrl && <img src={m.thumbnailDataUrl} alt={stamp} className="media-captured-thumb" />}
                    <span className="media-captured-stamp">{stamp}</span>
                    <button
                      type="button"
                      className="pdf-hl-ico-btn"
                      title="삭제"
                      onClick={(e) => {
                        e.stopPropagation();
                        removePdfHighlightMark(m.id);
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Back/forward and the ⋮ menu of a tab, for the header it is shown in. */
function viewHeaderParts(ctx: ViewContext) {
  const { tab } = ctx;
  const path = tab.view.path ?? "";
  const file = vault.getFileByPath(path);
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

  const openMore = (e: React.MouseEvent) => {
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
        { title: "Markdown 노트로 내보내기", icon: <FileOutput />, onClick: () => exportOutline(path) },
        { separator: true },
      );
    }
    items.push(
      { title: "오른쪽으로 분할", icon: <SquareSplitHorizontal />, onClick: () => layout.splitTab(tab.id, "right") },
      { title: "아래로 분할", icon: <SquareSplitVertical />, onClick: () => layout.splitTab(tab.id, "down") },
      { title: "새 탭에서 복제", icon: <FilePlus2 />, onClick: () => layout.duplicateTab(tab.id) },
      { separator: true },
      {
        title: bookmarksStore.get().paths.includes(path) ? "책갈피에서 제거" : "책갈피에 추가",
        icon: <Bookmark fill={bookmarksStore.get().paths.includes(path) ? "currentColor" : "none"} />,
        onClick: () => {
          const added = toggleBookmark(path);
          const name = path.split("/").pop() ?? path;
          notice(added ? `"${name}"을(를) 책갈피에 추가했습니다.` : `"${name}" 책갈피를 해제했습니다.`);
        },
      },
      {
        title: "이름 바꾸기...",
        icon: <Pencil />,
        hotkey: "F2",
        onClick: () => {
          const el = document.querySelector(".workspace-leaf.mod-active .inline-title") as HTMLElement | null;
          el?.focus();
        },
      },
      {
        title: "파일 이동...",
        icon: <FolderInput />,
        onClick: () => window.dispatchEvent(new CustomEvent("run-command", { detail: "move" })),
      },
      {
        title: "경로 복사",
        icon: <Link />,
        onClick: () => {
          void navigator.clipboard?.writeText(path);
          notice("경로가 복사되었습니다");
        },
      },
      {
        title: "탐색기에서 위치 보기",
        icon: <PanelLeft />,
        onClick: () => {
          settings.set({ leftOpen: true, leftTab: "files" });
          explorer.reveal(path);
          explorer.clickSelect(path, {});
        },
      },
      ...(isMd ? ([{ title: "문서 내 찾기...", icon: <Search />, hotkey: formatHotkey("Mod+F"), onClick: () => window.dispatchEvent(new CustomEvent("run-command", { detail: "find" })) }] as MenuItem[]) : []),
      { separator: true },
      {
        title: "파일 삭제",
        icon: <Trash2 />,
        warning: true,
        onClick: async () => {
          if (!file) return;
          if (settings.get().confirmDelete) {
            const r = await openConfirm({ title: "파일 삭제", message: `"${file.basename}" 파일을 삭제할까요?`, confirmText: "삭제", warning: true });
            if (!r.ok) return;
          }
          vault.trash(file);
        },
      },
    );
    openMenu({ x: r.right - 220, y: r.bottom + 4 }, items);
  };

  const nav = (
        <div className="view-header-nav-buttons">
          <button className={cx("clickable-icon", !tab.back.length && "is-disabled")} aria-label="뒤로" title="뒤로" disabled={!tab.back.length} onClick={() => layout.goBack(tab.id)}>
            <ArrowLeft />
          </button>
          <button className={cx("clickable-icon", !tab.forward.length && "is-disabled")} aria-label="앞으로" title="앞으로" disabled={!tab.forward.length} onClick={() => layout.goForward(tab.id)}>
            <ArrowRight />
          </button>
        </div>
  );
  const more = (
        <button className="clickable-icon view-action" aria-label="더 보기" title="더 보기" onClick={openMore}>
          <MoreHorizontal />
        </button>
  );
  return { file, path, isMd, isOutline, reading, toggleReading, nav, more };
}

function ViewHeader({ ctx }: { ctx: ViewContext }) {
  const { path, isMd, reading, toggleReading, nav, more } = viewHeaderParts(ctx);
  const bm = useStore(bookmarksStore);
  const bookmarked = Boolean(path && bm.paths.includes(path));

  return (
    <div className="view-header">
      <div className="view-header-left">
        {nav}
      </div>
      <div className="view-header-title-container">
        <BreadcrumbBar path={path} tabId={ctx.tab.id} />
      </div>
      <div className="view-actions">
        {path && (
          <button
            className={cx("clickable-icon view-action", bookmarked && "is-active")}
            aria-label={bookmarked ? "책갈피에서 제거" : "책갈피에 추가"}
            title={bookmarked ? "책갈피에서 제거" : "책갈피에 추가"}
            onClick={() => {
              const added = toggleBookmark(path);
              const name = path.split("/").pop() ?? path;
              notice(added ? `"${name}"을(를) 책갈피에 추가했습니다.` : `"${name}" 책갈피를 해제했습니다.`);
            }}
          >
            <Bookmark fill={bookmarked ? "currentColor" : "none"} />
          </button>
        )}
        <DocRemindButton path={path} />
        {isMd && (
          <button className="clickable-icon view-action" aria-label={reading ? "Currently in reading view. Click to edit" : "Currently editing. Click to switch to reading view"} title={reading ? "Edit (Ctrl+E)" : "Reading view (Ctrl+E)"} onClick={toggleReading}>
            {reading ? <Pencil /> : <BookOpen />}
          </button>
        )}
        {more}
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
