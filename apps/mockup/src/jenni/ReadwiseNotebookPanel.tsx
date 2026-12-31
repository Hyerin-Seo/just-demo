import { useEffect, useMemo, useRef, useState } from "react";
import "./arena-inbox.css";
import {
  BookOpen,
  Calendar,
  Check,
  ChevronLeft,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  Globe,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  List,
  ListTree,
  MessageCircle,
  Mic,
  Play,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { embedFor } from "@just-demo/editor";
import { generateNodeId, type OutlineNode } from "@vibe/outliner/core";
import { activeEditor, createStore, layout, openFile, settings, useStore, vault } from "../app/store";
import { writeOutlineText } from "../outline/outline-document";
import {
  HARVEST_CLIP_MIME,
  addFabricQuickCapture,
  clearActiveHarvestDrag,
  ensureHighlightClassified,
  exportHighlightsToMarkdown,
  findRelatedItems,
  pdfHighlightStore,
  readwisePrefsStore,
  removePdfHighlightMark,
  runGhostreaderOnHighlight,
  setActiveHarvestDrag,
  setReadwiseDocNote,
  smartSearchHighlights,
  synthesizeHighlightsToMarkdown,
  toggleHighlightFavorite,
  updateHighlightNote,
  type HarvestClipDragPayload,
  type PdfHighlightMark,
} from "./doc-library-store";
import { addChatContextChip, addChatImageAttachment } from "./store";

export interface ReadwiseNotebookPanelProps {
  /** If provided, scopes to this single source path (Margin Panel). If omitted, shows ALL vault captures/highlights (Global Fabric Hub). */
  sourcePath?: string;
  sourceTitle?: string;
  onJumpToMark?: (mark: PdfHighlightMark) => void;
  onClose?: () => void;
}

const SMART_QUERY_HINTS = [
  "파리 야간",
  "사진",
  "영상",
  "음성",
  "즐겨찾기",
];

const DUMMY_VOICE_SAMPLES = [
  "루브르 야간 개장 시간대와 센강 일몰 타임랩스를 Day 1 하이라이트로 묶어서 서론에 배치하자.",
  "서양 미술사 문헌 검토에서는 시대별 양식 변화와 사회적 맥락의 연결을 핵심 축으로 잡아야 한다.",
  "Fabric 스타일로 태그 관리 없이 AI가 자동으로 스페이스를 묶어주는 흐름을 데모 핵심으로 보여주자.",
];

/** Strip raw markdown symbols (**, `, ##) for clean Apple/Fabric card typography. */
function cleanPreviewText(raw: string): string {
  return raw
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[*`]+/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveCardImageSrc(m: PdfHighlightMark): string | null {
  if (m.thumbnailDataUrl) return m.thumbnailDataUrl;
  if (m.mediaKind === "image" && m.pdfPath) {
    const f = vault.getFileByPath(m.pdfPath);
    if (f) {
      const emb = embedFor(vault, f);
      if (emb?.kind === "image") return emb.src;
    }
  }
  return null;
}

function formatLinkHost(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 28);
  }
}

export const inboxFilterStore = createStore<{
  sourcePath: string | null;
  sourceTitle: string | null;
  nonce: number;
}>({
  sourcePath: null,
  sourceTitle: null,
  nonce: 0,
});

/** Opens the Left Sidebar `수집함` tab filtered to a specific source file/URL. */
export function openInboxForSource(sourcePath: string, sourceTitle?: string) {
  const prev = inboxFilterStore.get();
  const isSame = prev.sourcePath === sourcePath && settings.get().leftOpen && settings.get().leftTab === "highlights";
  if (isSame) {
    inboxFilterStore.set({ sourcePath: null, sourceTitle: null, nonce: prev.nonce + 1 });
    return;
  }
  inboxFilterStore.set({
    sourcePath,
    sourceTitle: sourceTitle ?? (sourcePath.split("/").pop() ?? sourcePath),
    nonce: prev.nonce + 1,
  });
  settings.set({ leftOpen: true, leftTab: "highlights" });
}

export function clearInboxSourceFilter() {
  inboxFilterStore.set({ sourcePath: null, sourceTitle: null, nonce: inboxFilterStore.get().nonce + 1 });
}

export function ReadwiseNotebookPanel({
  sourcePath,
  sourceTitle,
  onJumpToMark,
  onClose,
}: ReadwiseNotebookPanelProps) {
  const hlState = useStore(pdfHighlightStore);
  const prefs = useStore(readwisePrefsStore);
  const inboxFilter = useStore(inboxFilterStore);

  const [query, setQuery] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [colorFilter, setColorFilter] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"list" | "grid">(sourcePath ? "list" : "grid");
  const [captureOpen, setCaptureOpen] = useState(false);
  const [quickInput, setQuickInput] = useState("");
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [detailStack, setDetailStack] = useState<string[]>([]);

  useEffect(() => {
    if (inboxFilter.nonce > 0) {
      setDetailStack([]);
      setFavOnly(false);
      setColorFilter(null);
    }
  }, [inboxFilter.nonce]);

  const activeDetailId = detailStack[detailStack.length - 1] ?? null;
  const openDetail = (id: string) => setDetailStack((prev) => (prev[prev.length - 1] === id ? prev : [...prev, id]));
  const closeDetail = () => setDetailStack([]);
  const backDetail = () => setDetailStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : []));

  useEffect(() => {
    if (!activeDetailId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDetail();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [activeDetailId]);

  const openMarkOriginalSource = (m: PdfHighlightMark) => {
    if (onJumpToMark) {
      onJumpToMark(m);
    } else if (m.pdfPath && !m.pdfPath.startsWith("http") && vault.getFileByPath(m.pdfPath)) {
      openFile(m.pdfPath, "tab");
    } else if (m.url) {
      window.open(m.url, "_blank", "noopener,noreferrer");
    } else {
      notice("연결된 원본 파일이 없는 빠른 메모입니다.");
    }
  };
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedRelatedId, setExpandedRelatedId] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [docNoteOpen, setDocNoteOpen] = useState(false);
  const docNoteRef = useRef<HTMLTextAreaElement>(null);
  const voiceIdxRef = useRef(0);

  useEffect(() => {
    if (!sourcePath) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable) return;
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setDocNoteOpen(true);
        window.requestAnimationFrame(() => docNoteRef.current?.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sourcePath]);

  const activeSourceFilter = sourcePath ?? inboxFilter.sourcePath;

  const classifiedMarks = useMemo(() => {
    const raw = activeSourceFilter
      ? hlState.marks.filter((m) => {
          if (m.pdfPath === activeSourceFilter) return true;
          const a = m.pdfPath.split("/").pop()?.toLowerCase();
          const b = activeSourceFilter.split("/").pop()?.toLowerCase();
          return Boolean(a && b && a === b);
        })
      : hlState.marks;
    return [...raw]
      .map(ensureHighlightClassified)
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }, [hlState.marks, activeSourceFilter]);

  // Dynamic AI search keyword suggestions extracted from actual collected marks
  const aiSuggestedKeywords = useMemo(() => {
    const freq = new Map<string, number>();
    for (const m of classifiedMarks) {
      const kws = [...(m.tags ?? []), ...(m.aiKeywords ?? [])];
      for (const kw of kws) {
        const clean = kw.replace(/^#/, "").trim();
        if (clean.length < 2) continue;
        freq.set(clean, (freq.get(clean) ?? 0) + 1);
      }
    }
    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([k]) => k);
  }, [classifiedMarks]);

  const favCount = useMemo(
    () => classifiedMarks.filter((m) => m.favorited).length,
    [classifiedMarks],
  );

  const filtered = useMemo(() => {
    let list = classifiedMarks;
    if (favOnly) list = list.filter((m) => Boolean(m.favorited));
    if (colorFilter) list = list.filter((m) => (m.color ?? "yellow") === colorFilter);
    return smartSearchHighlights(list, query);
  }, [classifiedMarks, favOnly, colorFilter, query]);

  const selectedMarks = useMemo(
    () => classifiedMarks.filter((m) => selectedIds.includes(m.id)),
    [classifiedMarks, selectedIds],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const docNote = sourcePath ? prefs.docNotesByPath[sourcePath] ?? "" : "";
  const titleLabel = sourceTitle || (sourcePath ? sourcePath.split("/").pop() ?? sourcePath : "Fabric 수집함");

  const handleQuickCapture = () => {
    const text = quickInput.trim();
    if (!text) return;
    const isUrl = /^https?:\/\//i.test(text);
    const created = addFabricQuickCapture({ kind: isUrl ? "web" : "note", text });
    setQuickInput("");
    setCaptureOpen(false);
    notice(`"${created.aiSpace}"에 자동 정리했습니다.`);
  };

  const handleVoiceCapture = () => {
    if (recordingVoice) return;
    setRecordingVoice(true);
    window.setTimeout(() => {
      const text = DUMMY_VOICE_SAMPLES[voiceIdxRef.current % DUMMY_VOICE_SAMPLES.length];
      voiceIdxRef.current += 1;
      const created = addFabricQuickCapture({ kind: "voice", text });
      setRecordingVoice(false);
      notice(`음성 받아쓰기 완료 → "${created.aiSpace}"에 자동 정리됨`);
    }, 650);
  };

  const handleSynthesizeToCurrentDoc = () => {
    if (selectedMarks.length === 0) return;
    const md = synthesizeHighlightsToMarkdown(selectedMarks);
    const view = activeEditor.api?.getEditorView();
    const activeTabPath = layout.getActiveTab()?.view.path ?? "";
    const activeDocName = activeTabPath.split("/").pop() || "현재 문서";
    if (view) {
      const pos = view.state.selection.main.to;
      const prefix = pos > 0 && view.state.sliceDoc(pos - 1, pos) !== "\n" ? "\n\n" : "\n";
      const insertFrom = pos + prefix.length;
      const insertTo = insertFrom + md.length;
      view.dispatch({
        changes: { from: pos, to: pos, insert: prefix + md },
        selection: { anchor: insertFrom, head: insertTo },
        scrollIntoView: true,
        userEvent: "input.paste",
      });
      view.focus();
      const insertedLine = view.state.doc.lineAt(Math.min(insertFrom, view.state.doc.length)).number;
      notice(`"${activeDocName}" ${insertedLine}번째 줄에 ${selectedMarks.length}개 항목 초안을 삽입했습니다 (Ctrl+Z로 되돌리기).`);
    } else {
      navigator.clipboard?.writeText(md).catch(() => {});
      notice("열린 마크다운 문서가 없어 합성 초안을 클립보드에 복사했습니다.");
    }
  };

  const handleSynthesizeToNewOutline = () => {
    if (selectedMarks.length === 0) return;
    const now = Date.now();
    const bySpace = new Map<string, PdfHighlightMark[]>();
    for (const m of selectedMarks) {
      const sp = m.aiSpace || "수집된 근거";
      bySpace.set(sp, [...(bySpace.get(sp) ?? []), m]);
    }
    const rootNodes: OutlineNode[] = [...bySpace.entries()].map(([space, list]) => ({
      id: generateNodeId(),
      text: space,
      children: list.map((m) => ({
        id: generateNodeId(),
        text: `${m.excerpt}${m.note ? ` — ${m.note}` : ""}`,
        children: [],
        createdAt: now,
        updatedAt: now,
      })),
      createdAt: now,
      updatedAt: now,
    }));
    const outPath = vault.getAvailablePathInFolder("", "AI 합성 아웃라인", "outline");
    const baseName = outPath.replace(/\.outline$/i, "").split("/").pop() || "AI 합성 아웃라인";
    const content = writeOutlineText(
      {
        id: `ol-synth-${now}`,
        title: baseName,
        rootNodes,
        defaultView: "bullets",
        createdAt: now,
        updatedAt: now,
      },
      baseName,
    );
    const createdFile = vault.create(outPath, content);
    if (createdFile) openFile(createdFile.path, "tab");
    notice(`${selectedMarks.length}개 하이라이트로 새 아웃라인("${baseName}")을 생성했습니다.`);
  };

  const handleSendSelectedToChat = () => {
    if (selectedMarks.length === 0) return;
    for (const m of selectedMarks) {
      const srcName = m.pdfPath.split("/").pop() ?? m.pdfPath;
      addChatContextChip({
        kind: "quote",
        label: `${m.aiSpace ?? "클립"} · ${srcName}`,
        path: m.pdfPath.startsWith("http") ? undefined : m.pdfPath,
        detail: `${m.excerpt}${m.note ? `\n메모: ${m.note}` : ""}`,
      });
      if (m.thumbnailDataUrl) {
        addChatImageAttachment({
          dataUrl: m.thumbnailDataUrl,
          label: srcName,
          path: m.pdfPath,
        });
      }
    }
    notice(`${selectedMarks.length}개 하이라이트를 AI 채팅 컨텍스트에 첨부했습니다.`);
  };

  const buildPayload = (m: PdfHighlightMark): HarvestClipDragPayload => {
    const baseName = m.pdfPath.split("/").pop() ?? m.pdfPath;
    const loc = m.timestampLabel ? m.timestampLabel : m.mediaKind === "pdf" ? `p.${m.page}` : "";
    return {
      kind: "highlight",
      title: m.title || m.excerpt.slice(0, 60),
      excerpt: m.excerpt,
      insertText: m.note ? `> ${m.excerpt}\n- ${m.note}` : m.excerpt,
      path: m.pdfPath,
      url: m.url,
      page: m.page,
      sourceRef: loc ? `${baseName} · ${loc}` : baseName,
      thumbnailDataUrl: m.thumbnailDataUrl,
      color: m.color ?? "yellow",
    };
  };

  const kindIcon = (m: PdfHighlightMark) => {
    if (m.mediaKind === "image") return <ImageIcon size={11} />;
    if (m.mediaKind === "video") return <Video size={11} />;
    if (m.mediaKind === "voice" || m.mediaKind === "audio") return <Mic size={11} />;
    if (m.mediaKind === "web" || m.url) return <Globe size={11} />;
    return <FileText size={11} />;
  };

  return (
    <aside className={cx("rw-notebook fb-hub", !sourcePath && "is-global")} aria-label="Fabric 셀프-오거나이징 수집함">
      {/* Minimal Fabric Header */}
      <div className="fb-min-head">
        <div className="fb-min-title-wrap">
          <span className="fb-min-title">{sourcePath ? "Clips" : "수집함"}</span>
          <span className="fb-min-count">{classifiedMarks.length}</span>
        </div>
        <div className="rw-nb-actions">
          {!sourcePath && (
            <button
              type="button"
              className={cx("rw-nb-ico-btn", captureOpen && "is-active")}
              title="빠른 메모 · 음성 · 링크 추가"
              onClick={() => setCaptureOpen((v) => !v)}
            >
              <Plus size={14} />
            </button>
          )}
          <button
            type="button"
            className={cx("rw-nb-ico-btn", viewMode === "grid" && "is-active")}
            title={viewMode === "grid" ? "리스트 보기" : "비주얼 카드 보기"}
            onClick={() => setViewMode((v) => (v === "grid" ? "list" : "grid"))}
          >
            {viewMode === "grid" ? <List size={13} /> : <LayoutGrid size={13} />}
          </button>
          <button
            type="button"
            className="rw-nb-ico-btn"
            title="마크다운으로 복사"
            disabled={classifiedMarks.length === 0}
            onClick={() => {
              const md = exportHighlightsToMarkdown(titleLabel, classifiedMarks, docNote);
              navigator.clipboard?.writeText(md).catch(() => {});
              notice(`${classifiedMarks.length}개 항목을 마크다운으로 복사했습니다.`);
            }}
          >
            <Download size={13} />
          </button>
          {onClose && (
            <button type="button" className="rw-nb-ico-btn" title="닫기 (Shift+1)" onClick={onClose}>
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Expandable Quick Capture (only shown when + clicked) */}
      {!sourcePath && captureOpen && (
        <form
          className="fb-quick-capture"
          onSubmit={(e) => {
            e.preventDefault();
            handleQuickCapture();
          }}
        >
          <input
            type="text"
            className="fb-qc-input"
            placeholder="메모 · 링크 입력 후 Enter..."
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            autoFocus
          />
          <button
            type="button"
            className={cx("fb-qc-btn", recordingVoice && "is-recording")}
            title="음성 메모 받아쓰기"
            onClick={handleVoiceCapture}
          >
            <Mic size={13} />
          </button>
        </form>
      )}

      {/* Document-level Note (Shift+N) */}
      {sourcePath && (
        <div className="rw-nb-docnote-box">
          <button type="button" className="rw-nb-docnote-toggle" onClick={() => setDocNoteOpen((v) => !v)}>
            <span>문서 전체 노트 {docNote.trim() ? "· 작성됨" : ""}</span>
            <span className="rw-nb-kbd">Shift+N</span>
          </button>
          {docNoteOpen && (
            <textarea
              ref={docNoteRef}
              className="rw-nb-docnote-input"
              rows={3}
              placeholder="이 문서 전체에 대한 요약이나 핵심 인사이트를 기록하세요..."
              value={docNote}
              onChange={(e) => setReadwiseDocNote(sourcePath, e.target.value)}
            />
          )}
        </div>
      )}

      {/* Clean Single Search + Horizontal Scrollable AI Spaces */}
      <div className="fb-min-controls">
        <div className="fb-min-search">
          <Search size={12} />
          <input
            type="text"
            placeholder="자연어로 검색 (파리 야간, 사진, 영상...)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")}>
              <X size={11} />
            </button>
          )}
        </div>

        {!sourcePath && inboxFilter.sourcePath && (
          <div className="arena-source-filter-bar">
            <span className="arena-source-filter-label" title={inboxFilter.sourcePath}>
              출처: <b>{inboxFilter.sourceTitle || inboxFilter.sourcePath.split("/").pop()}</b>
            </span>
            <button
              type="button"
              className="arena-source-filter-clear"
              title="전체 수집함 보기"
              onClick={clearInboxSourceFilter}
            >
              <X size={11} />
            </button>
          </div>
        )}

        {!sourcePath && (
          <div className="arena-filter-strip">
            <div className="arena-filter-controls">
              <button
                type="button"
                className={cx("arena-fav-filter-btn", favOnly && "is-on")}
                title="즐겨찾기만 보기"
                onClick={() => setFavOnly((v) => !v)}
              >
                <Star size={11} fill={favOnly ? "currentColor" : "none"} />
                <span>{favCount > 0 ? favCount : ""}</span>
              </button>
              <div className="arena-color-filter-dots" aria-label="색상 필터">
                {(["yellow", "green", "blue", "pink"] as const).map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    className={cx("arena-filter-dot", `mod-${cid}`, colorFilter === cid && "is-on")}
                    title={`${cid} 색상 필터`}
                    onClick={() => setColorFilter((cur) => (cur === cid ? null : cid))}
                  />
                ))}
              </div>
            </div>
            {aiSuggestedKeywords.length > 0 && (
              <div className="arena-ai-suggest-row" aria-label="AI 추천 검색어">
                <Sparkles size={10} className="arena-suggest-ico" />
                {aiSuggestedKeywords.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    className={cx("arena-suggest-chip", query.trim().toLowerCase() === kw.toLowerCase() && "is-on")}
                    onClick={() => setQuery((cur) => (cur.trim().toLowerCase() === kw.toLowerCase() ? "" : kw))}
                  >
                    {kw}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cards Feed — Are.na Grid View + Fabric List View */}
      <div className={cx("rw-nb-list", viewMode === "grid" ? "is-grid is-arena-grid" : "is-fabric-list")}>
        {viewMode === "list" && filtered.length > 0 && (
          <div className="fab-list-toolbar">
            <button
              type="button"
              className="fab-select-all-btn"
              onClick={() => {
                const allSelected = filtered.every((m) => selectedIds.includes(m.id));
                setSelectedIds(allSelected ? [] : filtered.map((m) => m.id));
              }}
            >
              <span
                className={cx(
                  "arena-table-cb",
                  filtered.length > 0 &&
                    filtered.every((m) => selectedIds.includes(m.id)) &&
                    "is-checked",
                )}
              >
                {filtered.length > 0 && filtered.every((m) => selectedIds.includes(m.id)) && (
                  <Check size={9} strokeWidth={2.6} />
                )}
              </span>
              <span>전체 선택 ({filtered.length})</span>
            </button>
          </div>
        )}
        <div className={cx(viewMode === "grid" ? "arena-grid-inner" : "fab-list-body")}>
        {filtered.length === 0 && (
          <div className="rw-nb-empty">
            {classifiedMarks.length === 0 ? (
              <>
                아직 수집된 항목이 없습니다.
                <div className="rw-nb-empty-sub">
                  위 입력창에 메모·음성·링크를 던지거나, 문서·PDF·이미지·영상에서 하이라이트하면 AI가 자동으로 분류·연결합니다.
                </div>
              </>
            ) : (
              "자연어 검색 조건에 맞는 항목이 없습니다."
            )}
          </div>
        )}

        {filtered.map((m) => {
          const isSelected = selectedIds.includes(m.id);
          const isRelOpen = expandedRelatedId === m.id;
          const related = isRelOpen ? findRelatedItems(m, hlState.marks) : [];
          const sourceFileName = m.pdfPath.split("/").pop() ?? m.pdfPath;
          const locLabel = m.timestampLabel
            ? m.timestampLabel
            : m.mediaKind === "image"
              ? "이미지"
              : m.mediaKind === "voice"
                ? "음성 메모"
                : m.mediaKind === "note"
                  ? "빠른 메모"
                  : m.mediaKind === "web"
                    ? "웹"
                    : `p.${m.page}`;

          const imgSrc = resolveCardImageSrc(m);
          const isImageCard = Boolean(imgSrc) && (m.mediaKind === "image" || viewMode === "grid");
          const isVideoCard = m.mediaKind === "video";
          const isVoiceCard = m.mediaKind === "voice";
          const isWebCard = m.mediaKind === "web" || Boolean(m.url);
          const isQuoteCard = !isImageCard && !isVideoCard && !isVoiceCard && !isWebCard;
          const cleanText = cleanPreviewText(m.excerpt);
          const typeTag = isImageCard
            ? "IMG"
            : isVideoCard
              ? "VID"
              : isVoiceCard
                ? "AUD"
                : isWebCard
                  ? "LINK"
                  : m.pdfPath.toLowerCase().endsWith(".pdf")
                    ? "PDF"
                    : m.pdfPath.toLowerCase().endsWith(".outline")
                      ? "OUT"
                      : "TXT";
          const blockCaption =
            m.title?.trim() ||
            (isWebCard ? formatLinkHost(m.url || m.pdfPath) : sourceFileName) ||
            cleanText.slice(0, 32);

          const createdStr = m.createdAt
            ? new Date(m.createdAt).toLocaleDateString("ko-KR", { month: "2-digit", day: "2-digit" })
            : "";

          if (viewMode === "list") {
            return (
              <div
                key={m.id}
                className={cx(
                  "fab-list-item",
                  `mod-${m.color ?? "yellow"}`,
                  isSelected && "is-selected",
                )}
                draggable
                onDragStart={(e) => {
                  const payload = buildPayload(m);
                  setActiveHarvestDrag(payload);
                  e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
                  e.dataTransfer.setData("text/plain", payload.insertText);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onDragEnd={() => clearActiveHarvestDrag()}
                onClick={() => toggleSelect(m.id)}
              >
                <div className="fab-list-item-head">
                  <button
                    type="button"
                    className={cx("arena-table-cb", isSelected && "is-checked")}
                    title="선택"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelect(m.id);
                    }}
                  >
                    {isSelected && <Check size={9} strokeWidth={2.6} />}
                  </button>
                  {m.favorited && <Star size={11} className="arena-inline-fav" fill="currentColor" />}
                  <span className="fab-list-title">{blockCaption}</span>
                </div>

                <div className="fab-list-body-row">
                  <div className="fab-list-excerpt">{cleanText}</div>
                  {imgSrc && <img src={imgSrc} alt="" className="fab-list-thumb" />}
                </div>

                {m.note && <div className="fab-list-memo">{m.note}</div>}

                <div className="fab-list-meta">
                  <span className="fab-meta-pill">
                    <span className={cx("fab-meta-dot", `mod-${m.color ?? "yellow"}`)} />
                    <span>{typeTag}</span>
                  </span>
                  {m.aiSpace && <span className="fab-meta-pill is-muted">{m.aiSpace}</span>}
                  {createdStr && <span className="fab-meta-date">{createdStr}</span>}
                </div>

                <div className="fab-list-hover-actions">
                  <button
                    type="button"
                    className="arena-hover-btn is-compact"
                    title="상세 보기"
                    onClick={(e) => {
                      e.stopPropagation();
                      openDetail(m.id);
                    }}
                  >
                    <span>Detail</span>
                  </button>
                  <button
                    type="button"
                    className="arena-hover-btn is-compact"
                    title="AI 채팅에 인용 추가"
                    onClick={(e) => {
                      e.stopPropagation();
                      addChatContextChip({
                        kind: "quote",
                        label: sourceFileName,
                        path: m.pdfPath.startsWith("http") ? undefined : m.pdfPath,
                        detail: m.note ? `${m.excerpt}\n메모: ${m.note}` : m.excerpt,
                      });
                      if (imgSrc) {
                        addChatImageAttachment({
                          dataUrl: imgSrc,
                          label: sourceFileName,
                          path: m.pdfPath,
                        });
                      }
                      notice("AI 채팅에 추가했습니다.");
                    }}
                  >
                    <span>AI Chat</span>
                    <span className="arena-hover-arrow" aria-hidden="true">→</span>
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div
              key={m.id}
              className={cx(
                "arena-block",
                isSelected && "is-selected",
              )}
              draggable
              onDragStart={(e) => {
                const payload = buildPayload(m);
                setActiveHarvestDrag(payload);
                e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
                e.dataTransfer.setData("text/plain", payload.insertText);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onDragEnd={() => clearActiveHarvestDrag()}
              onClick={() => toggleSelect(m.id)}
            >
              <div className={cx("arena-block-square", `mod-${m.color ?? "yellow"}`, isImageCard && "is-media", isVideoCard && "is-video")}>
                <button
                  type="button"
                  className={cx("arena-block-select", isSelected && "is-checked")}
                  title="다중 선택"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleSelect(m.id);
                  }}
                >
                  {isSelected && <Check size={10} strokeWidth={2.6} />}
                </button>
                {m.favorited && (
                  <span className="arena-block-fav" title="즐겨찾기">
                    <Star size={11} fill="currentColor" />
                  </span>
                )}

                {imgSrc ? (
                  <img src={imgSrc} alt={blockCaption} className="arena-block-img" />
                ) : isVideoCard ? (
                  <div className="arena-block-video">
                    <span className="arena-block-play">
                      <Play size={14} fill="currentColor" />
                    </span>
                    <span className="arena-block-video-time">{m.timestampLabel || "00:00"}</span>
                  </div>
                ) : isVoiceCard ? (
                  <div className="arena-block-text-wrap">
                    <div className="fb-voice-wave" aria-hidden="true">
                      {[38, 68, 45, 92, 60, 82, 40, 74, 52, 86, 44, 62].map((h, idx) => (
                        <span key={idx} style={{ height: `${h}%` }} />
                      ))}
                    </div>
                    <div className="arena-block-text">{cleanText}</div>
                  </div>
                ) : (
                  <div className="arena-block-text-wrap">
                    <div className="arena-block-text">{cleanText}</div>
                    {m.note && <div className="arena-block-memo-line">{m.note}</div>}
                  </div>
                )}

                <span className="arena-block-badge">{typeTag}</span>

                <div className="arena-block-hover-bar">
                  <button
                    type="button"
                    className="arena-hover-btn"
                    title="상세 보기"
                    onClick={(e) => {
                      e.stopPropagation();
                      openDetail(m.id);
                    }}
                  >
                    <span>Detail</span>
                  </button>
                  <button
                    type="button"
                    className="arena-hover-btn"
                    title="AI 채팅에 인용 추가"
                    onClick={(e) => {
                      e.stopPropagation();
                      addChatContextChip({
                        kind: "quote",
                        label: sourceFileName,
                        path: m.pdfPath.startsWith("http") ? undefined : m.pdfPath,
                        detail: m.note ? `${m.excerpt}\n메모: ${m.note}` : m.excerpt,
                      });
                      if (imgSrc) {
                        addChatImageAttachment({
                          dataUrl: imgSrc,
                          label: sourceFileName,
                          path: m.pdfPath,
                        });
                      }
                      notice("AI 채팅에 추가했습니다.");
                    }}
                  >
                    <span>AI Chat</span>
                    <span className="arena-hover-arrow" aria-hidden="true">→</span>
                  </button>
                </div>
              </div>

              <div className="arena-block-caption" title={blockCaption}>
                {blockCaption}
              </div>
            </div>
          );
        })}
        </div>
      </div>


      {/* Kortex × Jenni Multi-Select Synthesis Bar */}
      {selectedMarks.length > 0 && (
        <div className="fb-synth-bar">
          <div className="fb-synth-top">
            <span>
              <b>{selectedMarks.length}개</b> 선택됨
            </span>
            <button type="button" className="fb-synth-clear" onClick={() => setSelectedIds([])}>
              선택 해제
            </button>
          </div>
          <div className="fb-synth-actions">
            <button type="button" className="fb-synth-btn is-primary" onClick={handleSynthesizeToCurrentDoc}>
              <FilePlus2 size={12} />
              <span>초안 삽입</span>
            </button>
            <button type="button" className="fb-synth-btn" onClick={handleSynthesizeToNewOutline}>
              <ListTree size={12} />
              <span>아웃라인</span>
            </button>
            <button type="button" className="fb-synth-btn" onClick={handleSendSelectedToChat}>
              <MessageCircle size={12} />
              <span>AI 채팅</span>
            </button>
          </div>
        </div>
      )}

      {/* Cosmos.so × Mobbin × Fabric Full-Screen Element Detail Lightbox */}
      {activeDetailId &&
        (() => {
          const rawMark = hlState.marks.find((x) => x.id === activeDetailId);
          if (!rawMark) return null;
          const item = ensureHighlightClassified(rawMark);
          const itemImg = resolveCardImageSrc(item);
          const sourceFileName = item.pdfPath.split("/").pop() ?? item.pdfPath;
          const isWeb = item.mediaKind === "web" || Boolean(item.url);
          const isVideo = item.mediaKind === "video";
          const isVoice = item.mediaKind === "voice";
          const kindBadge = isVideo
            ? "VIDEO CLIP"
            : itemImg
              ? "VISUAL CAPTURE"
              : isVoice
                ? "VOICE NOTE"
                : isWeb
                  ? "WEB CLIP"
                  : item.pdfPath.endsWith(".pdf")
                    ? `PDF · p.${item.page}`
                    : item.pdfPath.endsWith(".outline")
                      ? "OUTLINE EXCERPT"
                      : "DOCUMENT EXCERPT";

          const allTags = Array.from(
            new Set([...(item.aiKeywords ?? []), ...(item.tags ?? [])].filter(Boolean)),
          ).slice(0, 4);

          const addedDate = item.createdAt
            ? new Date(item.createdAt).toISOString().slice(0, 10)
            : new Date().toISOString().slice(0, 10);

          const relatedMatches = findRelatedItems(item, hlState.marks);
          const relatedMarkIds = new Set(relatedMatches.filter((r) => r.kind === "highlight").map((r) => r.id));
          const similarMarks: Array<{ mark: PdfHighlightMark; reason: string }> = [];
          for (const rel of relatedMatches) {
            if (rel.kind === "highlight") {
              const found = hlState.marks.find((x) => x.id === rel.id);
              if (found && found.id !== item.id) {
                similarMarks.push({ mark: ensureHighlightClassified(found), reason: rel.reason });
              }
            }
          }
          for (const other of classifiedMarks) {
            if (similarMarks.length >= 10) break;
            if (other.id === item.id || relatedMarkIds.has(other.id)) continue;
            if (other.aiSpace === item.aiSpace || other.mediaKind === item.mediaKind) {
              similarMarks.push({
                mark: other,
                reason: other.aiSpace === item.aiSpace ? `같은 ${other.aiSpace} 스페이스` : "유사한 미디어 형식",
              });
            }
          }

          return (
            <div className="cosmos-modal-backdrop is-in-sidebar">
              <div className="cosmos-modal-shell">
                <div className="cosmos-modal-topbar">
                  <div className="cosmos-topbar-left">
                    <button
                      type="button"
                      className={cx("arena-table-cb", selectedIds.includes(item.id) && "is-checked")}
                      title={selectedIds.includes(item.id) ? "선택 해제" : "다중 선택"}
                      onClick={() => toggleSelect(item.id)}
                    >
                      {selectedIds.includes(item.id) && <Check size={9} strokeWidth={2.6} />}
                    </button>
                    {detailStack.length > 1 && (
                      <button
                        type="button"
                        className="cosmos-circle-btn"
                        title="이전 항목으로"
                        onClick={backDetail}
                      >
                        <ChevronLeft size={15} />
                      </button>
                    )}
                  </div>
                  <div className="cosmos-topbar-right">
                    <button
                      type="button"
                      className={cx("cosmos-circle-btn", item.favorited && "is-fav")}
                      title="즐겨찾기"
                      onClick={() => toggleHighlightFavorite(item.id)}
                    >
                      <Star size={13} fill={item.favorited ? "currentColor" : "none"} />
                    </button>
                    <button
                      type="button"
                      className="cosmos-circle-btn"
                      title="복사"
                      onClick={() => {
                        navigator.clipboard?.writeText(item.excerpt).catch(() => {});
                        notice("발췌 내용을 복사했습니다.");
                      }}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="cosmos-circle-btn"
                      title="삭제"
                      onClick={() => {
                        removePdfHighlightMark(item.id);
                        closeDetail();
                        notice("수집함에서 삭제했습니다.");
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                    <button
                      type="button"
                      className="cosmos-circle-btn"
                      title="닫기 (Esc)"
                      onClick={closeDetail}
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                <div className="cosmos-modal-scroll">
                  <div className="cosmos-modal-main">
                    <div className="cosmos-stage">
                      {itemImg ? (
                        <div className="cosmos-stage-image-wrap">
                          <img src={itemImg} alt={item.title || "캡처 이미지"} className="cosmos-stage-img" />
                        </div>
                      ) : isVideo ? (
                        <div className="cosmos-stage-video-card">
                          <button
                            type="button"
                            className="cosmos-video-play-btn"
                            onClick={() => openMarkOriginalSource(item)}
                          >
                            <Play size={18} fill="currentColor" />
                          </button>
                          <div className="cosmos-video-caption">{cleanPreviewText(item.excerpt)}</div>
                          <span className="cosmos-video-time">{item.timestampLabel || "00:00"}</span>
                        </div>
                      ) : (
                        <div className="cosmos-stage-quote-card">
                          {isVoice && (
                            <div className="fb-voice-wave is-large" aria-hidden="true">
                              {[34, 66, 48, 90, 56, 84, 38, 72, 50, 88, 42, 68, 36, 76, 54, 80, 44, 62].map((h, i) => (
                                <span key={i} style={{ height: `${h}%` }} />
                              ))}
                            </div>
                          )}
                          <blockquote className="cosmos-stage-blockquote">
                            {cleanPreviewText(item.excerpt)}
                          </blockquote>
                          <div className="cosmos-stage-source-foot">
                            <span className={cx("fb-color-micro-dot", `mod-${item.color ?? "yellow"}`)} />
                            <span>{isWeb ? formatLinkHost(item.url || item.pdfPath) : sourceFileName}</span>
                            {item.page > 0 && !isWeb && <span>· p.{item.page}</span>}
                          </div>
                        </div>
                      )}
                    </div>

                    <aside className="cosmos-inspector">
                      <div className="cosmos-inspector-scroll">
                        <div className="cosmos-overline">
                          {item.aiSpace} · {kindBadge}
                        </div>
                        <h2 className="cosmos-title">
                          {item.title || cleanPreviewText(item.excerpt).slice(0, 46)}
                        </h2>

                        <div className="cosmos-ai-narrative">
                          <p>
                            이 항목은{" "}
                            <button
                              type="button"
                              className="cosmos-inline-tag is-space"
                              onClick={() => {
                                setQuery(item.aiSpace || "");
                                closeDetail();
                              }}
                            >
                              {item.aiSpace}
                            </button>{" "}
                            맥락에서 핵심 참고 자료로 연결할 수 있어 AI가 자동 정리했습니다.
                            {allTags.length > 0 ? (
                              <>
                                {" "}
                                본문과 시각 맥락에서{" "}
                                {allTags.map((tag, idx) => (
                                  <span key={tag}>
                                    {idx > 0 && ", "}
                                    <button
                                      type="button"
                                      className="cosmos-inline-tag"
                                      onClick={() => {
                                        setQuery(tag);
                                        closeDetail();
                                      }}
                                    >
                                      #{tag}
                                    </button>
                                  </span>
                                ))}{" "}
                                요소가 뚜렷하게 드러나 유사한 자료와 바로 묶어볼 수 있도록 태그를 남겨 두었어요.
                              </>
                            ) : (
                              <> 관련 메모 및 문서와 자연스럽게 연결되도록 분류해 두었어요.</>
                            )}
                          </p>
                        </div>

                        <div className="arena-detail-kv">
                          <div className="arena-kv-row">
                            <span className="arena-kv-label">Added</span>
                            <span className="arena-kv-val">{addedDate}</span>
                          </div>
                          <div className="arena-kv-row">
                            <span className="arena-kv-label">Channel</span>
                            <button
                              type="button"
                              className="arena-kv-link"
                              onClick={() => {
                                setQuery(item.aiSpace || "");
                                closeDetail();
                              }}
                            >
                              {item.aiSpace}
                            </button>
                          </div>
                          <div className="arena-kv-row">
                            <span className="arena-kv-label">Source</span>
                            <button
                              type="button"
                              className="arena-kv-link"
                              onClick={() => openMarkOriginalSource(item)}
                            >
                              {isWeb ? formatLinkHost(item.url || item.pdfPath) : sourceFileName}
                            </button>
                          </div>
                        </div>

                        <div className="cosmos-memo-box">
                          <label className="cosmos-memo-label">내 메모</label>
                          <textarea
                            className="cosmos-memo-input"
                            rows={2}
                            placeholder="이 자료를 어떻게 활용할지 가볍게 남겨두세요..."
                            defaultValue={item.note ?? ""}
                            key={item.id}
                            onBlur={(e) => updateHighlightNote(item.id, e.target.value)}
                          />
                        </div>
                      </div>
                    </aside>
                  </div>

                  {similarMarks.length > 0 && (
                    <div className="arena-conn-section">
                      <div className="arena-conn-head">
                        <span>Connections</span>
                        <span className="arena-conn-count">{similarMarks.length}</span>
                      </div>
                      <div className="arena-conn-list">
                        {similarMarks.map(({ mark: sim }) => (
                          <button
                            key={sim.id}
                            type="button"
                            className="arena-conn-row"
                            onClick={() => openDetail(sim.id)}
                          >
                            <span className="arena-conn-title">
                              {sim.title || cleanPreviewText(sim.excerpt).slice(0, 42)}
                            </span>
                            <span className="arena-conn-space">{sim.aiSpace}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="cosmos-inspector-foot is-arena-foot">
                  <button
                    type="button"
                    className="arena-hover-btn is-foot"
                    onClick={() => openMarkOriginalSource(item)}
                  >
                    <span>원본</span>
                  </button>
                  <button
                    type="button"
                    className="arena-hover-btn is-foot"
                    onClick={() => {
                      addChatContextChip({
                        kind: "quote",
                        label: `${sourceFileName}`,
                        path: item.pdfPath.startsWith("http") ? undefined : item.pdfPath,
                        detail: item.excerpt,
                      });
                      if (itemImg) {
                        addChatImageAttachment({
                          dataUrl: itemImg,
                          label: sourceFileName,
                          path: item.pdfPath,
                        });
                      }
                      notice("AI 채팅에 추가했습니다.");
                    }}
                  >
                    <span>AI Chat</span>
                    <span className="arena-hover-arrow" aria-hidden="true">→</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </aside>
  );
}
