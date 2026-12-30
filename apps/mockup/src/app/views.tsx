import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileOutput, ArrowLeft, ArrowRight, BookOpen, EllipsisVertical, FilePlus2, FolderInput, Highlighter, Link, ListFilter, MessageCircle, MessageSquarePlus, Pencil, PanelLeft, Scan, Search, SquareSplitHorizontal, SquareSplitVertical, Trash2, Code2, Eye, X } from "lucide-react";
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
import {
  HARVEST_CLIP_MIME,
  addPdfHighlightMark,
  clearActiveHarvestDrag,
  harvestToLibrary,
  hasHarvestDrag,
  matchLibraryOrMediaForFile,
  pdfHighlightStore,
  readHarvestDragPayload,
  removePdfHighlightMark,
  resolveHarvestTargetDocPath,
  saveClipImageToVault,
  setActiveHarvestDrag,
  updatePdfHighlightColor,
  type HarvestClipDragPayload,
  type PdfHighlightColor,
  type PdfHighlightMark,
} from "../jenni/doc-library-store";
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

const HL_COLORS: Array<{ id: PdfHighlightColor; label: string }> = [
  { id: "yellow", label: "노란 형광펜" },
  { id: "green", label: "초록 형광펜" },
  { id: "blue", label: "파란 형광펜" },
];

