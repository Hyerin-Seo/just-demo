import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  AtSign,
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Film,
  Globe,
  Highlighter,
  Image as ImageIcon,
  Library,
  Lightbulb,
  ListFilter,
  ListTree,
  Loader2,
  MessageSquareOff,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Target,
  ThumbsDown,
  ThumbsUp,
  Type,
  Undo2,
  X,
  Zap,
} from "lucide-react";
import {
  acceptGhostSuggestion,
  computeWordDiff,
  embedFor,
  ghostSuggestionField,
  liveEditZoneField,
  setGhostSuggestion,
  setLiveEditZone,
} from "@just-demo/editor";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, getWritingTab, layout, settings, useStore, vault } from "../app/store";
import { AI_EDIT_QUICK_ACTIONS, DUMMY_CITATIONS } from "./dummy-data";
import { CitationCardView } from "./CitationCardView";
import { getDocLibraryItems, pdfHighlightStore, type DocLibraryItem } from "./doc-library-store";
import {
  addChatContextChip,
  closeAiEdit,
  closeCitationPopover,
  jenniUi,
  openCitationPopover,
  openFileBeside,
  openPdfSource,
  openSourceReader,
  openWebBeside,
  setActiveCitationIndex,
  toggleSaveCitation,
} from "./store";
import type { CitationItem } from "./types";
import { useSourceContext } from "./useSourceText";

let citationHoverOpenTimer: number | null = null;
let citationHoverCloseTimer: number | null = null;

function cancelCitationHoverTimers() {
  if (citationHoverOpenTimer !== null) {
    window.clearTimeout(citationHoverOpenTimer);
    citationHoverOpenTimer = null;
  }
  if (citationHoverCloseTimer !== null) {
    window.clearTimeout(citationHoverCloseTimer);
    citationHoverCloseTimer = null;
  }
}

/** Time to cross the gap between the chip and its card. */
const CITATION_CLOSE_DELAY = 350;

/** Counts from the moment the pointer left; moving on over other things does not postpone it. */
function scheduleCitationHoverClose() {
  if (citationHoverCloseTimer !== null) return;
  citationHoverCloseTimer = window.setTimeout(() => {
    citationHoverCloseTimer = null;
    closeCitationPopover();
  }, CITATION_CLOSE_DELAY);
}

/** Opens a resolved CitationItem directly in the right split tab (and jumps/spotlights PDF page if applicable). */
export function openCitationSourceInSplit(item: CitationItem) {
  cancelCitationHoverTimers();
  closeCitationPopover();
  if (item.url) {
    openWebBeside(item.url, item.title);
    return;
  }
  if (item.vaultPath) {
    const f = vault.getFileByPath(item.vaultPath);
    if (f) {
      const ext = f.extension.toLowerCase();
      if (ext === "pdf") {
        openPdfSource(f.path, item.citedPage ?? 1);
        const excerptForJump = item.citedQuote ?? item.abstract;
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent("jenni:pdf-scroll-highlight", {
              detail: { path: f.path, page: item.citedPage ?? 1, excerpt: excerptForJump },
            }),
          );
        }, 120);
        return;
      }
      openFileBeside(f.path, {}, false);
      return;
    }
  }
  openSourceReader(item, item.citedPage ?? 1);
}

function libraryItemToCitation(it: DocLibraryItem, idx: number): CitationItem {
  const isHighlight = it.kind === "highlight";
  const isPdf = it.kind === "pdf" || Boolean(it.path && /\.pdf$/i.test(it.path));
  const isImg = it.kind === "image" || Boolean(it.path && /\.(png|jpe?g|gif|webp|svg)$/i.test(it.path));
  const isVideo = it.kind === "video" || Boolean(it.path && /\.(mp4|webm|mov|m4v|ogv)$/i.test(it.path));
  const isWeb = it.kind === "web" || Boolean(it.url);
  const year = Number(it.meta.match(/(19|20)\d{2}/)?.[0] ?? 2026);
  const typeLabel: CitationItem["type"] = isHighlight
    ? "하이라이트"
    : isPdf
      ? "PDF"
      : isImg
        ? "이미지"
        : isVideo
          ? "동영상"
          : isWeb
            ? "웹 링크"
            : it.kind === "citation"
              ? "논문"
              : "문서";
  return {
    id: `lib-cit-${it.id}`,
    inlineLabel: `[${idx + 1}]`,
    narrativeLabel: it.title,
    title: it.title,
    authors: it.sourceRef || it.meta.split("·")[0]?.trim() || "소스",
    venue: it.sourceRef || it.meta,
    year,
    type: typeLabel,
    isAcademic: false,
    abstract: it.excerpt || it.title,
    citedQuote: it.excerpt || it.title,
    citedPage: it.page,
    vaultPath: it.path,
    url: it.url,
    thumbnailDataUrl: it.thumbnailDataUrl,
    previewKind: isHighlight
      ? "highlight"
      : isImg
        ? "image"
        : isVideo
          ? "video"
          : isPdf
            ? "pdf"
            : isWeb
              ? "web"
              : undefined,
    highlightOrigin: it.origin,
    sourceRef: it.sourceRef || it.meta,
  };
}

/**
 * Resolves a clicked NotebookLM footnote chip (`1`, `2`, ..., `36`) or legacy parenthetical citation
 * into ONLY its exact referenced source(s) — never padding with unrelated Library items.
 */
export function resolveCitationsForBadge(
  label: string,
  docPath?: string,
  sourceIndex?: number,
): CitationItem[] {
  const libItems = docPath ? getDocLibraryItems(docPath) : [];
  const trimmed = label.trim();
  const ragPool = libItems.filter((it) => it.selectedForAi !== false);
  const pool = ragPool.length > 0 ? ragPool : libItems;
  const dummies = Object.values(DUMMY_CITATIONS);

  // 1) Explicit NotebookLM bracket chip (`[1]`, `[1..36]`) with a specific clicked number `sourceIndex`
  if (trimmed.startsWith("[") && sourceIndex && sourceIndex >= 1) {
    const lib = pool[sourceIndex - 1] ?? libItems[sourceIndex - 1];
    if (lib) return [libraryItemToCitation(lib, sourceIndex - 1)];
    const fallbackDummy = dummies[(sourceIndex - 1) % Math.max(1, dummies.length)];
    if (fallbackDummy) return [fallbackDummy];
  }

  // 2) NotebookLM bracket range without specific index
  const bracketMatch = trimmed.match(/^\[([\d\s.,\-–]+)\]$/);
  if (bracketMatch) {
    const firstNum = Number(bracketMatch[1].match(/\d+/)?.[0] ?? 1);
    const lib = pool[firstNum - 1] ?? libItems[firstNum - 1];
    if (lib) return [libraryItemToCitation(lib, firstNum - 1)];
    if (dummies[firstNum - 1]) return [dummies[firstNum - 1]];
  }

  // 3) Legacy parenthetical citation `(Author, 2026)` or `(문서명, p.1)` — resolve ONLY that exact source
  const inner = trimmed.replace(/^\(|\)$/g, "").trim();
  const pageMatch = inner.match(/p\.?\s*(\d+)/i);
  const citedPage = pageMatch ? Number(pageMatch[1]) : undefined;
  const head = inner.split(/[,·]/)[0]?.trim().toLowerCase() || inner.toLowerCase();

  const matchedLibIdx = libItems.findIndex(
    (it) =>
      (it.kind === "highlight" &&
        ((it.sourceRef && it.sourceRef.toLowerCase().includes(head)) ||
          (it.path && it.path.toLowerCase().includes(head)) ||
          it.title.toLowerCase().includes(head)) &&
        (!citedPage || it.page === citedPage)) ||
      it.title.toLowerCase().includes(head) ||
      (it.path && it.path.toLowerCase().includes(head)),
  );

  if (matchedLibIdx >= 0) {
    return [libraryItemToCitation(libItems[matchedLibIdx], matchedLibIdx)];
  }

  const norm = trimmed.toLowerCase();
  const dummyFound = dummies.find(
    (c) =>
      c.inlineLabel.toLowerCase() === norm ||
      norm.includes(c.authors.split(",")[0].trim().toLowerCase()),
  );
  if (dummyFound) return [dummyFound];

  const mark = pdfHighlightStore
    .get()
    .marks.find(
      (m) => m.pdfPath.toLowerCase().includes(head) && (!citedPage || m.page === citedPage),
    );
  return [
    {
      id: `custom-${trimmed}`,
      inlineLabel: trimmed,
      narrativeLabel: inner.split(/[,·]/)[0]?.trim() || inner,
      title: mark ? mark.pdfPath.split("/").pop() ?? inner : inner.split(/[,·]/)[0]?.trim() || inner,
      authors: inner.split(/[,·]/)[0]?.trim() || "소스",
      venue: citedPage ? `PDF 발췌 · p.${citedPage}` : "출처",
      year: Number(trimmed.match(/(19|20)\d{2}/)?.[0] ?? 2026),
      type: mark ? "PDF" : "문서",
      isAcademic: false,
      abstract: mark?.excerpt || `${inner} — 이 문장의 근거로 연결된 출처입니다.`,
      citedQuote: mark?.excerpt,
      citedPage: citedPage ?? mark?.page,
      vaultPath: mark?.pdfPath,
      thumbnailDataUrl: mark?.thumbnailDataUrl,
      previewKind: mark ? "highlight" : undefined,
    },
  ];
}
import { refineActiveGhost } from "./useInlineGhost";
import { saveSlotMemo, slotMemoStore } from "./slot-memo-store";
import { captureHighlightAndOpenPopover } from "./ReadwiseHighlightPopover";
import { acceptOutlineGhost, clearOutlineGhost, showOutlineGhostForPath } from "../outline/outline-ghost";

