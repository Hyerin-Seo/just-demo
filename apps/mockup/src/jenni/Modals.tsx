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
import { acceptGhostSuggestion, embedFor, ghostSuggestionField, setGhostSuggestion } from "@just-demo/editor";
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

/**
 * Renders all Jenni-style modals & popovers (Prompt drawer, Inline AI Edit,
 * Citation Search, Citation Detail, Share, Upgrade).
 * Designed with clean boundaries so real backend handlers can be plugged in later.
 */
export function JenniModalHost() {
  const j = useStore(jenniUi);
  const [refineAnchor, setRefineAnchor] = useState<{
    top: number;
    left: number;
    width?: number;
    editRange?: { from: number; to: number; text: string };
  } | null>(null);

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
      } else if (detail.action === "cite") {
        jenniUi.set({ citationSearchOpen: true });
      } else if (detail.action === "review") {
        settings.set({ rightOpen: true });
        jenniUi.set({ rightPanelMode: "review" });
        if (detail.label) notice(`검토 패널을 열었습니다 (${detail.label})`);
      }
    };
    const onOpenRefine = (e: Event) => {
      const detail = (e as CustomEvent<{ rect?: { top: number; left: number; width?: number } }>).detail;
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
    group: "포스트잇",
    items: [
      { label: "포스트잇으로 디벨롭", icon: StickyNote, action: "open-memo" as const },
    ],
  },
  {
    group: "작성",
    items: [
      { label: "주제에 집중", icon: Target, action: "refine" as const },
      { label: "이 문단 완성", icon: FileText, action: "refine" as const },
    ],
  },
  {
    group: "다듬기",
    items: [
      { label: "참신함 높이기", icon: Lightbulb, action: "refine" as const },
      { label: "표현 단순화", icon: Type, action: "refine" as const },
    ],
  },
  {
    group: "인용",
    items: [
      { label: "인용 없이 다시 쓰기", icon: MessageSquareOff, action: "refine" as const },
      { label: "근거 자료 검증", icon: ShieldCheck, action: "refine" as const },
      { label: "내 라이브러리에서 인용", icon: BookOpen, action: "refine" as const },
    ],
  },
];