/** Image viewer with Heptabase-style area highlight marks + direct drag-and-drop harvesting. */
function ImageLeaf({ path }: { path: string }) {
  const file = vault.getFileByPath(path)!;
  const emb = embedFor(vault, file);
  const imgRef = useRef<HTMLImageElement>(null);
  const [cropMode, setCropMode] = useState(false);
  const [dragBox, setDragBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [activeMarkPop, setActiveMarkPop] = useState<{ mark: PdfHighlightMark; top: number; left: number } | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const hlState = useStore(pdfHighlightStore);
  const imgMarks = hlState.marks.filter((m) => m.pdfPath === path);
  const cState = useStore(commentsStore);
  const avatars = useStore(avatarStore);
  const imgThreads = cState.threads.filter((t) => t.pagePath === path && !t.resolved);

  useEffect(() => {
    if (!cropMode && !activeMarkPop) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest(".pdf-hl-pill, .pdf-harvest-mark")) return;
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
      color: "yellow",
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
      </div>
      <div className="image-container">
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
                m.rects.map((rc, idx) => (
                  <div
                    key={`${m.id}-${idx}`}
                    className={cx("pdf-harvest-mark is-area", `mod-${m.color ?? "yellow"}`)}
                    style={{
                      left: `${rc.leftPct}%`,
                      top: `${rc.topPct}%`,
                      width: `${rc.widthPct}%`,
                      height: `${rc.heightPct}%`,
                    }}
                    draggable
                    title="드래그해 문서·라이브러리로 끌어다 놓기 (클릭: 옵션)"
                    onDragStart={(e) => {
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
                  />
                )),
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
      {activeMarkPop &&
        createPortal(
          <div
            className="pdf-hl-pill"
            style={{ top: activeMarkPop.top, left: activeMarkPop.left }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="pdf-hl-dots">
              {HL_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={cx(
                    "pdf-hl-dot",
                    `mod-${c.id}`,
                    (activeMarkPop.mark.color ?? "yellow") === c.id && "is-active",
                  )}
                  title={c.label}
                  onClick={() => {
                    updatePdfHighlightColor(activeMarkPop.mark.id, c.id);
                    setActiveMarkPop((prev) =>
                      prev ? { ...prev, mark: { ...prev.mark, color: c.id } } : null,
                    );
                  }}
                />
              ))}
            </div>
            <span className="pdf-hl-sep" />
            <button
              type="button"
              className="pdf-hl-btn"
              onClick={() => {
                const m = activeMarkPop.mark;
                addChatContextChip({
                  kind: "quote",
                  label: `${file.name} (영역)`,
                  path,
                  detail: `${file.name} 영역 캡처`,
                });
                addChatImageAttachment({
                  dataUrl: m.thumbnailDataUrl ?? emb.src,
                  label: `${file.name} (영역)`,
                  path,
                });
                setActiveMarkPop(null);
                notice("AI 채팅 입력창에 인라인 칩으로 추가했습니다.");
              }}
            >
              <MessageCircle size={15} strokeWidth={1.75} />
              <span>채팅에서 인용</span>
            </button>
            <button
              type="button"
              className="pdf-hl-btn"
              onClick={() => {
                const { mark, top, left } = activeMarkPop;
                setActiveMarkPop(null);
                openNewCommentPopover({
                  pagePath: path,
                  targetKind: "node",
                  nodeId: mark.id,
                  quote: mark.title || `${file.name} 영역 캡처`,
                  rect: { top, left, right: left + 160, bottom: top + 24 },
                });
              }}
            >
              <MessageSquarePlus size={15} strokeWidth={1.75} />
              <span>코멘트</span>
            </button>
            <button
              type="button"
              className="pdf-hl-ico-btn is-danger"
              title="하이라이트 삭제"
              onClick={() => {
                removePdfHighlightMark(activeMarkPop.mark.id);
                setActiveMarkPop(null);
              }}
            >
              <Trash2 size={15} strokeWidth={1.75} />
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Audio and video files open in a player with draggable frame/moment capture (Heptabase spec). */
function MediaLeaf({ path, kind }: { path: string; kind: "audio" | "video" }) {
  const file = vault.getFileByPath(path)!;
  const src = vault.read(file);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [clips, setClips] = useState<Array<{ id: string; stamp: string; sec: number; thumb?: string }>>([]);
  if (!src.startsWith("data:")) return <UnsupportedView path={path} />;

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
    setClips((prev) => [{ id: `mc-${Date.now()}`, stamp, sec, thumb }, ...prev]);
    notice(`${stamp} 지점을 캡처했습니다 — 카드를 드래그해 문서나 라이브러리에 끌어다 놓으세요.`);
  };

  return (
    <div className="media-harvest-shell">
      <div className="media-harvest-bar">
        <button
          type="button"
          className="pdf-ai-toolbar-btn"
          title={kind === "video" ? "현재 재생 프레임 캡처 (드래그해 문서·라이브러리에 끌어다 놓기)" : "현재 재생 시점 캡처"}
          onClick={captureMoment}
        >
          <Scan size={13} />
          <span>{kind === "video" ? "프레임 캡처" : "구간 캡처"}</span>
        </button>
      </div>
      <div className={kind === "audio" ? "audio-container" : "video-container"}>
        {kind === "audio" ? <audio ref={audioRef} controls src={src} /> : <video ref={videoRef} controls src={src} />}
      </div>
      {clips.length > 0 && (
        <div className="media-captured-strip">
          {clips.map((c) => {
            const payload: HarvestClipDragPayload = {
              kind: "highlight",
              title: `${file.basename} (${c.stamp})`,
              excerpt: `${file.name} ${c.stamp} 구간`,
              insertText: `[[${path}]] (${c.stamp})`,
              path,
              sourceRef: `${file.name} · ${c.stamp}`,
              thumbnailDataUrl: c.thumb,
            };
            return (
              <div
                key={c.id}
                className="media-captured-chip"
                draggable
                title="드래그해 문서·라이브러리·AI 채팅으로 끌어다 놓기"
                onDragStart={(e) => {
                  setActiveHarvestDrag(payload);
                  e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
                  e.dataTransfer.setData("text/plain", payload.insertText);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onDragEnd={() => clearActiveHarvestDrag()}
              >
                {c.thumb && <img src={c.thumb} alt={c.stamp} className="media-captured-thumb" />}
                <span className="media-captured-stamp">{c.stamp}</span>
                <button
                  type="button"
                  className="pdf-hl-ico-btn"
                  title="삭제"
                  onClick={() => setClips((prev) => prev.filter((x) => x.id !== c.id))}
                >
                  <X size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}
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

  const nav = (
        <div className="view-header-nav-buttons">
          <button className={cx("clickable-icon", !tab.back.length && "is-disabled")} aria-label="Navigate back" title="Navigate back" disabled={!tab.back.length} onClick={() => layout.goBack(tab.id)}>
            <ArrowLeft />
          </button>
          <button className={cx("clickable-icon", !tab.forward.length && "is-disabled")} aria-label="Navigate forward" title="Navigate forward" disabled={!tab.forward.length} onClick={() => layout.goForward(tab.id)}>
            <ArrowRight />
          </button>
        </div>
  );
  const more = (
        <button className="clickable-icon view-action" aria-label="More options" title="More options" onClick={openMore}>
          <EllipsisVertical />
        </button>
  );
  return { file, path, isMd, isOutline, reading, toggleReading, nav, more };
}

function ViewHeader({ ctx }: { ctx: ViewContext }) {
  const { path, isMd, reading, toggleReading, nav, more } = viewHeaderParts(ctx);

  return (
    <div className="view-header">
      <div className="view-header-left">
        {nav}
      </div>
      <div className="view-header-title-container">
        <BreadcrumbBar path={path} tabId={ctx.tab.id} />
      </div>
      <div className="view-actions">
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