interface RefineAnchor {
  top: number;
  left: number;
  width?: number;
  editRange?: { from: number; to: number; text: string };
  outlineTarget?: { path: string; nodeId: string; text: string; citation?: string; citationId?: string };
}

/**
 * Renders all Jenni-style modals & popovers (Prompt drawer, Inline AI Edit,
 * Citation Search, Citation Detail, Share, Upgrade).
 * Designed with clean boundaries so real backend handlers can be plugged in later.
 */
export function JenniModalHost() {
  const j = useStore(jenniUi);
  const [refineAnchor, setRefineAnchor] = useState<RefineAnchor | null>(null);

  useEffect(() => {
    const onBlockAction = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          action: string;
          label?: string;
          text?: string;
          from?: number;
          to?: number;
          rect?: { top: number; left: number; width?: number };
        }>
      ).detail;
      if (!detail) return;
      if (detail.action === "ai-edit") {
        const view = activeEditor.api?.getEditorView();
        const fallbackFrom = view ? view.state.selection.main.from : 0;
        const fallbackTo = view ? view.state.selection.main.to : 0;
        const from = detail.from ?? fallbackFrom;
        const to = detail.to ?? fallbackTo;
        const text = detail.text?.trim() ?? (view ? view.state.sliceDoc(from, to).trim() : "");
        setRefineAnchor({
          top: detail.rect?.top ?? 260,
          left: detail.rect?.left ?? 320,
          width: detail.rect?.width ?? 640,
          editRange: { from, to, text },
        });
      } else if (detail.action === "ai-chat") {
        const path = getWritingTab()?.view.path ?? "";
        const file = path ? vault.getFileByPath(path) : null;
        const snippet = detail.text?.trim() ?? "";
        addChatContextChip({
          kind: "selection",
          label: file ? file.name : "선택 블록",
          path: path || undefined,
          detail: snippet || path,
        });
      } else if (detail.action === "highlight") {
        const path = getWritingTab()?.view.path ?? "";
        const view = activeEditor.api?.getEditorView();
        const lineNo =
          view && typeof detail.from === "number"
            ? view.state.doc.lineAt(Math.max(0, Math.min(detail.from, view.state.doc.length))).number
            : 1;
        const text = detail.text?.trim() ?? "";
        captureHighlightAndOpenPopover({
          pdfPath: path || "현재 문서.md",
          page: lineNo,
          mediaKind: "doc",
          excerpt: text || (path ? path.split("/").pop() ?? "하이라이트" : "하이라이트"),
          anchorRect: detail.rect
            ? { top: detail.rect.top, left: detail.rect.left, bottom: detail.rect.top }
            : null,
        });
      } else if (detail.action === "cite") {
        jenniUi.set({ citationSearchOpen: true });
      } else if (detail.action === "review") {
        settings.set({ rightOpen: true });
        jenniUi.set({ rightPanelMode: "review" });
        if (detail.label) notice(`검토 패널을 열었습니다 (${detail.label})`);
      }
    };
    const onOpenRefine = (e: Event) => {
      const detail = (e as CustomEvent<{ rect?: RefineAnchor }>).detail;
      setRefineAnchor(detail?.rect ?? { top: 260, left: 320, width: 640 });
    };
    const onEditorCitationClick = (e: Event) => {
      cancelCitationHoverTimers();
      const detail = (
        e as CustomEvent<{
          label: string;
          sourceIndex?: number;
          rect: { top: number; left: number; bottom: number };
        }>
      ).detail;
      if (!detail?.label) return;
      const docPath = getWritingTab()?.view.path;
      const items = resolveCitationsForBadge(detail.label, docPath, detail.sourceIndex);
      if (items.length > 0) {
        // Exact NotebookLM spec: hover shows preview popover; click directly opens & scrolls to the source in split tab!
        openCitationSourceInSplit(items[0]);
      }
    };
    const onEditorCitationHoverEnter = (e: Event) => {
      const detail = (e as CustomEvent<{ label: string; sourceIndex?: number; el: HTMLElement }>).detail;
      if (!detail?.label) return;
      cancelCitationHoverTimers();
      // Back on the chip of the open card: keep it as it is, scroll position included.
      if (jenniUi.get().activeCitation?.anchorEl === detail.el) return;
      citationHoverOpenTimer = window.setTimeout(() => {
        citationHoverOpenTimer = null;
        if (!detail.el.isConnected) return;
        const docPath = getWritingTab()?.view.path;
        const items = resolveCitationsForBadge(detail.label, docPath, detail.sourceIndex);
        if (items.length > 0) openCitationPopover(items, undefined, 0, detail.el);
      }, 140);
    };
    // Only drops a card that has not opened yet. An open card decides for itself, from where the pointer is now:
    // this event also fires when the pointer goes straight into the card, after the card has seen it arrive.
    const onEditorCitationHoverLeave = () => {
      if (citationHoverOpenTimer === null) return;
      window.clearTimeout(citationHoverOpenTimer);
      citationHoverOpenTimer = null;
    };
    window.addEventListener("jenni:block-action", onBlockAction);
    window.addEventListener("jenni:open-ghost-refine", onOpenRefine);
    window.addEventListener("jenni:editor-citation-click", onEditorCitationClick);
    window.addEventListener("jenni:editor-citation-hover-enter", onEditorCitationHoverEnter);
    window.addEventListener("jenni:editor-citation-hover-leave", onEditorCitationHoverLeave);
    return () => {
      cancelCitationHoverTimers();
      window.removeEventListener("jenni:block-action", onBlockAction);
      window.removeEventListener("jenni:open-ghost-refine", onOpenRefine);
      window.removeEventListener("jenni:editor-citation-click", onEditorCitationClick);
      window.removeEventListener("jenni:editor-citation-hover-enter", onEditorCitationHoverEnter);
      window.removeEventListener("jenni:editor-citation-hover-leave", onEditorCitationHoverLeave);
    };
  }, []);

  return (
    <>
      {refineAnchor && <GhostRefinePopover anchor={refineAnchor} onClose={() => setRefineAnchor(null)} />}
      {j.aiEditRequest && <AiEditModal />}
      {j.citationSearchOpen && <CitationSearchModal />}
      {j.activeCitation && <CitationDetailPopover />}
      {j.shareModalOpen && <ShareModal />}
      {j.upgradeModalOpen && <UpgradeModal />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Inline Ghost Refine Composer (제안 다듬기 — Jenni wide inline)   */
/* ------------------------------------------------------------------ */

const JENNI_REFINE_GROUPS = [
  {
    group: "작성",
    items: [
      { label: "주제에 집중", icon: Target },
      { label: "이 문단 완성", icon: FileText },
    ],
  },
  {
    group: "다듬기",
    items: [
      { label: "참신함 높이기", icon: Lightbulb },
      { label: "표현 단순화", icon: Type },
    ],
  },
  {
    group: "인용",
    items: [
      { label: "인용 없이 다시 쓰기", icon: MessageSquareOff },
      { label: "근거 자료 검증", icon: ShieldCheck },
      { label: "내 라이브러리에서 인용", icon: BookOpen },
    ],
  },
];

function GhostRefinePopover({
  anchor,
  onClose,
}: {
  anchor: RefineAnchor;
  onClose: () => void;
}) {
  const [input, setInput] = useState("");
  const [attachedSources, setAttachedSources] = useState<string[]>([]);
  const [webOn, setWebOn] = useState(false);
  const [libOn, setLibOn] = useState(false);
  const [saveToMemo, setSaveToMemo] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [showDiff, setShowDiff] = useState(true);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [savedSlotId, setSavedSlotId] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const runTimerRef = useRef<number | null>(null);

  const editorView = activeEditor.api?.getEditorView();
  const scrollHost = editorView?.scrollDOM ?? null;

  const initialDraftText = useMemo(() => {
    if (anchor.outlineTarget) return anchor.outlineTarget.text;
    if (anchor.editRange) return anchor.editRange.text;
    return editorView?.state.field(ghostSuggestionField, false)?.text ?? "";
  }, [anchor.editRange, anchor.outlineTarget, editorView]);

  const initialCitation = useMemo(() => {
    if (anchor.outlineTarget) return anchor.outlineTarget.citation;
    if (anchor.editRange) return undefined;
    return editorView?.state.field(ghostSuggestionField, false)?.citation;
  }, [anchor.editRange, anchor.outlineTarget, editorView]);

  const [liveText, setLiveText] = useState(initialDraftText);
  const [versions, setVersions] = useState<Array<{ label: string; text: string; citation?: string }>>(() => [
    { label: "원문", text: initialDraftText, citation: initialCitation },
  ]);
  const [versionIdx, setVersionIdx] = useState(0);
  const manualBaseRef = useRef(initialDraftText);
  const isProgrammaticApplyRef = useRef(false);
  const outlineAcceptedRef = useRef(false);
  const isModified = liveText.trim() !== initialDraftText.trim();

  const wordDiffSegments = useMemo(
    () => (isModified ? computeWordDiff(initialDraftText, liveText) : []),
    [initialDraftText, isModified, liveText],
  );

  // Activate in-place live edit zone in CodeMirror & suppress selection bar
  useEffect(() => {
    jenniUi.set({ ghostRefineOpen: true, selectionBar: null });
    const view = activeEditor.api?.getEditorView();
    if (anchor.editRange && view) {
      const docLen = view.state.doc.length;
      const from = Math.max(0, Math.min(anchor.editRange.from, docLen));
      const to = Math.max(from, Math.min(anchor.editRange.to, docLen));
      view.dispatch({
        effects: setLiveEditZone.of({ from, to, originalText: anchor.editRange.text }),
      });
    }
    return () => {
      jenniUi.set({ ghostRefineOpen: false });
      const v = activeEditor.api?.getEditorView();
      if (v) {
        v.dispatch({ effects: setLiveEditZone.of(null) });
      }
      if (anchor.outlineTarget && !outlineAcceptedRef.current) {
        clearOutlineGhost(anchor.outlineTarget.path);
      }
    };
  }, [anchor.editRange, anchor.outlineTarget]);

  // Listen to direct user typing right inside the original document!
  useEffect(() => {
    const onLiveChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ from: number; to: number; currentText: string }>).detail;
      if (!detail) return;
      setLiveText(detail.currentText);
      if (!isProgrammaticApplyRef.current) {
        manualBaseRef.current = detail.currentText;
        setActivePreset(null);
      }
    };
    window.addEventListener("jenni:live-edit-changed", onLiveChanged);
    return () => window.removeEventListener("jenni:live-edit-changed", onLiveChanged);
  }, []);

  const applyTextInPlace = (nextText: string, nextCit?: string) => {
    isProgrammaticApplyRef.current = true;
    setLiveText(nextText);
    if (anchor.outlineTarget) {
      showOutlineGhostForPath(anchor.outlineTarget.path, {
        nodeId: anchor.outlineTarget.nodeId,
        text: nextText,
        citation: nextCit,
        citationId: nextCit ? anchor.outlineTarget.citationId : undefined,
        mode: anchor.outlineTarget.text.trim().length > 0 ? "diff" : "ghost",
      });
      queueMicrotask(() => {
        isProgrammaticApplyRef.current = false;
      });
      return;
    }
    const view = activeEditor.api?.getEditorView();
    if (anchor.editRange && view) {
      const zone = view.state.field(liveEditZoneField, false);
      const docLen = view.state.doc.length;
      const from = Math.max(0, Math.min(zone ? zone.from : anchor.editRange.from, docLen));
      const to = Math.max(from, Math.min(zone ? zone.to : anchor.editRange.to, docLen));
      view.dispatch({
        changes: { from, to, insert: nextText },
        effects: setLiveEditZone.of({
          from,
          to: from + nextText.length,
          originalText: initialDraftText,
        }),
        userEvent: "input.complete",
      });
      queueMicrotask(() => {
        isProgrammaticApplyRef.current = false;
      });
      return;
    }
    if (view) {
      const cur = view.state.field(ghostSuggestionField, false);
      if (cur) {
        view.dispatch({
          effects: setGhostSuggestion.of({
            ...cur,
            text: nextText,
            citation: nextCit,
          }),
        });
      }
    }
    queueMicrotask(() => {
      isProgrammaticApplyRef.current = false;
    });
  };

  // Anchor directly inside view.scrollDOM BELOW the live edited range so it NEVER overlaps the text!
  const posStyle = useMemo<React.CSSProperties>(() => {
    if (!anchor.outlineTarget && scrollHost && editorView) {
      const scrollRect = scrollHost.getBoundingClientRect();
      const contentRect = editorView.contentDOM.getBoundingClientRect();
      const padL = parseFloat(window.getComputedStyle(editorView.contentDOM).paddingLeft) || 0;
      const padR = parseFloat(window.getComputedStyle(editorView.contentDOM).paddingRight) || 0;
      const width = Math.max(360, Math.round(contentRect.width - padL - padR));
      const left = Math.round(contentRect.left - scrollRect.left + scrollHost.scrollLeft + padL);

      let anchorBottomViewport = anchor.top;
      if (anchor.editRange) {
        const zone = editorView.state.field(liveEditZoneField, false);
        const endPos = Math.max(
          0,
          Math.min(zone ? zone.to : anchor.editRange.to, editorView.state.doc.length),
        );
        const endLine = editorView.state.doc.lineAt(endPos);
        const endCoords =
          editorView.coordsAtPos(endLine.to) ??
          editorView.coordsAtPos(endPos) ??
          editorView.coordsAtPos(Math.max(0, endPos - 1));
        if (endCoords) {
          anchorBottomViewport = endCoords.bottom + 14;
        }
      }
      const top = Math.round(anchorBottomViewport - scrollRect.top + scrollHost.scrollTop);
      return { position: "absolute", top, left, width };
    }
    const width = Math.min(Math.max(anchor.width ?? 560, 400), Math.min(720, window.innerWidth - 48));
    const left = Math.max(16, Math.min(window.innerWidth - width - 16, anchor.left));
    const top = Math.max(56, Math.min(window.innerHeight - 360, anchor.top));
    return { position: "fixed", top, left, width };
  }, [anchor.editRange, anchor.left, anchor.outlineTarget, anchor.top, anchor.width, editorView, liveText, scrollHost]);

  const mentionCandidates = useMemo(() => {
    const files = vault
      .getFiles()
      .filter((f) => f.extension === "md" || f.extension === "pdf")
      .slice(0, 6)
      .map((f) => f.name);
    const cits = Object.values(DUMMY_CITATIONS)
      .slice(0, 4)
      .map((c) => c.narrativeLabel);
    return [...new Set([...files, ...cits])];
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onOutsideDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (wrapRef.current?.contains(t)) return;
      // Keep the command bar open while the user clicks directly in the editor to tweak words in-place!
      if (anchor.editRange && t.closest(".cm-editor")) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onOutsideDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onOutsideDown);
      if (runTimerRef.current) window.clearTimeout(runTimerRef.current);
    };
  }, [anchor.editRange, onClose]);

  const executeRefine = (promptLabel: string, isPreset = false) => {
    const trimmed = promptLabel.trim();
    if (!trimmed) return;
    const view = activeEditor.api?.getEditorView();
    const liveZone = anchor.editRange && view ? view.state.field(liveEditZoneField, false) : null;
    const currentFromDoc =
      liveZone && view
        ? view.state.sliceDoc(
            Math.max(0, Math.min(liveZone.from, view.state.doc.length)),
            Math.max(0, Math.min(liveZone.to, view.state.doc.length)),
          )
        : liveText;
    // Preserve user's manual edits: if they edited directly in the doc, snapshot it into versions & use it as base!
    const currentVersionText = versions[versionIdx]?.text ?? initialDraftText;
    const hasUnsavedManualEdit = currentFromDoc.trim() !== currentVersionText.trim();
    if (hasUnsavedManualEdit) {
      manualBaseRef.current = currentFromDoc;
    }
    const baseText = (isPreset ? manualBaseRef.current : currentFromDoc).trim() || initialDraftText;

    const buildRefinedText = (base: string, promptStr: string, srcList: string[]) => {
      const srcPrefix = srcList.length > 0 ? `${srcList.join(" · ")}을(를) 바탕으로 ` : "";
      if (promptStr === "표현 단순화") {
        return `${srcPrefix}${base.slice(0, 68).trim()} — 핵심만 간결하게 압축했습니다.`;
      }
      if (promptStr === "주제에 집중") {
        return `${srcPrefix}${base} 특히 본문의 핵심 논지와 직접 맞닿는 맥락에 초점을 맞췄습니다.`;
      }
      if (promptStr === "참신함 높이기") {
        return `${srcPrefix}${base} 기존 관점과 대비되는 새로운 해석 축을 덧붙여 설득력을 높였습니다.`;
      }
      if (promptStr === "이 문단 완성") {
        return `${srcPrefix}${base} 이를 통해 앞선 주장과 다음 단락의 논리적 연결이 자연스럽게 완성됩니다.`;
      }
      if (promptStr === "인용 없이 다시 쓰기") {
        return base.replace(/\s*\([^)]+\)\.?/g, "").trim();
      }
      if (promptStr === "근거 자료 검증" || promptStr === "내 라이브러리에서 인용") {
        return `${srcPrefix}${base} (Stamos, 2024; Bae, 2015).`;
      }
      if (/사례|인용|근거|논거|늘려/.test(promptStr)) {
        return `${base} 실제로 ${srcPrefix}플랑드르 르네상스 회화를 활용한 교실 실증 연구에서도 학생들의 시각적 해석력이 유의미하게 향상된 바 있습니다 (Stamos, 2024).`;
      }
      return `${base} — ${srcPrefix}"${promptStr}" 지시를 반영해 자연스럽게 보강했습니다.`;
    };

    setMentionOpen(false);
    setPresetOpen(false);
    setIsRunning(true);
    if (isPreset) setActivePreset(trimmed);
    else {
      setActivePreset(null);
      setInput("");
    }

    if (runTimerRef.current) window.clearTimeout(runTimerRef.current);
    runTimerRef.current = window.setTimeout(() => {
      runTimerRef.current = null;
      const sourcesWithContext = [
        ...attachedSources,
        ...(libOn && attachedSources.length === 0 ? ["라이브러리"] : []),
      ];
      const nextText = buildRefinedText(baseText, trimmed, sourcesWithContext);
      const nextCit = trimmed === "인용 없이 다시 쓰기" ? undefined : initialCitation;

      applyTextInPlace(nextText, nextCit);
      setVersions((prev) => {
        const lastSaved = prev[prev.length - 1]?.text ?? "";
        const withManual =
          hasUnsavedManualEdit && currentFromDoc.trim() !== lastSaved.trim()
            ? [...prev, { label: "직접 수정", text: currentFromDoc, citation: initialCitation }]
            : prev;
        const nextList = [...withManual, { label: trimmed, text: nextText, citation: nextCit }];
        setVersionIdx(nextList.length - 1);
        return nextList;
      });
      setIsRunning(false);
    }, 240);
  };

  const selectVersion = (idx: number) => {
    const target = versions[idx];
    if (!target) return;
    setVersionIdx(idx);
    setActivePreset(idx === 0 ? null : target.label);
    applyTextInPlace(target.text, target.citation);
  };

  const persistAsMemo = (): string | null => {
    if (savedSlotId) return savedSlotId;
    const activePath = getWritingTab()?.view.path ?? "";
    const view = activeEditor.api?.getEditorView();
    if (!activePath || !view) return null;
    const lineNo = anchor.editRange
      ? view.state.doc.lineAt(Math.min(anchor.editRange.from, view.state.doc.length)).number
      : view.state.doc.lineAt(view.state.selection.main.head).number;
    const saved = saveSlotMemo({
      pagePath: activePath,
      lineNo,
      anchorSnippet: liveText.slice(0, 32),
      memo: `원문: ${initialDraftText}\n수정: ${liveText}`,
      sources: attachedSources,
      prompt: activePreset ?? "인라인 AI 편집",
      draftText: liveText,
      citation: initialCitation,
    });
    slotMemoStore.set({ activeSlotId: saved.id });
    setSavedSlotId(saved.id);
    notice("변경 내역을 포스트잇에 저장했습니다");
    return saved.id;
  };

  const handleComplete = () => {
    if (saveToMemo && !savedSlotId) {
      persistAsMemo();
    }
    if (anchor.outlineTarget) {
      outlineAcceptedRef.current = true;
      acceptOutlineGhost(anchor.outlineTarget.path);
      onClose();
      return;
    }
    const view = activeEditor.api?.getEditorView();
    if (anchor.editRange && view) {
      view.focus();
      notice("편집 내용이 본문에 반영되었습니다");
    } else if (view) {
      acceptGhostSuggestion(view);
    }
    onClose();
  };

  const handleRevert = () => {
    applyTextInPlace(initialDraftText, initialCitation);
    setVersionIdx(0);
    setActivePreset(null);
    notice("원래 문장으로 복원했습니다");
  };

  const hasText = input.trim().length > 0;

  const content = (
    <div
      ref={wrapRef}
      className="jenni-refine-inline-wrap is-apple-sheet"
      style={posStyle}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className={cx("jenni-refine-wide-box is-apple-glass", isRunning && "is-running-glow")}>
        {/* Live Diff & Version Strip (appears quietly ONLY when the document text has changed!) */}
        {isModified && (
          <div className="jenni-apple-live-diff-bar">
            <div className="jenni-apple-live-diff-head">
              <div className="jenni-apple-live-diff-meta">
                <span className="jenni-apple-status-dot" />
                <span>
                  {activePreset
                    ? `${activePreset} 적용됨`
                    : versions[versionIdx]?.label === "직접 수정"
                      ? "직접 수정본"
                      : "원문 수정됨"}
                </span>
                {versions.length > 1 && (
                  <span className="jenni-apple-version-pager">
                    <button
                      type="button"
                      disabled={versionIdx <= 0}
                      onClick={() => selectVersion(versionIdx - 1)}
                      title="이전 버전"
                    >
                      <ChevronLeft size={12} />
                    </button>
                    <span>
                      {versionIdx + 1}/{versions.length}
                    </span>
                    <button
                      type="button"
                      disabled={versionIdx >= versions.length - 1}
                      onClick={() => selectVersion(versionIdx + 1)}
                      title="다음 버전"
                    >
                      <ChevronRight size={12} />
                    </button>
                  </span>
                )}
              </div>
              <div className="jenni-apple-live-diff-actions">
                <button
                  type="button"
                  className={cx("jenni-apple-ghost-btn", showDiff && "is-active")}
                  onClick={() => setShowDiff((v) => !v)}
                >
                  {showDiff ? "비교 숨김" : "원문 비교"}
                </button>
                <button type="button" className="jenni-apple-ghost-btn" onClick={handleRevert}>
                  <Undo2 size={11.5} />
                  <span>되돌리기</span>
                </button>
              </div>
            </div>
            {showDiff && wordDiffSegments.length > 0 && (
              <div className="jenni-apple-word-diff">
                {wordDiffSegments.map((seg, idx) => (
                  <span
                    key={idx}
                    className={
                      seg.kind === "del"
                        ? "jenni-wdiff-del"
                        : seg.kind === "add"
                          ? "jenni-wdiff-add"
                          : "jenni-wdiff-eq"
                    }
                  >
                    {seg.text}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {attachedSources.length > 0 && (
          <div className="jenni-refine-chips is-apple-chips">
            {attachedSources.map((src) => (
              <span key={src} className="jenni-refine-chip">
                <FileText size={11} />
                <span>{src}</span>
                <button
                  type="button"
                  aria-label="자료 제거"
                  onClick={() => setAttachedSources((list) => list.filter((s) => s !== src))}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}

        <form
          className="jenni-apple-prompt-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (hasText) {
              executeRefine(input, false);
            } else if (isModified) {
              handleComplete();
            }
          }}
        >
          <div className="jenni-apple-quiet-tools">
            <button
              type="button"
              className={cx("jenni-apple-icon-toggle", mentionOpen && "is-on")}
              title="참고 자료 첨부 (@)"
              aria-label="자료 첨부"
              onClick={() => {
                setPresetOpen(false);
                setMentionOpen((v) => !v);
              }}
            >
              <Plus size={14} />
            </button>
            <button
              type="button"
              className={cx("jenni-apple-icon-toggle", webOn && "is-on")}
              title={webOn ? "웹 검색 켜짐" : "웹 검색 꺼짐"}
              aria-label="웹 검색"
              onClick={() => setWebOn((v) => !v)}
            >
              <Globe size={13.5} />
            </button>
            <button
              type="button"
              className={cx("jenni-apple-icon-toggle", libOn && "is-on")}
              title={libOn ? "라이브러리 참조 켜짐" : "라이브러리 참조 꺼짐"}
              aria-label="라이브러리 참조"
              onClick={() => setLibOn((v) => !v)}
            >
              <Library size={13.5} />
            </button>
            <button
              type="button"
              className={cx("jenni-apple-icon-toggle", (saveToMemo || attachedSources.length > 0 || savedSlotId) && "is-on")}
              title={savedSlotId ? "포스트잇에 저장됨" : "포스트잇으로 저장"}
              aria-label="포스트잇 저장"
              onClick={() => {
                if (isModified && !savedSlotId) persistAsMemo();
                else setSaveToMemo((v) => !v);
              }}
            >
              <StickyNote size={13.5} />
            </button>
          </div>

          <input
            ref={inputRef}
            type="text"
            className="jenni-apple-prompt-input"
            placeholder={
              anchor.editRange
                ? "위 원문을 직접 고치거나, AI 지시를 입력하세요 (@ 자료)"
                : "어떻게 다듬을까요? (@ 자료 첨부)"
            }
            value={input}
            onChange={(e) => {
              const v = e.target.value;
              setInput(v);
              if (v.endsWith("@")) setMentionOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && isModified && !hasText) {
                e.preventDefault();
                handleComplete();
              }
            }}
            autoFocus
          />

          <button
            type="button"
            className={cx("jenni-apple-preset-trigger", (presetOpen || activePreset) && "is-active")}
            onClick={() => {
              setMentionOpen(false);
              setPresetOpen((v) => !v);
            }}
            title="빠른 다듬기 프리셋"
          >
            <span>{activePreset ?? "프리셋"}</span>
            <ChevronDown size={12} className={cx("jenni-apple-caret", presetOpen && "is-open")} />
          </button>

          {isRunning ? (
            <span className="jenni-apple-send-btn is-ready" aria-label="다듬는 중">
              <Loader2 size={13} className="jenni-spin" />
            </span>
          ) : isModified && !hasText ? (
            <button
              type="button"
              className="jenni-apple-apply-pill"
              onClick={handleComplete}
              title="변경 내용 확정 (Ctrl+Enter)"
            >
              <Check size={12.5} strokeWidth={2.4} />
              <span>완료</span>
              <span className="fb-kbd-group is-on-dark">
                <kbd className="fb-kbd">Ctrl</kbd>
                <span className="fb-kbd-plus">+</span>
                <kbd className="fb-kbd">↵</kbd>
              </span>
            </button>
          ) : (
            <button
              type="submit"
              className={cx("jenni-apple-send-btn", hasText && "is-ready")}
              disabled={!hasText}
              aria-label="제안 다듬기 실행"
              title="실행 (Enter)"
            >
              <ArrowUp size={14} strokeWidth={2.4} />
            </button>
          )}
        </form>
      </div>

      {presetOpen && (
        <div className="jenni-refine-preset-card is-apple-mention is-apple-preset-drop">
          {JENNI_REFINE_GROUPS.map((g) => (
            <div key={g.group} className="jenni-refine-preset-group">
              <div className="jenni-refine-group-label">{g.group}</div>
              {g.items.map(({ label, icon: Icon }) => (
                <button
                  key={label}
                  type="button"
                  className={cx("jenni-refine-preset-item", activePreset === label && "is-selected")}
                  onClick={() => executeRefine(label, true)}
                >
                  <Icon size={13.5} className="jenni-refine-preset-ico" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      {mentionOpen && (
        <div className="jenni-refine-preset-card is-mention is-apple-mention">
          <div className="jenni-refine-group-label">참고 자료 첨부</div>
          {mentionCandidates.map((name) => (
            <button
              key={name}
              type="button"
              className="jenni-refine-preset-item"
              onClick={() => {
                setAttachedSources((prev) => (prev.includes(name) ? prev : [...prev, name]));
                setSaveToMemo(true);
                setInput((v) => v.replace(/@$/, ""));
                setMentionOpen(false);
                inputRef.current?.focus();
              }}
            >
              <FileText size={13.5} className="jenni-refine-preset-ico" />
              <span>{name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return !anchor.outlineTarget && scrollHost ? createPortal(content, scrollHost) : createPortal(content, document.body);
}

/* ------------------------------------------------------------------ */
/* 2. Inline AI Edit Modal (AI 편집)                                    */
/* ------------------------------------------------------------------ */

function AiEditModal() {
  const j = useStore(jenniUi);
  const req = j.aiEditRequest!;
  const [prompt, setPrompt] = useState("");
  const [phase, setPhase] = useState<"compose" | "running" | "result" | "undone">("compose");
  const [showDiff, setShowDiff] = useState(false);
  const [showWhy, setShowWhy] = useState(true);
  const [webOn, setWebOn] = useState(false);
  const [libOn, setLibOn] = useState(true);
  const [actionName, setActionName] = useState("");

  const editedPreview = `${req.selectedText} — 이러한 양식적 변화는 당대의 제도적 후원과 시각 문화의 전환을 반영한다 (배재한, 2015).`;

  const runEdit = (label: string) => {
    setActionName(label);
    setPhase("running");
    setTimeout(() => setPhase("result"), 600);
  };

  return (
    <div className="jenni-modal-backdrop" onClick={closeAiEdit}>
      <div className="jenni-aiedit-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jenni-modal-header">
          <div className="jenni-modal-title-row">
            <Sparkles size={15} className="jenni-accent-icon" />
            <span>AI 편집</span>
          </div>
          <button type="button" className="jenni-panel-icon-btn" onClick={closeAiEdit}>
            <X size={15} />
          </button>
        </div>

        <div className="jenni-aiedit-target">
          <span className="jenni-aiedit-target-label">대상 텍스트</span>
          <div className="jenni-aiedit-target-text">{req.selectedText}</div>
        </div>

        {phase === "compose" && (
          <div className="jenni-aiedit-compose">
            <div className="jenni-aiedit-input-box">
              <input
                type="text"
                placeholder="AI에게 편집 지시, @로 특정 PDF 언급..."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && prompt.trim()) runEdit(prompt.trim());
                }}
                autoFocus
              />
              <div className="jenni-aiedit-input-bar">
                <div className="jenni-aiedit-toggles">
                  <button
                    type="button"
                    className={cx("jenni-chip-toggle", webOn && "is-on")}
                    onClick={() => setWebOn((v) => !v)}
                  >
                    <Globe size={12} /> 웹
                  </button>
                  <button
                    type="button"
                    className={cx("jenni-chip-toggle", libOn && "is-on")}
                    onClick={() => setLibOn((v) => !v)}
                  >
                    <Library size={12} /> 라이브러리
                  </button>
                </div>
                <button
                  type="button"
                  className="jenni-mini-primary-btn"
                  disabled={!prompt.trim()}
                  onClick={() => runEdit(prompt.trim())}
                >
                  실행
                </button>
              </div>
            </div>

            <div className="jenni-aiedit-actions">
              {AI_EDIT_QUICK_ACTIONS.map((group) => (
                <div key={group.group} className="jenni-aiedit-group">
                  <div className="jenni-aiedit-group-title">{group.group}</div>
                  <div className="jenni-aiedit-pills">
                    {group.items.map((item) => (
                      <button
                        key={item}
                        type="button"
                        className="jenni-aiedit-pill"
                        onClick={() => runEdit(item)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {phase === "running" && (
          <div className="jenni-aiedit-running">
            <Loader2 size={16} className="jenni-spin jenni-accent-icon" />
            <span>Referencing research focus — "{actionName}" 적용 중...</span>
            <button type="button" className="jenni-mini-ghost-btn" onClick={() => setPhase("compose")}>
              중지
            </button>
          </div>
        )}

        {(phase === "result" || phase === "undone") && (
          <div className="jenni-aiedit-result">
            <div className="jenni-aiedit-result-top">
              <div className="jenni-aiedit-status">
                <Check size={14} />
                <span>{phase === "undone" ? "실행 취소됨 — 원본 복원" : "선택 항목이 대체됨"}</span>
              </div>
              <div className="jenni-aiedit-result-controls">
                <button
                  type="button"
                  className={cx("jenni-mini-ghost-btn", showDiff && "is-active")}
                  onClick={() => setShowDiff((v) => !v)}
                >
                  See edits
                </button>
                <button type="button" className="jenni-panel-icon-btn" aria-label="도움이 됨">
                  <ThumbsUp size={13} />
                </button>
                <button type="button" className="jenni-panel-icon-btn" aria-label="아쉬움">
                  <ThumbsDown size={13} />
                </button>
              </div>
            </div>

            <div className="jenni-aiedit-preview">
              {showDiff ? (
                <div className="jenni-diff-preview">
                  <del>{req.selectedText}</del>
                  <ins>{editedPreview}</ins>
                </div>
              ) : (
                <p>{editedPreview}</p>
              )}
            </div>

            <div className="jenni-aiedit-why">
              <button type="button" className="jenni-why-toggle" onClick={() => setShowWhy((v) => !v)}>
                {showWhy ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span>무엇이 변경되었고 이유는</span>
              </button>
              {showWhy && (
                <ul className="jenni-why-list">
                  <li>요청하신 "{actionName}" 기준으로 학술적 논지를 명확하게 보강했습니다.</li>
                  <li>볼트 라이브러리에서 일치하는 근거 문헌 `(배재한, 2015)`를 자동 연결했습니다.</li>
                </ul>
              )}
            </div>

            <div className="jenni-aiedit-footer">
              {phase === "result" ? (
                <>
                  <button
                    type="button"
                    className="jenni-mini-ghost-btn"
                    onClick={() => {
                      setPhase("undone");
                      notice("실행 취소되었습니다. 원본 텍스트가 복원되었습니다.");
                    }}
                  >
                    <Undo2 size={13} /> 실행 취소
                  </button>
                  <button
                    type="button"
                    className="jenni-mini-primary-btn"
                    onClick={() => {
                      notice("AI 편집 결과가 적용되었습니다 (더미)");
                      closeAiEdit();
                    }}
                  >
                    완료
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="jenni-mini-ghost-btn" onClick={() => setPhase("result")}>
                    다시 적용
                  </button>
                  <button type="button" className="jenni-mini-ghost-btn" onClick={() => setPhase("compose")}>
                    <RotateCcw size={12} /> 다시 시도
                  </button>
                  <button type="button" className="jenni-mini-ghost-btn" onClick={closeAiEdit}>
                    취소
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Citation Search Modal (@인용 — Jenni AI 1:1 design)               */
/* ------------------------------------------------------------------ */

function CitationSearchModal() {
  const j = useStore(jenniUi);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"all" | "discover" | "library">("all");
  const [sortBy, setSortBy] = useState<"relevance" | "year" | "cited">("relevance");
  const [openAccessOnly, setOpenAccessOnly] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customTitle, setCustomTitle] = useState("");
  const [customAuthor, setCustomAuthor] = useState("");
  const [customYear, setCustomYear] = useState("2026");

  const items = useMemo(() => {
    const all = Object.values(DUMMY_CITATIONS);
    const filtered = all.filter((item) => {
      if (tab === "library" && !j.savedCitationIds.includes(item.id)) return false;
      if (openAccessOnly && !item.openAccess) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        item.authors.toLowerCase().includes(q) ||
        item.venue.toLowerCase().includes(q) ||
        item.abstract.toLowerCase().includes(q)
      );
    });
    if (sortBy === "year") {
      return [...filtered].sort((a, b) => b.year - a.year);
    }
    if (sortBy === "cited") {
      return [...filtered].sort((a, b) => (b.citedBy ?? 0) - (a.citedBy ?? 0));
    }
    return filtered;
  }, [query, tab, sortBy, openAccessOnly, j.savedCitationIds]);

  const cycleSort = () => {
    const next = sortBy === "relevance" ? "year" : sortBy === "year" ? "cited" : "relevance";
    setSortBy(next);
    notice(
      next === "relevance" ? "정렬: 관련도순" : next === "year" ? "정렬: 최신 연도순" : "정렬: 인용 수순",
    );
  };

  const handleAddCustom = () => {
    const title = customTitle.trim();
    const author = customAuthor.trim() || "사용자";
    const year = Number(customYear) || 2026;
    if (!title) return;
    const id = `custom-${Date.now()}`;
    const label = `(${author}, ${year})`;
    DUMMY_CITATIONS[id] = {
      id,
      inlineLabel: label,
      narrativeLabel: `${author} (${year})`,
      title,
      authors: author,
      venue: "사용자 정의 자료",
      year,
      type: "볼트 자료",
      openAccess: true,
      abstract: `${title} — 사용자가 직접 등록한 인용 자료입니다.`,
    };
    toggleSaveCitation(id);
    setCustomTitle("");
    setCustomAuthor("");
    setCustomOpen(false);
    notice(`"${title}" 사용자 정의 인용이 추가되었습니다`);
  };

  return (
    <div
      className="jenni-popover-backdrop mod-cit-search"
      onClick={() => jenniUi.set({ citationSearchOpen: false })}
    >
      <div className="jn-cit-search-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jn-cit-search-bar">
          <Search size={15} className="jn-cit-search-ico" />
          <input
            type="text"
            placeholder="인용 검색..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {query && (
            <button type="button" className="jenni-panel-icon-btn" onClick={() => setQuery("")}>
              <X size={13} />
            </button>
          )}
        </div>

        <div className="jn-cit-toolbar">
          <div className="jn-cit-tabs">
            <button
              type="button"
              className={cx("jn-cit-tab", tab === "all" && "is-active")}
              onClick={() => setTab("all")}
            >
              전체
            </button>
            <button
              type="button"
              className={cx("jn-cit-tab", tab === "discover" && "is-active")}
              onClick={() => setTab("discover")}
            >
              발견
            </button>
            <button
              type="button"
              className={cx("jn-cit-tab", tab === "library" && "is-active")}
              onClick={() => setTab("library")}
            >
              라이브러리
            </button>
          </div>
          <div className="jn-cit-controls">
            <button
              type="button"
              className={cx("jn-cit-ctrl-btn", sortBy !== "relevance" && "is-active")}
              onClick={cycleSort}
              title="정렬 기준 변경"
            >
              <ArrowUpDown size={12} />
              <span>정렬</span>
            </button>
            <button
              type="button"
              className={cx("jn-cit-ctrl-btn", openAccessOnly && "is-active")}
              onClick={() => {
                setOpenAccessOnly((v) => !v);
                notice(openAccessOnly ? "필터 해제: 전체 자료" : "필터 적용: OPEN ACCESS만 보기");
              }}
              title="Open Access 필터"
            >
              <ListFilter size={12} />
              <span>필터</span>
            </button>
          </div>
        </div>

        <div className="jn-cit-results">
          {items.length === 0 ? (
            <div className="jn-cit-empty">일치하는 인용 자료가 없습니다.</div>
          ) : (
            items.map((item) => (
              <div key={item.id} className="jn-cit-result-item">
                <CitationCardView
                  item={item}
                  variant="list"
                  onAfterInsert={() => jenniUi.set({ citationSearchOpen: false })}
                />
              </div>
            ))
          )}
        </div>

        {customOpen ? (
          <div className="jn-cit-custom-form">
            <input
              type="text"
              placeholder="자료 제목"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
            />
            <div className="jn-cit-custom-row">
              <input
                type="text"
                placeholder="저자 (예: 홍길동)"
                value={customAuthor}
                onChange={(e) => setCustomAuthor(e.target.value)}
              />
              <input
                type="text"
                placeholder="연도"
                value={customYear}
                onChange={(e) => setCustomYear(e.target.value)}
                style={{ width: 72 }}
              />
            </div>
            <div className="jn-cit-custom-actions">
              <button type="button" className="jenni-mini-ghost-btn" onClick={() => setCustomOpen(false)}>
                취소
              </button>
              <button type="button" className="jenni-mini-primary-btn" onClick={handleAddCustom}>
                추가
              </button>
            </div>
          </div>
        ) : (
          <div className="jn-cit-footer">
            <button
              type="button"
              className="jn-cit-footer-btn"
              onClick={() => setCustomOpen(true)}
            >
              <Plus size={13} />
              <span>사용자 정의 인용 추가</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Citation Detail Popover (인용 칩 클릭 카드 — Image 3 top-left)     */
/* ------------------------------------------------------------------ */

function CitationDetailPopover() {
  const j = useStore(jenniUi);
  const active = j.activeCitation!;
  const items = active.items && active.items.length > 0 ? active.items : [active.item];
  const index = Math.max(0, Math.min(active.index ?? 0, items.length - 1));
  const item = items[index] ?? active.item;
  const { rect, anchorEl } = active;
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: Event) => {
      if (!popRef.current?.contains(e.target as Node)) closeCitationPopover();
    };
    const onScroll = (e: Event) => {
      // Allow scrolling inside the popover's own context box; close when the document behind it scrolls so it never drifts!
      if (e.target instanceof Node && popRef.current?.contains(e.target)) return;
      // Something else on screen scrolling (the chat, a list) does not move the chip.
      if (anchorEl?.isConnected && e.target instanceof Node && !e.target.contains(anchorEl)) return;
      cancelCitationHoverTimers();
      closeCitationPopover();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeCitationPopover();
      else if (e.key === "ArrowLeft" && items.length > 1) {
        e.preventDefault();
        setActiveCitationIndex(index - 1);
      } else if (e.key === "ArrowRight" && items.length > 1) {
        e.preventDefault();
        setActiveCitationIndex(index + 1);
      }
    };
    document.addEventListener("mousedown", onOutside, true);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside, true);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [index, items.length]);

  // Hover: the card stays while the pointer is on it or on its chip.
  useEffect(() => {
    let follows = Boolean(anchorEl); // a card opened by a click waits for the pointer to come in first
    const onOver = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (t && (popRef.current?.contains(t) || anchorEl?.contains(t))) {
        follows = true;
        cancelCitationHoverTimers();
      } else if (follows && citationHoverOpenTimer === null) {
        scheduleCitationHoverClose();
      }
    };
    const onLeaveWindow = () => {
      if (follows) scheduleCitationHoverClose();
    };
    document.addEventListener("mouseover", onOver);
    document.documentElement.addEventListener("mouseleave", onLeaveWindow);
    return () => {
      document.removeEventListener("mouseover", onOver);
      document.documentElement.removeEventListener("mouseleave", onLeaveWindow);
    };
  }, [anchorEl]);

  const handleOpenSource = () => {
    openCitationSourceInSplit(item);
  };

  // Under the chip, or above it when there is more room there.
  const beside = useMemo((): React.CSSProperties | null => {
    if (!anchorEl) return null;
    const a = anchorEl.getBoundingClientRect();
    const gap = 6;
    const below = window.innerHeight - a.bottom - gap - 12;
    const above = a.top - gap - 12;
    const left = Math.max(16, Math.min(window.innerWidth - 340 - 16, a.left - 24));
    return below >= 340 || below >= above
      ? { top: a.bottom + gap, left, maxHeight: below }
      : { bottom: window.innerHeight - a.top + gap, left, maxHeight: above };
  }, [anchorEl]);

  const style: React.CSSProperties = beside ?? (rect
    ? {
        top: Math.min(window.innerHeight - 360, Math.max(56, rect.top)),
        left: Math.min(window.innerWidth - 380, Math.max(20, rect.left)),
      }
    : { top: "24%", left: "50%", transform: "translateX(-50%)" });

  const sourceTitle = item.vaultPath
    ? item.vaultPath.split("/").pop() ?? item.title
    : item.title;
  const excerptBody = item.citedQuote || item.abstract;

  // Determine exact file/source type badge & icon (PDF / IMG / MP4 / OUTLINE / MD / WEB / 발췌)
  const extMatch = (item.vaultPath ?? sourceTitle).match(/\.([a-z0-9]+)$/i);
  const rawExt = extMatch?.[1]?.toLowerCase() ?? "";
  const isPdf = item.previewKind === "pdf" || rawExt === "pdf" || item.type === "PDF";
  const isImg =
    item.previewKind === "image" ||
    ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(rawExt) ||
    item.type === "이미지";
  const isVideo =
    item.previewKind === "video" ||
    ["mp4", "webm", "mov", "m4v", "ogv"].includes(rawExt) ||
    item.type === "동영상";
  const isWeb = item.previewKind === "web" || Boolean(item.url) || item.type === "웹 링크";
  const isOutline = rawExt === "outline";
  const isHighlight = item.previewKind === "highlight" || item.type === "하이라이트";

  const typeBadge = isPdf
    ? { label: isHighlight ? "PDF 발췌" : "PDF", cls: "is-pdf", Icon: FileText }
    : isImg
      ? { label: isHighlight ? "이미지 발췌" : (rawExt ? rawExt.toUpperCase() : "IMG"), cls: "is-img", Icon: ImageIcon }
      : isVideo
        ? { label: rawExt ? rawExt.toUpperCase() : "MP4", cls: "is-video", Icon: Film }
        : isWeb
          ? { label: "웹 링크", cls: "is-web", Icon: Globe }
          : isOutline
            ? { label: isHighlight ? "OUTLINE 발췌" : "OUTLINE", cls: "is-outline", Icon: ListTree }
            : isHighlight
              ? { label: "발췌", cls: "is-hl", Icon: Highlighter }
              : { label: rawExt === "md" ? "MD" : item.type || "문서", cls: "is-doc", Icon: FileText };

  // Resolve vault image preview automatically when source is an image file without a custom crop thumbnail
  let previewImgSrc = item.thumbnailDataUrl;
  if (!previewImgSrc && isImg && item.vaultPath) {
    const vf = vault.getFileByPath(item.vaultPath);
    if (vf) {
      const emb = embedFor(vault, vf);
      if (emb && emb.kind === "image") previewImgSrc = emb.src;
    }
  }

  // The passage inside the text of its source, so users can scroll and read around it
  const context = useSourceContext(item.vaultPath, excerptBody || "", item.citedPage);

  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const highlightMarkRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const body = bodyScrollRef.current;
    const mark = highlightMarkRef.current;
    if (!body || !mark) return;
    window.requestAnimationFrame(() => {
      // Scroll ONLY the inner context box (never use scrollIntoView, which scrolls the document behind the popover!)
      const markRect = mark.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      const targetScroll =
        body.scrollTop + (markRect.top - bodyRect.top) - body.clientHeight / 2 + markRect.height / 2;
      body.scrollTop = Math.max(0, targetScroll);
    });
  }, [item.id, context.before]);

  const TypeIcon = typeBadge.Icon;

  // NotebookLM × Jenni hybrid source preview card:
  // Title on left + type pill on right, bordered scrollable context box with faded before/after context, and `분할 탭에서 크게 보기`
  return (
    <div
      ref={popRef}
      className="nlm-cit-popover"
      style={style}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="nlm-cit-head">
        <div className="nlm-cit-title-row">
          <div className="nlm-cit-title" title={sourceTitle}>
            {sourceTitle}
          </div>
          <span className={cx("nlm-cit-type-pill", typeBadge.cls)}>
            <TypeIcon size={11} />
            <span>{typeBadge.label}</span>
          </span>
        </div>
        {(item.sourceRef || item.citedPage) && (
          <div className="nlm-cit-sub">
            {item.sourceRef || (item.citedPage ? `p.${item.citedPage}` : "")}
          </div>
        )}
      </div>

      <div className="nlm-cit-context-frame">
        <div className="nlm-cit-body" ref={bodyScrollRef}>
          {previewImgSrc && (
            <div className="jn-cit-crop-wrap" onClick={handleOpenSource} title="분할 탭에서 크게 보기">
              <img src={previewImgSrc} alt={sourceTitle} className="jn-cit-crop-img" />
            </div>
          )}
          <div className="nlm-cit-excerpt">
            {context.before && <p className="nlm-cit-ctx-dim">{context.before}</p>}
            <p className="nlm-cit-ctx-focus">
              <mark ref={highlightMarkRef} className="dl-acc-hl">
                {context.highlight}
              </mark>
            </p>
            {context.isSummary && <div className="nlm-cit-ctx-label">원문</div>}
            {context.loading && <p className="nlm-cit-ctx-dim">원문을 불러오는 중…</p>}
            {context.after && <p className="nlm-cit-ctx-dim">{context.after}</p>}
          </div>
        </div>
      </div>

      <div className="nlm-cit-foot">
        <button
          type="button"
          className="dl-acc-open-btn"
          onClick={handleOpenSource}
        >
          <span>분할 탭에서 크게 보기</span>
          <ExternalLink size={11} />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Share Modal & Upgrade Modal (더미 모달)                           */
/* ------------------------------------------------------------------ */

function ShareModal() {
  const [copied, setCopied] = useState(false);
  return (
    <div className="jenni-modal-backdrop" onClick={() => jenniUi.set({ shareModalOpen: false })}>
      <div className="jenni-simple-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jenni-modal-header">
          <div className="jenni-modal-title-row">
            <FileText size={16} />
            <span>문서 공유 및 내보내기</span>
          </div>
          <button
            type="button"
            className="jenni-panel-icon-btn"
            onClick={() => jenniUi.set({ shareModalOpen: false })}
          >
            <X size={15} />
          </button>
        </div>
        <div className="jenni-simple-modal-body">
          <p className="jenni-simple-modal-desc">
            현재 마크다운 문서를 링크로 공유하거나 내보냅니다. (퍼블리싱 더미 모달)
          </p>
          <div className="jenni-share-link-row">
            <input type="text" readOnly value="https://vibedoc.studio/share/draft-2026-12-17" />
            <button
              type="button"
              className="jenni-mini-primary-btn"
              onClick={() => {
                void navigator.clipboard?.writeText("https://vibedoc.studio/share/draft-2026-12-17");
                setCopied(true);
                notice("공유 링크가 복사되었습니다");
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              <span>{copied ? "복사됨" : "복사"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function UpgradeModal() {
  return (
    <div className="jenni-modal-backdrop" onClick={() => jenniUi.set({ upgradeModalOpen: false })}>
      <div className="jenni-simple-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jenni-modal-header">
          <div className="jenni-modal-title-row">
            <Zap size={16} className="jenni-accent-icon" />
            <span>요금제 안내 (더미)</span>
          </div>
          <button
            type="button"
            className="jenni-panel-icon-btn"
            onClick={() => jenniUi.set({ upgradeModalOpen: false })}
          >
            <X size={15} />
          </button>
        </div>
        <div className="jenni-simple-modal-body">
          <p className="jenni-simple-modal-desc">
            무제한 AI 자동 완성, 학술 출처 자동 검증, 볼트 전체 리서치 인덱싱을 지원합니다.
          </p>
          <div className="jenni-plan-grid">
            <div className="jenni-plan-card">
              <div className="jenni-plan-name">Free</div>
              <div className="jenni-plan-price">₩0 / 월</div>
              <ul>
                <li>옵시디언 볼트 &amp; 라이브 프리뷰</li>
                <li>일일 AI 제안 및 채팅 체험</li>
              </ul>
            </div>
            <div className="jenni-plan-card is-featured">
              <div className="jenni-plan-name">Pro</div>
              <div className="jenni-plan-price">₩24,000 / 월</div>
              <ul>
                <li>무제한 AI 자동 완성 &amp; 인용 검색</li>
                <li>참고문헌 APA/MLA/IEEE 내보내기</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