function GhostRefinePopover({
  anchor,
  onClose,
}: {
  anchor: { top: number; left: number; width?: number; editRange?: { from: number; to: number; text: string } };
  onClose: () => void;
}) {
  const [input, setInput] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [attachedSources, setAttachedSources] = useState<string[]>([]);
  const [webOn, setWebOn] = useState(false);
  const [libOn, setLibOn] = useState(false);
  const [saveToMemo, setSaveToMemo] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [phase, setPhase] = useState<"compose" | "running" | "result">("compose");
  const [showDiff, setShowDiff] = useState(false);
  const [showReasons, setShowReasons] = useState(true);
  const [savedSlotId, setSavedSlotId] = useState<string | null>(null);
  const [history, setHistory] = useState<{
    originalText: string;
    originalCitation?: string;
    currentText: string;
    currentCitation?: string;
    lineNo: number;
    reasons: string[];
  } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const followUpRef = useRef<HTMLInputElement>(null);
  const runTimerRef = useRef<number | null>(null);

  const editorView = activeEditor.api?.getEditorView();
  const scrollHost = editorView?.scrollDOM ?? null;

  // Anchor directly inside view.scrollDOM with `position: absolute` so the card moves natively with the block!
  const posStyle = useMemo<React.CSSProperties>(() => {
    if (scrollHost && editorView) {
      const scrollRect = scrollHost.getBoundingClientRect();
      const contentRect = editorView.contentDOM.getBoundingClientRect();
      const padL = parseFloat(window.getComputedStyle(editorView.contentDOM).paddingLeft) || 0;
      const padR = parseFloat(window.getComputedStyle(editorView.contentDOM).paddingRight) || 0;
      const width = Math.max(360, Math.round(contentRect.width - padL - padR));
      const left = Math.round(contentRect.left - scrollRect.left + scrollHost.scrollLeft + padL);
      const top = Math.round(anchor.top - scrollRect.top + scrollHost.scrollTop);
      return { position: "absolute", top, left, width };
    }
    const width = Math.min(Math.max(anchor.width ?? 640, 400), Math.min(720, window.innerWidth - 48));
    const left = Math.max(16, Math.min(window.innerWidth - width - 16, anchor.left));
    const top = Math.max(56, anchor.top);
    return { position: "fixed", top, left, width };
  }, [anchor.left, anchor.top, anchor.width, editorView, scrollHost]);
  const presetMaxHeight = 320;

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
      const t = e.target as Node | null;
      if (t && wrapRef.current?.contains(t)) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onOutsideDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onOutsideDown);
      if (runTimerRef.current) window.clearTimeout(runTimerRef.current);
    };
  }, [onClose]);

  const executeRefine = (promptLabel: string, isFollowUp = false) => {
    const trimmed = promptLabel.trim();
    if (!trimmed) return;
    const view = activeEditor.api?.getEditorView();
    const isBlockEdit = Boolean(anchor.editRange);
    const prevGhost = view?.state.field(ghostSuggestionField, false);
    const origText = history?.originalText ?? (isBlockEdit ? anchor.editRange!.text : prevGhost?.text ?? "");
    const origCit = history?.originalCitation ?? (isBlockEdit ? undefined : prevGhost?.citation);

    setMentionOpen(false);
    setPhase("running");
    if (isFollowUp) setFollowUp("");
    else setInput("");

    if (runTimerRef.current) window.clearTimeout(runTimerRef.current);
    runTimerRef.current = window.setTimeout(() => {
      runTimerRef.current = null;
      const sourcesWithContext = [
        ...attachedSources,
        ...(libOn && attachedSources.length === 0 ? ["라이브러리"] : []),
      ];

      if (isBlockEdit && anchor.editRange && view) {
        const lineNo = view.state.doc.lineAt(Math.min(anchor.editRange.from, view.state.doc.length)).number;
        const srcPrefix = sourcesWithContext.length > 0 ? `${sourcesWithContext.join(" · ")}을(를) 반영해 ` : "";
        const editedText =
          trimmed === "표현 단순화"
            ? `${srcPrefix}핵심 논지와 근거를 간결하게 정리하면, ${origText.slice(0, 60).trim()}의 의미를 더욱 명확히 전달할 수 있습니다.`
            : trimmed === "인용 없이 다시 쓰기"
              ? origText.replace(/\s*\([^)]+\)\.?/g, "").trim() + " — 이러한 맥락을 중심으로 논지를 자연스럽게 연결했습니다."
              : `${origText} — ${srcPrefix}"${trimmed}" 요청을 반영해 구체적 근거와 논리 흐름을 보강했습니다.`;
        const reasonBullet =
          attachedSources.length > 0
            ? `"${trimmed}" 지시에 따라 ${attachedSources.join(", ")} 자료를 근거로 선택 블록을 다듬었습니다.`
            : `"${trimmed}" 요청을 반영해 선택 블록의 표현과 논리 연결을 개선했습니다.`;

        setHistory((prev) => ({
          originalText: origText,
          originalCitation: origCit,
          currentText: editedText,
          currentCitation: undefined,
          lineNo,
          reasons: [...(prev?.reasons ?? []), reasonBullet],
        }));
        setPhase("result");
        window.requestAnimationFrame(() => followUpRef.current?.focus());
        return;
      }

      const res = refineActiveGhost(trimmed, { sources: sourcesWithContext });
      if (!res) {
        setPhase("compose");
        return;
      }

      const reasonBullet =
        attachedSources.length > 0
          ? `"${trimmed}" 지시에 따라 ${attachedSources.join(", ")} 자료를 근거로 문장을 구체화했습니다.`
          : `"${trimmed}" 요청을 반영해 문장의 논리 연결과 표현을 다듬었습니다.`;

      setHistory((prev) => ({
        originalText: origText,
        originalCitation: origCit,
        currentText: res.text,
        currentCitation: res.citation,
        lineNo: res.lineNo,
        reasons: [...(prev?.reasons ?? []), reasonBullet],
      }));
      setPhase("result");
      window.requestAnimationFrame(() => followUpRef.current?.focus());
    }, 420);
  };

  const persistAsMemo = (): string | null => {
    if (savedSlotId) return savedSlotId;
    const activePath = getWritingTab()?.view.path ?? "";
    const view = activeEditor.api?.getEditorView();
    if (!activePath || !view || !history) return null;

    const memoText = history.reasons.join("\n");
    const saved = saveSlotMemo({
      pagePath: activePath,
      lineNo: history.lineNo,
      anchorSnippet: history.currentText.slice(0, 32),
      memo: memoText,
      sources: attachedSources,
      prompt: history.reasons[0] ?? "제안 다듬기 메모",
      draftText: history.currentText,
      citation: history.currentCitation,
    });
    slotMemoStore.set({ activeSlotId: saved.id });
    setSavedSlotId(saved.id);

    const curGhost = view.state.field(ghostSuggestionField, false);
    if (curGhost) {
      view.dispatch({
        effects: setGhostSuggestion.of({
          ...curGhost,
          sourceBadge: `근거: Context 1건${attachedSources.length ? ` · 자료 ${attachedSources.length}` : ""}`,
          sourceBadgeTitle: `메모: ${history.reasons[0] ?? ""} (클릭해서 열기)`,
          sourceSlotId: saved.id,
          sourcePath: activePath,
        }),
      });
    }
    notice("근거와 다듬기 내용을 Context에 저장했습니다");
    return saved.id;
  };

  const handleComplete = () => {
    if ((saveToMemo || attachedSources.length > 0) && !savedSlotId) {
      persistAsMemo();
    }
    const view = activeEditor.api?.getEditorView();
    if (anchor.editRange && history && view) {
      const docLen = view.state.doc.length;
      const from = Math.max(0, Math.min(anchor.editRange.from, docLen));
      const to = Math.max(from, Math.min(anchor.editRange.to, docLen));
      view.dispatch({
        changes: { from, to, insert: history.currentText },
        userEvent: "input.complete",
      });
      view.focus();
      notice("편집된 내용이 본문에 반영되었습니다");
    } else if (view) {
      acceptGhostSuggestion(view);
    }
    onClose();
  };

  const handleUndo = () => {
    const view = activeEditor.api?.getEditorView();
    if (view && history) {
      const cur = view.state.field(ghostSuggestionField, false);
      if (cur) {
        view.dispatch({
          effects: setGhostSuggestion.of({
            ...cur,
            text: history.originalText,
            citation: history.originalCitation,
          }),
        });
      }
      notice("실행 취소되었습니다. 이전 제안으로 복원했습니다.");
    }
    setPhase("compose");
    setShowDiff(false);
    setHistory(null);
  };

  const openMemoCardForGhost = () => {
    const view = activeEditor.api?.getEditorView();
    const curGhost = view?.state.field(ghostSuggestionField, false);
    const lineNo =
      view && anchor.editRange
        ? view.state.doc.lineAt(Math.min(anchor.editRange.from, view.state.doc.length)).number
        : view && curGhost
          ? view.state.doc.lineAt(Math.min(curGhost.pos, view.state.doc.length)).number
          : view
            ? view.state.doc.lineAt(view.state.selection.main.head).number
            : undefined;
    onClose();
    window.dispatchEvent(new CustomEvent("jenni:open-slot-fill", { detail: { lineNo } }));
  };

  const hasText = input.trim().length > 0;
  const hasFollowUp = followUp.trim().length > 0;

  const content = (
    <div
      ref={wrapRef}
      className="jenni-refine-inline-wrap"
      style={posStyle}
      onMouseDown={(e) => e.stopPropagation()}
    >
        {/* Phase 1: Compose (Jenni AI Edit wide prompt box) */}
        {phase === "compose" && (
          <>
            <div className="jenni-refine-wide-box">
              <div className="jenni-refine-top-bar">
                <button
                  type="button"
                  className={cx("jenni-refine-plus-btn", mentionOpen && "is-active")}
                  title="참고 자료·PDF·발췌 문장 첨부"
                  aria-label="자료 첨부"
                  onClick={() => setMentionOpen((v) => !v)}
                >
                  <Plus size={14} />
                </button>
                <button
                  type="button"
                  className={cx("jenni-refine-toggle-pill", webOn && "is-on")}
                  onClick={() => setWebOn((v) => !v)}
                >
                  <Globe size={13} />
                  <span>{webOn ? "웹 켬" : "웹 끔"}</span>
                </button>
                <button
                  type="button"
                  className={cx("jenni-refine-toggle-pill", libOn && "is-on")}
                  onClick={() => setLibOn((v) => !v)}
                >
                  <Library size={13} />
                  <span>{libOn ? "라이브러리 켬" : "라이브러리 끔"}</span>
                </button>
                <button
                  type="button"
                  className={cx("jenni-refine-toggle-pill", (saveToMemo || attachedSources.length > 0) && "is-on")}
                  title="켜두면 이 다듬기 지시와 자료를 Context에 함께 저장합니다"
                  onClick={() => setSaveToMemo((v) => !v)}
                >
                  <StickyNote size={13} />
                  <span>{saveToMemo || attachedSources.length > 0 ? "포스트잇 저장 켬" : "포스트잇 저장"}</span>
                </button>
              </div>

              {attachedSources.length > 0 && (
                <div className="jenni-refine-chips">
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
                className="jenni-refine-wide-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (hasText) executeRefine(input);
                }}
              >
                <input
                  ref={inputRef}
                  type="text"
                  className="jenni-refine-wide-input"
                  placeholder="프롬프트를 입력하거나 프리셋을 선택하여 제안을 개선하세요..."
                  value={input}
                  onChange={(e) => {
                    const v = e.target.value;
                    setInput(v);
                    if (v.endsWith("@")) setMentionOpen(true);
                  }}
                  autoFocus
                />
                <button
                  type="submit"
                  className={cx("jenni-refine-send-btn", hasText && "is-ready")}
                  disabled={!hasText}
                  aria-label="제안 다듬기 실행"
                  title="전송 (Enter)"
                >
                  <ArrowUp size={15} strokeWidth={2.3} />
                </button>
              </form>
            </div>

            {mentionOpen && (
              <div className="jenni-refine-preset-card is-mention">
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
                    <FileText size={14} className="jenni-refine-preset-ico" />
                    <span>{name}</span>
                  </button>
                ))}
              </div>
            )}

            {!mentionOpen && (
              <div className="jenni-refine-preset-card" style={{ maxHeight: presetMaxHeight }}>
                {JENNI_REFINE_GROUPS.map((g) => (
                  <div key={g.group} className="jenni-refine-preset-group">
                    <div className="jenni-refine-group-label">{g.group}</div>
                    {g.items.map(({ label, icon: Icon, action }) => (
                      <button
                        key={label}
                        type="button"
                        className="jenni-refine-preset-item"
                        onClick={() => (action === "open-memo" ? openMemoCardForGhost() : executeRefine(label))}
                      >
                        <Icon size={15} className="jenni-refine-preset-ico" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* Phase 2: Running (Jenni "다음 단계 계획 중" card) */}
        {phase === "running" && (
          <div className="jenni-refine-wide-box jenni-refine-running-box">
            <div className="jenni-refine-running-row">
              <Loader2 size={15} className="jenni-spin jenni-refine-preset-ico" />
              <span>근거와 문맥을 바탕으로 제안을 다듬는 중...</span>
            </div>
            <button
              type="button"
              className="jenni-refine-stop-btn"
              title="중지"
              onClick={() => {
                if (runTimerRef.current) window.clearTimeout(runTimerRef.current);
                setPhase(history ? "result" : "compose");
              }}
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* Phase 3: Result + See edits Diff + Collapsible Reasons/Notes + Follow-up chat + Complete/Undo */}
        {phase === "result" && history && (
          <>
            <div className="jenni-refine-result-card">
              <div className="jenni-refine-result-head">
                <span className="jenni-refine-result-status">
                  <Check size={14} className="jenni-refine-check-ico" />
                  <span>제안이 다듬어졌습니다</span>
                </span>
                <div className="jenni-refine-result-head-actions">
                  <button
                    type="button"
                    className={cx("jenni-refine-see-edits-btn", showDiff && "is-active")}
                    onClick={() => setShowDiff((v) => !v)}
                  >
                    {showDiff ? "Hide edits" : "See edits"}
                  </button>
                  <button type="button" className="jenni-refine-icon-btn" title="좋아요">
                    <ThumbsUp size={13} />
                  </button>
                  <button type="button" className="jenni-refine-icon-btn" title="싫어요" onClick={handleUndo}>
                    <ThumbsDown size={13} />
                  </button>
                </div>
              </div>

              {showDiff && (
                <div className="jenni-refine-diff-box">
                  {history.originalText && (
                    <span className="jenni-diff-del">
                      {history.originalText}
                      {history.originalCitation ? ` ${history.originalCitation}` : ""}
                    </span>
                  )}{" "}
                  <span className="jenni-diff-ins">
                    {history.currentText}
                    {history.currentCitation ? ` ${history.currentCitation}` : ""}
                  </span>
                </div>
              )}

              <div className="jenni-refine-reasons-section">
                <button
                  type="button"
                  className={cx("jenni-refine-reasons-toggle", showReasons && "is-open")}
                  onClick={() => setShowReasons((v) => !v)}
                >
                  {showReasons ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>무엇이 변경되었고 이유는 (포스트잇)</span>
                </button>
                {showReasons && (
                  <ul className="jenni-refine-reasons-list">
                    {history.reasons.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>

              {attachedSources.length > 0 && (
                <div className="jenni-refine-chips is-result">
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
                className="jenni-refine-followup-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (hasFollowUp) executeRefine(followUp, true);
                }}
              >
                <button
                  type="button"
                  className={cx("jenni-refine-plus-btn", mentionOpen && "is-active")}
                  title="추가 근거 자료 첨부"
                  onClick={() => setMentionOpen((v) => !v)}
                >
                  <Plus size={14} />
                </button>
                <input
                  ref={followUpRef}
                  type="text"
                  className="jenni-refine-wide-input"
                  placeholder="변경 요청... (추가 근거·뉘앙스 이어서 대화)"
                  value={followUp}
                  onChange={(e) => setFollowUp(e.target.value)}
                />
                <button
                  type="submit"
                  className={cx("jenni-refine-send-btn", hasFollowUp && "is-ready")}
                  disabled={!hasFollowUp}
                  aria-label="추가 변경 요청"
                >
                  <ArrowUp size={15} strokeWidth={2.3} />
                </button>
              </form>
            </div>

            {mentionOpen && (
              <div className="jenni-refine-preset-card is-mention">
                <div className="jenni-refine-group-label">추가 근거 자료 첨부</div>
                {mentionCandidates.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="jenni-refine-preset-item"
                    onClick={() => {
                      setAttachedSources((prev) => (prev.includes(name) ? prev : [...prev, name]));
                      setSaveToMemo(true);
                      setMentionOpen(false);
                      followUpRef.current?.focus();
                    }}
                  >
                    <FileText size={14} className="jenni-refine-preset-ico" />
                    <span>{name}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Jenni-style bottom action menu: 완료 / 메모로 저장 / 실행 취소 */}
            {!mentionOpen && (
              <div className="jenni-refine-action-menu">
                <button type="button" className="jenni-refine-action-item is-primary" onClick={handleComplete}>
                  <Check size={14} />
                  <span>완료</span>
                </button>
                <button
                  type="button"
                  className={cx("jenni-refine-action-item", savedSlotId && "is-saved")}
                  onClick={() => persistAsMemo()}
                >
                  <StickyNote size={14} />
                  <span>{savedSlotId ? "Context에 저장됨" : "근거(Context)로 저장"}</span>
                </button>
                <button type="button" className="jenni-refine-action-item" onClick={handleUndo}>
                  <Undo2 size={14} />
                  <span>실행 취소</span>
                </button>
              </div>
            )}
          </>
        )}
    </div>
  );

  return scrollHost ? createPortal(content, scrollHost) : content;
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
