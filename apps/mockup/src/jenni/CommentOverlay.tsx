import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  AtSign,
  Check,
  CheckCircle2,
  ChevronLeft,
  CornerDownLeft,
  FileText,
  Film,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  List,
  ListFilter,
  Loader2,
  Maximize2,
  MessageSquare,
  PanelRight,
  Paperclip,
  Play,
  Quote,
  Search,
  Smile,
  Sparkles,
  Square,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { setCommentHighlights, setGhostSuggestion, setInlineDiff, type CommentHighlightRange } from "@just-demo/editor";
import { DRAG_MIME, cx, dragManager, notice } from "@just-demo/ui";
import { OUTLINE_DRAG_MIME, outlineNodesToMarkdown, type ExternalOutlineDragPayload } from "@vibe/outliner/editor";
import { activeEditor, getWritingTab, layout, openFile, settings, useStore, vault, useLayoutState } from "../app/store";
import { avatarStore, pickRoleAvatar } from "./avatar-store";
import { DUMMY_CITATIONS } from "./dummy-data";
import { jenniUi, openSourceReader } from "./store";
import { sectionZoomStore } from "./ScaffoldSidebar";
import type { CitationItem } from "./types";
import { useTabVisible } from "./useTracking";
import {
  addDocLibraryItem,
  clearActiveHarvestDrag,
  docLibraryStore,
  getDocLibraryItems,
  hasHarvestDrag,
  readHarvestDragPayload,
  harvestToLibrary,
  resolveHarvestTargetDocPath,
  setHarvestTarget,
  removeDocLibraryItem,
  type DocLibraryKind,
} from "./doc-library-store";
import {
  addCommentReply,
  cancelManagerWork,
  closeCommentPopover,
  closeFocusedThread,
  commentsStore,
  createCommentThread,
  createSlotMemoThread,
  deleteCommentThread,
  formatRelativeTime,
  markReplyAdopted,
  openFocusedThread,
  openNewCommentPopover,
  openThreadPopover,
  selectCommentThread,
  toggleResolveThread,
  toggleThreadContextSource,
  updateThreadMemo,
  type AnchorRect,
  type CommentAuthorRole,
  type CommentEvidenceItem,
  type CommentThread,
  type ManagerWorkState,
} from "./comments-store";

type ContextMediaKind = "pdf" | "image" | "video" | "web";

interface MemoContextOption {
  id: string;
  label: string;
  kind: ContextMediaKind;
  meta: string;
  subLabel: string;
  thumbTheme: string;
}

const MEMO_CONTEXT_OPTIONS: MemoContextOption[] = [
  {
    id: "ctx-pdf-1",
    label: "배재한 (2015) · 서양 미술 양식의 변천",
    kind: "pdf",
    meta: "PDF · 14쪽",
    subLabel: "한국미술사학보",
    thumbTheme: "is-pdf-warm",
  },
  {
    id: "ctx-pdf-2",
    label: "Gorin 외 (2025) · 시각적 기록과 해석",
    kind: "pdf",
    meta: "PDF · 22쪽",
    subLabel: "Journal of Art History",
    thumbTheme: "is-pdf-cool",
  },
  {
    id: "ctx-img-1",
    label: "르네상스~인상주의 도판 비교.png",
    kind: "image",
    meta: "이미지 · PNG",
    subLabel: "1920×1080 도판",
    thumbTheme: "is-img-gallery",
  },
  {
    id: "ctx-vid-1",
    label: "EBS 서양미술사 다큐 — 시대의 눈",
    kind: "video",
    meta: "동영상 · 12:40",
    subLabel: "04:15~06:30 핵심",
    thumbTheme: "is-video-dark",
  },
  {
    id: "ctx-web-1",
    label: "Met Museum — Heilbrunn Timeline",
    kind: "web",
    meta: "웹 · metmuseum.org",
    subLabel: "서양 미술 연표 아카이브",
    thumbTheme: "is-web-blue",
  },
  {
    id: "ctx-img-2",
    label: "들라크루아·밀레 구도 스케치.jpg",
    kind: "image",
    meta: "이미지 · JPG",
    subLabel: "작품 비교 캡처",
    thumbTheme: "is-img-warm",
  },
  {
    id: "ctx-vid-2",
    label: "박물관 큐레이터 현장 인터뷰.mp4",
    kind: "video",
    meta: "동영상 · 04:18",
    subLabel: "시각 사료 교육 사례",
    thumbTheme: "is-video-slate",
  },
  {
    id: "ctx-web-2",
    label: "Haward (2018) · Visual Sources 원문",
    kind: "web",
    meta: "웹 · doi.org",
    subLabel: "학술 아카이브 링크",
    thumbTheme: "is-web-emerald",
  },
];

const CONTEXT_FILTER_TABS: Array<{ id: "all" | ContextMediaKind; label: string }> = [
  { id: "all", label: "전체" },
  { id: "pdf", label: "PDF" },
  { id: "image", label: "이미지" },
  { id: "video", label: "동영상" },
  { id: "web", label: "웹" },
];

const MANAGER_MENTIONS: Array<{ role: CommentAuthorRole; name: string; desc: string }> = [
  { role: "research", name: "리서치 매니저", desc: "학술 · 웹 최신 근거 탐색" },
  { role: "reference", name: "레퍼런스 매니저", desc: "참고문헌 검증 · 논리 조합" },
  { role: "resource", name: "리소스 매니저", desc: "볼트 노트 · 자료 연결" },
];

function clampPopoverPos(
  rect: AnchorRect,
  preferredWidth = 344,
  estimatedHeight = 320,
): { top: number; left: number; width: number } {
  const activeEditorEl =
    document.querySelector<HTMLElement>(".workspace-leaf.mod-active .jenni-md-main") ??
    document.querySelector<HTMLElement>(".workspace-leaf.mod-active .outline-view") ??
    document.querySelector<HTMLElement>(".workspace-leaf.mod-active .media-harvest-shell") ??
    document.querySelector<HTMLElement>(".workspace-leaf.mod-active .pdf-ai-root") ??
    document.querySelector<HTMLElement>(".workspace-leaf.mod-active .view-content") ??
    document.querySelector<HTMLElement>(".jenni-md-main") ??
    document.querySelector<HTMLElement>(".outline-view");
  const paneRect = activeEditorEl?.getBoundingClientRect();

  const leftLimit = paneRect ? paneRect.left + 12 : 16;
  const rightLimit = paneRect ? paneRect.right - 12 : window.innerWidth - 16;
  const topLimit = paneRect ? Math.max(52, paneRect.top + 8) : 52;
  const bottomLimit = paneRect ? paneRect.bottom - 12 : window.innerHeight - 16;

  const availPaneWidth = Math.max(240, rightLimit - leftLimit);
  const width = Math.min(preferredWidth, availPaneWidth);

  // GitBook-style anchor directly under the visible teardrop pin:
  // - Wide pane: starts aligned with the pin's left edge (`rect.left`) and opens cleanly to the right!
  // - Narrow / split pane: shifts smoothly left (`rightLimit - width`) so it stays 100% inside the tab!
  const left = Math.max(leftLimit, Math.min(rightLimit - width, rect.left));

  // Always open directly BELOW the teardrop pin (`rect.bottom + 8`) so the pin stays visible as the anchor;
  // flip ABOVE (`rect.top - estimatedHeight - 8`) only if there's much more room above than below.
  const spaceBelow = bottomLimit - (rect.bottom + 8);
  const spaceAbove = rect.top - 8 - topLimit;
  const clampedH = Math.min(estimatedHeight, Math.max(200, bottomLimit - topLimit));
  let top: number;
  if (spaceBelow >= Math.min(clampedH, 240) || spaceBelow >= spaceAbove) {
    top = Math.max(topLimit, Math.min(bottomLimit - clampedH, rect.bottom + 8));
  } else {
    top = Math.max(topLimit, rect.top - clampedH - 8);
  }
  return { top, left, width };
}

/** Figma-style solid circular initial avatar — role is distinguished purely by color & initial */
function FigmaAvatar({
  role = "user",
  size = "md",
  title,
  editable,
}: {
  role?: CommentAuthorRole;
  size?: "sm" | "md";
  title?: string;
  editable?: boolean;
}) {
  const avatars = useStore(avatarStore);
  const label =
    title ??
    (role === "research"
      ? "리서치 매니저"
      : role === "reference"
        ? "레퍼런스 매니저"
        : role === "resource"
          ? "리소스 매니저"
          : "You");
  const canEdit = editable ?? size === "md";
  const src = avatars[role];
  if (canEdit) {
    return (
      <button
        type="button"
        className={cx("fg-avatar", `mod-${role}`, `is-${size}`, "is-editable")}
        title={`${label} (클릭해 아이콘 이미지 변경)`}
        aria-label={`${label} 아이콘 이미지 변경`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          pickRoleAvatar(role);
        }}
      >
        <img src={src} alt={label} className="fg-avatar-img" />
      </button>
    );
  }
  return (
    <span className={cx("fg-avatar", `mod-${role}`, `is-${size}`)} title={label} aria-hidden="true">
      <img src={src} alt={label} className="fg-avatar-img" />
    </span>
  );
}

/** Highlight `@리서치 매니저` mentions and `@[파일명]` inline source chips inside rendered comment messages */
function renderMentionText(text: string) {
  const parts = text.split(/(@\[[^\]]+\]|@(?:리서치|레퍼런스|리소스)\s*매니저|@\S+)/g);
  return parts.map((part, i) =>
    part.startsWith("@[") && part.endsWith("]") ? (
      <span key={i} className="fg-inline-ref-chip">
        <FileText size={11} />
        <span>{part.slice(2, -1)}</span>
      </span>
    ) : part.startsWith("@") ? (
      <span key={i} className="fg-mention-token">
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

/** Unique participant roles in a thread (for Figma avatar row & multi-avatar pin) */
function uniqueRolesOf(t: CommentThread): CommentAuthorRole[] {
  const seen: CommentAuthorRole[] = [];
  for (const r of t.replies) {
    const role = r.authorRole ?? "user";
    if (!seen.includes(role)) seen.push(role);
  }
  return seen.length > 0 ? seen : ["user"];
}

/** Open an evidence source beside the document; from the Comments panel, that panel stays as the third column. */
function openEvidencePdfInWorkspace(
  ev: CommentEvidenceItem,
  keepRightPanel: boolean,
  thread?: CommentThread,
) {
  const normCit = ev.citationText?.trim().toLowerCase();
  const matched = normCit
    ? Object.values(DUMMY_CITATIONS).find(
        (c) =>
          c.inlineLabel.toLowerCase() === normCit ||
          c.title.toLowerCase() === ev.label.toLowerCase(),
      )
    : undefined;

  const year = Number(ev.year) || matched?.year || 2026;
  const item: CitationItem = matched
    ? {
        ...matched,
        citedQuote: ev.excerpt || matched.citedQuote || matched.abstract,
      }
    : {
        id: `ev-${ev.label.slice(0, 24)}-${year}`,
        inlineLabel: ev.citationText ?? `(${ev.label.slice(0, 14)}, ${year})`,
        narrativeLabel: `${ev.author ?? ev.label} (${year})`,
        title: ev.label,
        authors: ev.author ?? "작성자 정보 없음",
        venue: ev.kindLabel ?? (ev.sourceType === "resource" ? "볼트 자료" : "근거 문서"),
        year,
        type: ev.sourceType === "resource" ? "볼트 자료" : "논문",
        openAccess: true,
        abstract: ev.excerpt || `${ev.label} 원문 근거 자료입니다.`,
        citedQuote: ev.excerpt || `${ev.label} 원문 근거 자료입니다.`,
        citedPage: 2,
      };

  if (thread) {
    // Keep the originating comment paragraph visibly highlighted in the left document
    selectCommentThread(thread.id);
  }
  closeCommentPopover();
  openSourceReader(item, item.citedPage ?? 2, {
    keepRightPanel,
    origin: thread
      ? {
          kind: "comment",
          label: "댓글 근거",
          quote: thread.quote,
          threadId: thread.id,
          pagePath: thread.pagePath,
        }
      : {
          kind: "citation",
          label: "인용 근거",
          quote: ev.excerpt,
        },
  });

  // Preserve the user's reading position in the left document after split layout settles
  if (thread) {
    const restoreScroll = () => {
      const view = activeEditor.api?.getEditorView();
      if (!view) return;
      const resolved = resolveThreadDocRange(view.state.doc, thread);
      if (!resolved) return;
      view.dispatch({
        effects: EditorView.scrollIntoView(resolved.from, { y: "center" }),
      });
    };
    window.setTimeout(restoreScroll, 90);
    window.setTimeout(restoreScroll, 220);
  }
}

function insertCitationIntoActiveEditor(citationText: string) {
  const view = activeEditor.api?.getEditorView();
  if (!view) {
    notice("열려 있는 문서가 없어 인용을 삽입할 수 없습니다");
    return;
  }
  const pos = view.state.selection.main.to;
  const insert = ` ${citationText}`;
  view.dispatch({
    changes: { from: pos, to: pos, insert },
    selection: { anchor: pos + insert.length },
    scrollIntoView: true,
  });
  notice(`본문에 ${citationText} 인용을 삽입했습니다`);
}

/** Jenni AI Library-style Source/Evidence Card inside a manager reply */
function FigmaActionCards({
  items,
  pagePath,
  adopted = false,
  keepRightPanel = false,
  thread,
}: {
  items?: CommentEvidenceItem[];
  pagePath?: string;
  adopted?: boolean;
  keepRightPanel?: boolean;
  thread?: CommentThread;
}) {
  const [expandedIdx, setExpandedIdx] = useState<Record<number, boolean>>({});
  const libState = useStore(docLibraryStore);
  if (!items || items.length === 0) return null;

  const docPath = pagePath || resolveHarvestTargetDocPath() || getWritingTab()?.view.path || "";
  const storedItems = docPath ? (libState.byDoc[docPath] ?? []) : [];

  return (
    <div className="fg-action-cards">
      {items.map((ev, i) => {
        const isExpanded = Boolean(expandedIdx[i]);
        const kindLabel = ev.kindLabel ?? (ev.sourceType === "resource" ? "볼트 자료" : "문서 · PDF");
        const author = ev.author ?? "작성자 정보 없음";
        const year = ev.year ?? "2025";
        const citation = ev.citationText ?? `(${ev.label.slice(0, 12)}, ${year})`;
        const matchedStored = storedItems.find(
          (x) => x.kind === "highlight" && x.title === ev.label,
        );
        const isSaved = Boolean(matchedStored);
        const targetLabel = adopted ? "라이브러리" : "라이브러리";

        return (
          <div key={i} className="fg-jenni-lib-card">
            <div className="fg-jenni-lib-kind">{kindLabel}</div>
            <button
              type="button"
              className="fg-jenni-lib-title"
              title="클릭해 글 옆에서 원문 열기 (수집 대상 자동 고정)"
              onClick={() => {
                if (docPath) setHarvestTarget(docPath, true);
                openEvidencePdfInWorkspace(ev, keepRightPanel, thread);
              }}
            >
              {ev.label}
            </button>
            <div className="fg-jenni-lib-author">{author}</div>
            <div className="fg-jenni-lib-year">{year}</div>

            <div className="fg-jenni-lib-add-row">
              <button
                type="button"
                className={cx("fg-jenni-lib-col-btn", isSaved && "is-saved")}
                onClick={() => {
                  if (!docPath) return;
                  if (matchedStored) {
                    removeDocLibraryItem(docPath, matchedStored.id);
                    notice(`${targetLabel}에서 해제했습니다`);
                  } else {
                    harvestToLibrary(
                      {
                        kind: "highlight",
                        origin: "comment",
                        title: ev.label,
                        insertText: citation,
                        meta: `매니저 추천 · ${ev.label}`,
                        sourceRef: ev.label,
                        excerpt: ev.excerpt,
                        path: ev.vaultPath,
                      },
                      { targetDocPath: docPath },
                    );
                  }
                }}
              >
                {isSaved ? <Check size={12} strokeWidth={2.5} /> : <FolderPlus size={12} />}
                <span>{isSaved ? `${targetLabel}에 수집됨` : `${targetLabel}에 수집`}</span>
              </button>
            </div>

            {isExpanded && ev.excerpt && (
              <div className="fg-jenni-lib-excerpt">{ev.excerpt}</div>
            )}

            <div className="fg-jenni-lib-actions">
              <button
                type="button"
                className="fg-jenni-lib-act-btn"
                title={`본문 커서에 ${citation} 삽입`}
                onClick={() => insertCitationIntoActiveEditor(citation)}
              >
                <Quote size={12} />
                <span>인용</span>
              </button>
              <button
                type="button"
                className={cx("fg-jenni-lib-act-btn", isExpanded && "is-active")}
                onClick={() => setExpandedIdx((prev) => ({ ...prev, [i]: !isExpanded }))}
              >
                <List size={12} />
                <span>세부 정보</span>
              </button>
              <button
                type="button"
                className="fg-jenni-lib-act-btn is-pdf"
                title="글 옆에서 원문 열기"
                onClick={() => openEvidencePdfInWorkspace(ev, keepRightPanel, thread)}
              >
                <FileText size={12} />
                <span>원문 열기</span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Live AI Manager working indicator inside a thread */
function ManagerWorkingRow({
  work,
  threadId,
  variant = "popover",
}: {
  work: ManagerWorkState;
  threadId: string;
  variant?: "popover" | "gitbook";
}) {
  if (variant === "gitbook") {
    return (
      <div className="gb-msg-row is-last is-working">
        <div className="gb-msg-rail">
          <span className="fg-avatar-pulse-wrap">
            <FigmaAvatar role={work.role} />
          </span>
        </div>
        <div className="gb-msg-body-col">
          <div className="gb-msg-head">
            <span className="gb-msg-author">{work.author}</span>
            <span className="fg-working-badge">작업 중</span>
          </div>
          <div className="fg-working-card">
            <Loader2 size={13} className="fg-spin" />
            <span className="fg-working-step">{work.step}</span>
            <button
              type="button"
              className="fg-working-stop"
              title="작업 중지"
              onClick={() => cancelManagerWork(threadId)}
            >
              <Square size={10} />
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="fg-msg is-working">
      <span className="fg-avatar-pulse-wrap">
        <FigmaAvatar role={work.role} />
      </span>
      <div className="fg-msg-col">
        <div className="fg-msg-head">
          <span className="fg-msg-author">{work.author}</span>
          <span className="fg-working-badge">작업 중</span>
        </div>
        <div className="fg-working-card">
          <Loader2 size={13} className="fg-spin" />
          <span className="fg-working-step">{work.step}</span>
          <button
            type="button"
            className="fg-working-stop"
            title="작업 중지"
            onClick={() => cancelManagerWork(threadId)}
          >
            <Square size={10} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Unified Cursor-style Reply + Context Composer (Figma-minimal monochrome) */
function GitBookReplyComposer({
  value,
  onChange,
  onSubmit,
  thread,
  autoFocus = false,
  placeholder = "답글 또는 메모 입력... (자료·아웃라인 드래그 가능)",
}: {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  thread?: CommentThread;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const [mentionIdx, setMentionIdx] = useState(0);
  const [forceMention, setForceMention] = useState(false);
  const [ctxOpen, setCtxOpen] = useState(false);
  const [memoOpen, setMemoOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!ctxOpen && !forceMention) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setCtxOpen(false);
        setForceMention(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCtxOpen(false);
        setForceMention(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [ctxOpen, forceMention]);

  const selectedSources = thread?.contextSources ?? [];
  const savedMemo = thread?.memo ?? "";
  const memoLineCount = savedMemo
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean).length;
  const hasAnyMaterial = Boolean(savedMemo.trim() || selectedSources.length > 0 || value.trim());

  const mentionMatch = value.match(/(?:^|\s)@([^\s]*)$/);
  const mentionQuery = mentionMatch ? (mentionMatch[1] ?? "").toLowerCase() : "";
  const mentionOpen = Boolean(mentionMatch) || forceMention;

  const filteredManagers = useMemo(() => {
    if (!mentionQuery) return MANAGER_MENTIONS;
    return MANAGER_MENTIONS.filter(
      (m) => m.name.toLowerCase().includes(mentionQuery) || m.role.includes(mentionQuery),
    );
  }, [mentionQuery]);

  useEffect(() => {
    setMentionIdx(0);
  }, [mentionQuery, mentionOpen]);

  const applyMention = (name: string) => {
    const next = mentionMatch
      ? value.replace(/@[^\s]*$/, `@${name} `)
      : `${value}${value && !value.endsWith(" ") ? " " : ""}@${name} `;
    onChange(next);
    setForceMention(false);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleSubmit = () => {
    if (!value.trim()) return;
    setForceMention(false);
    setCtxOpen(false);
    onSubmit();
  };

  const handleGhostFill = () => {
    if (!thread || !hasAnyMaterial) return;
    const { cleanText, sources: mentionedSources } = extractMentionedSources(value);
    const mergedSources = [...new Set([...selectedSources, ...mentionedSources])];
    const combinedMemo = [savedMemo.trim(), cleanText.trim()].filter(Boolean).join("\n");
    triggerGhostFromSlotMemo(thread.lineFrom, combinedMemo, mergedSources);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!thread) return;
    const types = Array.from(e.dataTransfer.types);
    if (types.includes(DRAG_MIME) || types.includes(OUTLINE_DRAG_MIME) || types.includes("text/plain")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (!dragOver) setDragOver(true);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!thread) return;
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);

    const outlineRaw = e.dataTransfer.getData(OUTLINE_DRAG_MIME);
    if (outlineRaw) {
      try {
        const payload = JSON.parse(outlineRaw) as ExternalOutlineDragPayload;
        const md = outlineNodesToMarkdown(payload.nodes ?? []).trim();
        if (md) {
          const nextMemo = savedMemo.trim() ? `${savedMemo.trim()}\n${md}` : md;
          updateThreadMemo(thread.id, nextMemo);
          setMemoOpen(true);
          notice("아웃라인 불릿을 이 줄의 메모에 추가했습니다");
          return;
        }
      } catch {
        /* fall through */
      }
    }

    const vaultRaw = e.dataTransfer.getData(DRAG_MIME);
    if (vaultRaw) {
      try {
        const paths = JSON.parse(vaultRaw) as string[];
        let added = 0;
        for (const p of paths) {
          const name = p.split("/").pop() || p;
          if (!selectedSources.includes(name)) {
            toggleThreadContextSource(thread.id, name);
            added++;
          }
        }
        if (added > 0) {
          notice(`자료 ${added}건을 첨부했습니다`);
          return;
        }
      } catch {
        /* fall through */
      }
    }

    const plain = e.dataTransfer.getData("text/plain")?.trim();
    if (plain) {
      const nextMemo = savedMemo.trim() ? `${savedMemo.trim()}\n- ${plain}` : `- ${plain}`;
      updateThreadMemo(thread.id, nextMemo);
      setMemoOpen(true);
      notice("텍스트를 이 줄의 메모에 추가했습니다");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionOpen && filteredManagers.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionIdx((i) => (i + 1) % filteredManagers.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIdx((i) => (i - 1 + filteredManagers.length) % filteredManagers.length);
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
        e.preventDefault();
        applyMention(filteredManagers[mentionIdx]?.name ?? filteredManagers[0].name);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setForceMention(false);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const hasContextRow = Boolean(thread && (selectedSources.length > 0 || memoLineCount > 0));

  return (
    <div className="gb-composer-wrap" ref={wrapRef}>
      {ctxOpen && thread && (
        <ContextPickerPopover thread={thread} onClose={() => setCtxOpen(false)} />
      )}

      {mentionOpen && filteredManagers.length > 0 && (
        <div className="fg-mention-menu gb-mention-menu" role="listbox" aria-label="AI 매니저 멘션">
          {filteredManagers.map((m, idx) => (
            <button
              key={m.role}
              type="button"
              className={cx("fg-mention-item", idx === mentionIdx && "is-active")}
              onMouseDown={(e) => {
                e.preventDefault();
                applyMention(m.name);
              }}
            >
              <FigmaAvatar role={m.role} size="sm" />
              <div className="fg-mention-item-copy">
                <div className="fg-mention-item-name">{m.name}</div>
                <div className="fg-mention-item-desc">{m.desc}</div>
              </div>
            </button>
          ))}
        </div>
      )}

      <div className="gb-composer-row">
        <FigmaAvatar role="user" />
        <div
          className={cx("gb-composer-box", dragOver && "is-drag-over")}
          onDragOver={handleDragOver}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
          }}
          onDrop={handleDrop}
        >
          {hasContextRow && thread && (
            <div className="gb-attached-chips" aria-label="첨부된 재료 및 메모">
              {memoLineCount > 0 && (
                <button
                  type="button"
                  className={cx("gb-attached-chip mod-memo", memoOpen && "is-open")}
                  title="이 줄의 메모 펼치기/접기"
                  onClick={() => setMemoOpen((v) => !v)}
                >
                  <StickyNote size={11} />
                  <span className="gb-attached-chip-label">메모 {memoLineCount}줄</span>
                </button>
              )}
              {selectedSources.map((src) => {
                const opt = MEMO_CONTEXT_OPTIONS.find((o) => o.label === src);
                const kind = opt?.kind ?? "pdf";
                return (
                  <span key={src} className="gb-attached-chip" title={src}>
                    {kind === "pdf" ? (
                      <FileText size={11} />
                    ) : kind === "image" ? (
                      <ImageIcon size={11} />
                    ) : kind === "video" ? (
                      <Film size={11} />
                    ) : (
                      <Globe size={11} />
                    )}
                    <span className="gb-attached-chip-label">{src}</span>
                    <button
                      type="button"
                      className="gb-attached-chip-x"
                      aria-label={`${src} 첨부 해제`}
                      onClick={() => toggleThreadContextSource(thread.id, src)}
                    >
                      <X size={10} />
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          {memoOpen && thread && (
            <div className="fg-inline-memo-drawer">
              <div className="fg-inline-memo-drawer-head">
                <span>이 줄의 메모</span>
                <button
                  type="button"
                  className="fg-inline-memo-close"
                  aria-label="메모 접기"
                  onClick={() => setMemoOpen(false)}
                >
                  <X size={12} />
                </button>
              </div>
              <textarea
                rows={3}
                className="fg-inline-memo-textarea"
                value={savedMemo}
                placeholder="핵심 키워드나 .outline 불릿을 적어두세요..."
                onChange={(e) => updateThreadMemo(thread.id, e.target.value)}
              />
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={2}
            autoFocus={autoFocus}
            className="gb-composer-textarea"
            value={value}
            placeholder={dragOver ? "여기에 놓아 재료로 추가..." : placeholder}
            onChange={(e) => {
              setForceMention(false);
              onChange(e.target.value);
            }}
            onKeyDown={handleKeyDown}
          />
          <div className="gb-composer-toolbar">
            <div className="gb-composer-tools">
              <button
                type="button"
                className={cx("gb-tool-icon", mentionOpen && "is-active")}
                title="멘션 (@)"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setCtxOpen(false);
                  setForceMention((v) => !v);
                  textareaRef.current?.focus();
                }}
              >
                <AtSign size={15} strokeWidth={1.75} />
              </button>
              {thread && (
                <button
                  type="button"
                  className={cx("gb-tool-icon", (ctxOpen || selectedSources.length > 0) && "is-active")}
                  title="참고 자료 첨부"
                  onClick={() => {
                    setForceMention(false);
                    setCtxOpen((v) => !v);
                  }}
                >
                  <Paperclip size={15} strokeWidth={1.75} />
                </button>
              )}
              {thread && (
                <button
                  type="button"
                  className={cx("gb-tool-icon", (memoOpen || memoLineCount > 0) && "is-active")}
                  title="이 줄의 메모"
                  onClick={() => {
                    setForceMention(false);
                    setCtxOpen(false);
                    setMemoOpen((v) => !v);
                  }}
                >
                  <StickyNote size={15} strokeWidth={1.75} />
                </button>
              )}
            </div>

            <div className="gb-composer-actions">
              <button
                type="button"
                className={cx("gb-submit-btn", value.trim() && "is-ready")}
                disabled={!value.trim()}
                onClick={handleSubmit}
              >
                <span>Submit</span>
                <span className="gb-submit-keycap" aria-hidden="true">
                  <CornerDownLeft size={12} strokeWidth={2.2} />
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Reusable Figma-style Reply / Comment input with `@` Manager Mention autocomplete */
type MentionOption =
  | { kind: "ghost"; id: string; name: string; desc: string }
  | { kind: "manager"; id: string; role: CommentAuthorRole; name: string; desc: string }
  | { kind: "source"; id: string; name: string; desc: string };

type CommentInlineChip = {
  id: string;
  label: string;
  kind: "file" | "clip" | "bullet";
};

const FIGMA_QUICK_EMOJIS = ["🤗", "👍", "👀", "🔥", "💡", "✅", "❤️", "🙏"];

function MentionReplyInput({
  value,
  onChange,
  onSubmit,
  placeholder,
  autoFocus = false,
  multiline = false,
  chips = [],
  onRemoveChip,
  images = [],
  onAddImages,
  onRemoveImage,
}: {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  placeholder: string;
  autoFocus?: boolean;
  multiline?: boolean;
  chips?: CommentInlineChip[];
  onRemoveChip?: (id: string) => void;
  images?: string[];
  onAddImages?: (dataUrls: string[]) => void;
  onRemoveImage?: (index: number) => void;
}) {
  const [mentionIdx, setMentionIdx] = useState(0);
  const [forceMention, setForceMention] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);

  // Auto-grow textarea height smoothly as text wraps or Shift+Enter adds lines (exact Figma comment composer spec)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextH = Math.min(160, Math.max(22, el.scrollHeight));
    el.style.height = `${nextH}px`;
  }, [value, chips.length, images.length]);

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (!files.length || !onAddImages) return;
    const remaining = Math.max(0, 5 - images.length);
    if (remaining === 0) {
      notice("최대 5개의 이미지 및 GIF를 업로드할 수 있습니다.");
      return;
    }
    const picked = files.slice(0, remaining);
    const compressToDataUrl = (file: File): Promise<string> =>
      new Promise((resolve) => {
        const reader = new FileReader();
        reader.onerror = () => resolve("");
        reader.onload = () => {
          const rawUrl = String(reader.result || "");
          if (file.type === "image/gif" && rawUrl.length < 400_000) {
            resolve(rawUrl);
            return;
          }
          const img = new Image();
          img.onerror = () => resolve(rawUrl.length < 400_000 ? rawUrl : "");
          img.onload = () => {
            try {
              const maxDim = 720;
              const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
              const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
              const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
              const canvas = document.createElement("canvas");
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext("2d");
              if (!ctx) {
                resolve(rawUrl.length < 400_000 ? rawUrl : "");
                return;
              }
              ctx.drawImage(img, 0, 0, w, h);
              resolve(canvas.toDataURL("image/jpeg", 0.8));
            } catch {
              resolve(rawUrl.length < 400_000 ? rawUrl : "");
            }
          };
          img.src = rawUrl;
        };
        reader.readAsDataURL(file);
      });
    Promise.all(picked.map(compressToDataUrl)).then((urls) => {
      const valid = urls.filter(Boolean);
      if (valid.length > 0) onAddImages(valid);
    });
  };

  const mentionMatch = value.match(/(?:^|\s)@([^\s]*)$/);
  const mentionQuery = mentionMatch ? (mentionMatch[1] ?? "").toLowerCase() : "";
  const mentionOpen = Boolean(mentionMatch) || forceMention;

  const allOptions = useMemo<MentionOption[]>(() => {
    const activeDocPath = getWritingTab()?.view.path ?? "";
    const lib = activeDocPath ? getDocLibraryItems(activeDocPath) : [];
    const seen = new Set<string>();
    const sources: MentionOption[] = [];
    for (const it of lib) {
      if (seen.has(it.title)) continue;
      seen.add(it.title);
      sources.push({ kind: "source", id: `src-${it.id}`, name: it.title, desc: it.meta || "문서 라이브러리" });
    }
    for (const cit of Object.values(DUMMY_CITATIONS)) {
      if (seen.has(cit.narrativeLabel)) continue;
      seen.add(cit.narrativeLabel);
      sources.push({ kind: "source", id: `cit-${cit.id}`, name: cit.narrativeLabel, desc: `${cit.venue} · ${cit.year}` });
    }
    return [
      ...MANAGER_MENTIONS.map((m) => ({
        kind: "manager" as const,
        id: `mgr-${m.role}`,
        role: m.role,
        name: m.name,
        desc: m.desc,
      })),
      ...sources.slice(0, 8),
    ];
  }, [mentionOpen]);

  const filteredOptions = useMemo(() => {
    if (!mentionQuery) return allOptions;
    return allOptions.filter(
      (opt) =>
        opt.name.toLowerCase().includes(mentionQuery) ||
        opt.desc.toLowerCase().includes(mentionQuery),
    );
  }, [allOptions, mentionQuery]);

  useEffect(() => {
    setMentionIdx(0);
  }, [mentionQuery, mentionOpen]);

  const applyMention = (opt: MentionOption) => {
    const token = opt.kind === "source" ? `@[${opt.name}]` : `@${opt.name}`;
    const next = mentionMatch
      ? value.replace(/@[^\s]*$/, `${token} `)
      : `${value}${value && !value.endsWith(" ") ? " " : ""}${token} `;
    onChange(next);
    setForceMention(false);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (mentionOpen && filteredOptions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMentionIdx((i) => (i + 1) % filteredOptions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMentionIdx((i) => (i - 1 + filteredOptions.length) % filteredOptions.length);
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
        e.preventDefault();
        applyMention(filteredOptions[mentionIdx] ?? filteredOptions[0]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setForceMention(false);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit();
    }
  };

  const firstSourceIdx = filteredOptions.findIndex((o) => o.kind === "source");

  return (
    <div className="fg-mention-input-wrap">
      {mentionOpen && filteredOptions.length > 0 && (
        <div className="fg-mention-menu mod-unified" role="listbox" aria-label="AI · 참고 자료 멘션">
          {filteredOptions.map((opt, idx) => (
            <div key={opt.id}>
              {idx === 0 && opt.kind !== "source" && (
                <div className="fg-mention-group-label">AI 호출</div>
              )}
              {idx === firstSourceIdx && (
                <div className="fg-mention-group-label">참고 자료</div>
              )}
              <button
                type="button"
                className={cx("fg-mention-item", idx === mentionIdx && "is-active")}
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyMention(opt);
                }}
              >
                {opt.kind === "ghost" ? (
                  <span className="fg-mention-ico mod-ghost">
                    <Sparkles size={12} />
                  </span>
                ) : opt.kind === "manager" ? (
                  <FigmaAvatar role={opt.role} size="sm" />
                ) : (
                  <span className="fg-mention-ico mod-source">
                    <FileText size={12} />
                  </span>
                )}
                <div className="fg-mention-item-copy">
                  <div className="fg-mention-item-name">{opt.name}</div>
                  <div className="fg-mention-item-desc">{opt.desc}</div>
                </div>
              </button>
            </div>
          ))}
        </div>
      )}

      <input
        ref={imgInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: "none" }}
        onChange={handleImagePick}
      />

      {emojiOpen && (
        <div className="fg-emoji-popover" onMouseDown={(e) => e.preventDefault()}>
          {FIGMA_QUICK_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              className="fg-emoji-btn"
              onClick={() => {
                onChange(`${value}${em}`);
                setEmojiOpen(false);
                inputRef.current?.focus();
              }}
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {/* Exact Figma 2-state Comment Composer: compact 1-line when empty; expands with divider + [😊 @ 🖼️ | ↑] the moment you type 1 char or attach chip/image */}
      {(() => {
        const isExpanded = Boolean(multiline || value.length > 0 || chips.length > 0 || images.length > 0);
        const canSend = Boolean(value.trim() || chips.length > 0 || images.length > 0);
        return (
          <div className={cx("fg-reply-pill is-figma-composer", isExpanded && "is-expanded")}>
            <div className="fg-figma-body">
              {chips.length > 0 && (
                <div className="fg-reply-inline-chips">
                  {chips.map((ch) => (
                    <span key={ch.id} className="fg-reply-chip" title={ch.label}>
                      <FileText size={10} />
                      <span className="fg-reply-chip-label">{ch.label}</span>
                      {onRemoveChip && (
                        <button
                          type="button"
                          className="fg-reply-chip-x"
                          aria-label={`${ch.label} 제거`}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={() => onRemoveChip(ch.id)}
                        >
                          <X size={10} />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}

              <textarea
                ref={inputRef}
                rows={1}
                autoFocus={autoFocus}
                className="fg-reply-textarea"
                placeholder={placeholder}
                value={value}
                onChange={(e) => {
                  setForceMention(false);
                  onChange(e.target.value);
                }}
                onKeyDown={handleKeyDown}
              />

              {images.length > 0 && (
                <div className="fg-figma-img-grid">
                  {images.map((src, idx) => (
                    <div key={idx} className="fg-figma-img-item">
                      <img src={src} alt={`첨부 이미지 ${idx + 1}`} className="fg-figma-img-thumb" />
                      {onRemoveImage && (
                        <button
                          type="button"
                          className="fg-figma-img-x"
                          aria-label="이미지 제거"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={() => onRemoveImage(idx)}
                        >
                          <X size={11} strokeWidth={2.5} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {isExpanded ? (
              <div className="fg-figma-toolbar">
                <div className="fg-figma-toolbar-left">
                  <button
                    type="button"
                    className={cx("fg-figma-tool-btn", emojiOpen && "is-active")}
                    title="이모지 추가"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setEmojiOpen((v) => !v);
                    }}
                  >
                    <Smile size={15} />
                  </button>
                  <button
                    type="button"
                    className={cx("fg-figma-tool-btn", mentionOpen && "is-active")}
                    title="AI 매니저 · 자료 언급 (@)"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setEmojiOpen(false);
                      setForceMention((v) => !v);
                      inputRef.current?.focus();
                    }}
                  >
                    <AtSign size={15} />
                  </button>
                  {onAddImages && (
                    <button
                      type="button"
                      className="fg-figma-tool-btn"
                      title="최대 5개의 이미지 및 GIF를 업로드할 수 있습니다."
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setEmojiOpen(false);
                        imgInputRef.current?.click();
                      }}
                    >
                      <ImageIcon size={15} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className={cx("fg-send-circle is-figma", canSend && "is-ready")}
                  disabled={!canSend}
                  aria-label="Send"
                  title="전송 (Enter) · 줄바꿈 (Shift+Enter)"
                  onClick={onSubmit}
                >
                  <ArrowUp size={14} strokeWidth={2.5} />
                </button>
              </div>
            ) : (
              <div className="fg-reply-actions">
                <button
                  type="button"
                  className={cx("fg-mention-trigger", mentionOpen && "is-active")}
                  title="AI 매니저 · 자료 호출 (@)"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setForceMention((v) => !v);
                    inputRef.current?.focus();
                  }}
                >
                  <AtSign size={14} />
                </button>
                <button
                  type="button"
                  className={cx("fg-send-circle is-figma", canSend && "is-ready")}
                  disabled={!canSend}
                  aria-label="Send"
                  title="전송 (Enter)"
                  onClick={onSubmit}
                >
                  <ArrowUp size={14} strokeWidth={2.5} />
                </button>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

/** Preview draft as a Type.ai inline Diff (`[✓ | ✕ | 👁]`) in the live CM6 editor; accepting commits & adopts it */
function adoptDraftIntoEditor(
  thread: CommentThread,
  replyId: string,
  draftText: string,
  currentlyAdopted?: boolean,
) {
  if (currentlyAdopted) {
    markReplyAdopted(thread.id, replyId);
    notice("본문 채택을 해제했습니다");
    return;
  }
  const activePath = layout.getActiveTab()?.view.path ?? getWritingTab()?.view.path ?? "";
  if (thread.pagePath && thread.pagePath !== activePath) {
    openFile(thread.pagePath, "current");
  }
  window.setTimeout(() => {
    const view = activeEditor.api?.getEditorView();
    if (view) {
      const resolved = resolveThreadDocRange(view.state.doc, thread);
      if (resolved) {
        const original = view.state.sliceDoc(resolved.from, resolved.to);
        view.dispatch({
          effects: [
            setInlineDiff.of({
              from: resolved.from,
              to: resolved.to,
              original,
              replacement: draftText,
              onAccept: () => {
                markReplyAdopted(thread.id, replyId, draftText);
                notice("인라인 Diff를 수락해 본문에 채택했습니다");
              },
              onReject: () => {
                notice("변경 제안을 거절하고 원문을 유지했습니다");
              },
            }),
            EditorView.scrollIntoView(resolved.from, { y: "center" }),
          ],
        });
        notice("본문에 인라인 Diff를 표시했습니다 — [✓]로 수락하거나 [✕]로 거절하세요");
        return;
      }
    }
    markReplyAdopted(thread.id, replyId, draftText);
    notice("선택한 초안을 본문 문장에 채택했습니다");
  }, thread.pagePath && thread.pagePath !== activePath ? 80 : 0);
}

/**
 * Compact floating Context Picker Popover triggered from the single bottom Slack composer ([📎 소스 N]).
 * Supports 2-column Grid / List toggle + PDF/이미지/동영상/웹 filters without cluttering the thread.
 */
function ContextPickerPopover({
  thread,
  onClose,
}: {
  thread: CommentThread;
  onClose: () => void;
}) {
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");
  const [kindFilter, setKindFilter] = useState<"all" | ContextMediaKind>("all");
  const selectedSources = thread.contextSources ?? [];

  const filteredOptions = useMemo(
    () =>
      kindFilter === "all"
        ? MEMO_CONTEXT_OPTIONS
        : MEMO_CONTEXT_OPTIONS.filter((o) => o.kind === kindFilter),
    [kindFilter],
  );

  const countByKind = useMemo(() => {
    const counts: Record<"all" | ContextMediaKind, number> = {
      all: MEMO_CONTEXT_OPTIONS.length,
      pdf: 0,
      image: 0,
      video: 0,
      web: 0,
    };
    for (const o of MEMO_CONTEXT_OPTIONS) counts[o.kind] += 1;
    return counts;
  }, []);

  const renderThumbVisual = (opt: MemoContextOption) => {
    if (opt.kind === "pdf") {
      return (
        <div className={cx("fg-ctx-thumb-art", opt.thumbTheme)}>
          <div className="fg-ctx-doc-lines">
            <span className="is-title" />
            <span />
            <span />
            <span className="is-short" />
          </div>
          <span className="fg-ctx-type-pill mod-pdf">PDF</span>
        </div>
      );
    }
    if (opt.kind === "image") {
      return (
        <div className={cx("fg-ctx-thumb-art", opt.thumbTheme)}>
          <ImageIcon size={18} className="fg-ctx-center-icon" />
          <span className="fg-ctx-type-pill mod-image">IMG</span>
        </div>
      );
    }
    if (opt.kind === "video") {
      return (
        <div className={cx("fg-ctx-thumb-art", opt.thumbTheme)}>
          <span className="fg-ctx-play-circle">
            <Play size={11} fill="currentColor" />
          </span>
          <span className="fg-ctx-type-pill mod-video">{opt.meta.replace("동영상 · ", "")}</span>
        </div>
      );
    }
    return (
      <div className={cx("fg-ctx-thumb-art", opt.thumbTheme)}>
        <div className="fg-ctx-web-bar">
          <span />
          <span />
          <span />
        </div>
        <Globe size={16} className="fg-ctx-center-icon" />
        <span className="fg-ctx-type-pill mod-web">WEB</span>
      </div>
    );
  };

  const renderKindIcon = (kind: ContextMediaKind) => {
    if (kind === "pdf") return <FileText size={13} className="fg-ctx-row-icon mod-pdf" />;
    if (kind === "image") return <ImageIcon size={13} className="fg-ctx-row-icon mod-image" />;
    if (kind === "video") return <Film size={13} className="fg-ctx-row-icon mod-video" />;
    return <Globe size={13} className="fg-ctx-row-icon mod-web" />;
  };

  return (
    <div className="fg-composer-ctx-popover" role="dialog" aria-label="프롬프트에 첨부할 소스 선택">
      <div className="fg-memo-context-head">
        <span>첨부할 소스 선택 ({selectedSources.length}/{MEMO_CONTEXT_OPTIONS.length})</span>
        <div className="fg-ctx-view-controls">
          <div className="fg-ctx-view-toggle" role="group" aria-label="보기 전환">
            <button
              type="button"
              className={cx("fg-ctx-view-btn", viewMode === "grid" && "is-active")}
              title="그리드 보기"
              onClick={() => setViewMode("grid")}
            >
              <LayoutGrid size={12} />
            </button>
            <button
              type="button"
              className={cx("fg-ctx-view-btn", viewMode === "list" && "is-active")}
              title="리스트 보기"
              onClick={() => setViewMode("list")}
            >
              <List size={12} />
            </button>
          </div>
          <button type="button" className="fg-icon-btn" aria-label="닫기" onClick={onClose}>
            <X size={12} />
          </button>
        </div>
      </div>

      <div className="fg-ctx-filter-tabs" role="tablist" aria-label="자료 유형 필터">
        {CONTEXT_FILTER_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={kindFilter === t.id}
            className={cx("fg-ctx-filter-tab", kindFilter === t.id && "is-active")}
            onClick={() => setKindFilter(t.id)}
          >
            <span>{t.label}</span>
            <span className="fg-ctx-filter-count">{countByKind[t.id]}</span>
          </button>
        ))}
      </div>

      {viewMode === "grid" ? (
        <div className="fg-ctx-grid">
          {filteredOptions.map((opt, idx) => {
            const checked = selectedSources.includes(opt.label);
            return (
              <button
                key={opt.id}
                type="button"
                className={cx("fg-ctx-grid-card", checked && "is-checked")}
                onClick={() => toggleThreadContextSource(thread.id, opt.label)}
              >
                <div className="fg-ctx-thumb">
                  {renderThumbVisual(opt)}
                  <span className={cx("fg-ctx-check-box", checked && "is-checked")}>
                    {checked && <Check size={10} strokeWidth={3} />}
                  </span>
                </div>
                <div className="fg-ctx-card-title" title={opt.label}>
                  <span className="fg-ctx-ref-idx">참조{idx + 1}</span>
                  <span className="fg-ctx-ref-name">{opt.label}</span>
                </div>
                <div className={cx("fg-ctx-card-meta", `mod-${opt.kind}`)}>{opt.meta}</div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="fg-memo-context-list">
          {filteredOptions.map((opt) => {
            const checked = selectedSources.includes(opt.label);
            return (
              <label key={opt.id} className={cx("fg-memo-context-item", checked && "is-checked")}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleThreadContextSource(thread.id, opt.label)}
                />
                {renderKindIcon(opt.kind)}
                <span className="fg-ctx-list-label" title={opt.label}>
                  {opt.label}
                </span>
                <span className={cx("fg-ctx-list-meta", `mod-${opt.kind}`)}>{opt.meta}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Resolve character offsets for a thread inside a CM6 document, falling back to quote text matching. */
function resolveThreadDocRange(
  doc: { length: number; lines: number; toString(): string; line(n: number): { from: number; to: number } },
  t: CommentThread,
): { from: number; to: number } | null {
  if (t.targetKind === "selection") {
    if (typeof t.from === "number" && typeof t.to === "number" && t.to > t.from && t.to <= doc.length) {
      return { from: t.from, to: t.to };
    }
    if (t.quote) {
      const full = doc.toString();
      const idx = full.indexOf(t.quote);
      if (idx >= 0) return { from: idx, to: idx + t.quote.length };
      const prefix = t.quote.slice(0, 24).trim();
      if (prefix.length >= 6) {
        const pIdx = full.indexOf(prefix);
        if (pIdx >= 0) return { from: pIdx, to: Math.min(doc.length, pIdx + t.quote.length) };
      }
    }
  }
  if (t.targetKind === "block") {
    if (t.quote) {
      const full = doc.toString();
      const idx = full.indexOf(t.quote);
      if (idx >= 0) return { from: idx, to: idx + t.quote.length };
    }
    if (typeof t.lineFrom === "number") {
      const lf = Math.max(1, Math.min(t.lineFrom, doc.lines));
      const lt = Math.max(lf, Math.min(t.lineTo ?? lf, doc.lines));
      return { from: doc.line(lf).from, to: doc.line(lt).to };
    }
  }
  return null;
}

function revealCommentsSidebarForThread(threadId: string) {
  closeFocusedThread();
  selectCommentThread(threadId);
  settings.set({ rightOpen: true });
  jenniUi.set({ rightPanelMode: "comments" });
  window.setTimeout(() => {
    const row = document.querySelector<HTMLElement>(`[data-comment-row="${threadId}"]`);
    row?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, 60);
}

/** Zoom into a single thread directly inside the right Comments sidebar (no modal backdrop). */
function zoomIntoThreadInSidebar(threadId: string) {
  openFocusedThread(threadId);
  settings.set({ rightOpen: true });
  jenniUi.set({ rightPanelMode: "comments" });
}

/* ------------------------------------------------------------------ */
/* 1. EditorCommentLayer: Yellow highlights + Figma teardrop pins      */
/* ------------------------------------------------------------------ */

export function EditorCommentLayer({
  path,
  shellRef,
}: {
  path: string;
  shellRef: React.RefObject<HTMLDivElement | null>;
}) {
  const c = useStore(commentsStore);
  const zoom = useStore(sectionZoomStore);
  const tabVisible = useTabVisible();
  const [pins, setPins] = useState<Array<{ thread: CommentThread; top: number; right: number }>>([]);

  const pageThreads = useMemo(
    () =>
      c.threads.filter(
        (t) => t.pagePath === path && !t.resolved && (t.targetKind === "block" || t.targetKind === "selection"),
      ),
    [c.threads, path],
  );

  // Helper: get THIS pane's own CM6 EditorView (never another split pane's activeEditor!)
  const getPaneView = () => {
    const cmDom = shellRef.current?.querySelector<HTMLElement>(".cm-editor");
    return cmDom ? EditorView.findFromDOM(cmDom) : null;
  };

  // Sync CodeMirror 6 inline yellow highlights & block indicators
  useEffect(() => {
    const sync = () => {
      const view = getPaneView();
      if (!view) return;
      const doc = view.state.doc;
      const ranges: CommentHighlightRange[] = [];
      for (const t of pageThreads) {
        const resolved = resolveThreadDocRange(doc, t);
        if (!resolved) continue;
        const active =
          c.selectedThreadId === t.id ||
          c.activePopover?.threadId === t.id ||
          c.focusedThreadId === t.id;
        ranges.push({
          threadId: t.id,
          targetKind: t.targetKind === "selection" ? "selection" : "block",
          from: resolved.from,
          to: resolved.to,
          active,
        });
      }
      view.dispatch({ effects: setCommentHighlights.of(ranges) });
    };

    sync();
    const timer = window.setTimeout(sync, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageThreads, c.selectedThreadId, c.activePopover?.threadId, c.focusedThreadId, path]);

  // Compute Figma teardrop pin positions along the right edge of THIS pane's editor text
  useEffect(() => {
    if (!tabVisible) return;
    const compute = () => {
      const shell = shellRef.current;
      const view = getPaneView();
      if (!shell || !view || pageThreads.length === 0) {
        setPins((prev) => (prev.length ? [] : prev));
        return;
      }
      const mainEl = shell.querySelector<HTMLElement>(".jenni-md-main");
      if (!mainEl) return;
      const mainRect = mainEl.getBoundingClientRect();
      const contentRect = view.contentDOM.getBoundingClientRect();
      // `.cm-content` reserves a 48px right gutter; place the 28px slim pin cleanly inside that gutter (10px after text)
      const rightOffset = Math.max(10, Math.round(mainRect.right - contentRect.right + 10));
      const next: Array<{ thread: CommentThread; top: number; right: number }> = [];
      const doc = view.state.doc;
      const activeZoom = sectionZoomStore.get().active;
      const zoomRange = activeZoom && activeZoom.path === path ? activeZoom : null;

      for (const t of pageThreads) {
        const resolved = resolveThreadDocRange(doc, t);
        const pos = resolved ? resolved.from : null;
        if (pos === null) continue;
        if (zoomRange) {
          const lineNo = doc.lineAt(pos).number;
          if (lineNo < zoomRange.fromLine || lineNo > zoomRange.toLine) continue;
        }
        const lb = view.lineBlockAt(pos);
        const docTop = view.documentTop + lb.top;
        const top = docTop - mainRect.top - 2;
        if (top < -12 || top > mainRect.height - 16) continue;
        next.push({ thread: t, top: Math.round(top), right: Math.round(rightOffset) });
      }
      setPins((prev) => {
        if (
          prev.length === next.length &&
          prev.every(
            (p, i) =>
              p.thread.id === next[i].thread.id &&
              p.top === next[i].top &&
              p.right === next[i].right &&
              p.thread.replies.length === next[i].thread.replies.length,
          )
        ) {
          return prev;
        }
        return next;
      });
    };

    compute();
    const shell = shellRef.current;
    // Capture scroll from any inner scroller (.view-scroller, .cm-scroller, etc.)
    shell?.addEventListener("scroll", compute, true);
    window.addEventListener("resize", compute);
    const id = window.setInterval(compute, 1500);
    return () => {
      shell?.removeEventListener("scroll", compute, true);
      window.removeEventListener("resize", compute);
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageThreads, shellRef, zoom.active, tabVisible]);

  if (pins.length === 0) return null;

  return (
    <div className="gb-margin-badges-layer" aria-hidden={false}>
      {pins.map(({ thread, top, right }) => {
        const isActive =
          c.selectedThreadId === thread.id ||
          c.activePopover?.threadId === thread.id ||
          c.focusedThreadId === thread.id;
        const working = c.workingByThread[thread.id];
        const leadRole = uniqueRolesOf(thread)[0] ?? "user";
        const replyCount = thread.replies.length;
        const isPopoverOpen = c.activePopover?.threadId === thread.id;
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
            style={{ top: Math.round(top), right: Math.round(right) }}
            title={
              working
                ? `${working.author}: ${working.step}`
                : `#${thread.pinNumber ?? ""} · ${thread.replies[0]?.author ?? "Comment"} (${replyCount})`
            }
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              openThreadPopover(thread.id, { top: r.top, left: r.left, right: r.right, bottom: r.bottom });
              // Figma behavior: if Comments sidebar is open, sync & scroll to this thread
              if (settings.get().rightOpen && jenniUi.get().rightPanelMode === "comments") {
                const row = document.querySelector<HTMLElement>(`[data-comment-row="${thread.id}"]`);
                row?.scrollIntoView({ behavior: "smooth", block: "nearest" });
              }
            }}
          >
            <FigmaAvatar role={leadRole} size="sm" />
            {replyCount > 1 && <span className="fg-canvas-pin-count">{replyCount}</span>}
          </button>
        );
      })}
    </div>
  );
}

function isBlankOrSlotQuote(quote?: string): boolean {
  const q = (quote ?? "").trim();
  if (!q) return true;
  return /^(?:[-*+]|\d+[.)]|#{1,6})(?:\s+\[.\])?$/.test(q);
}

function triggerGhostFromSlotMemo(
  lineFrom: number | undefined,
  memo: string,
  sources: string[],
) {
  const view = activeEditor.api?.getEditorView();
  if (!view) {
    notice("열려 있는 마크다운 편집기를 찾지 못했습니다");
    return;
  }
  const doc = view.state.doc;
  const lineNo = lineFrom
    ? Math.max(1, Math.min(lineFrom, doc.lines))
    : doc.lineAt(view.state.selection.main.head).number;
  const line = doc.line(lineNo);
  const pos = line.to;
  const cleanMemo = memo
    .split("\n")
    .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean)
    .join(", ");

  const firstSource = sources[0];
  const matchedCit = firstSource
    ? Object.values(DUMMY_CITATIONS).find(
        (c) =>
          c.narrativeLabel === firstSource ||
          c.title === firstSource ||
          c.inlineLabel === firstSource,
      )
    : undefined;

  const needsLeadingSpace = line.text.length > 0 && !line.text.endsWith(" ");
  const topicText = cleanMemo || (firstSource ? `${firstSource.replace(/\.[^.]+$/, "")}의 핵심 내용` : "핵심 논지");
  const draftBody = `${needsLeadingSpace ? " " : ""}${topicText}을(를) 바탕으로 핵심 기준과 실행 절차를 명확히 정리하고, 독자가 바로 검증할 수 있도록 근거를 연결합니다`;
  const citation = matchedCit
    ? `${matchedCit.inlineLabel}.`
    : firstSource
      ? `(${firstSource.replace(/\.[^.]+$/, "")}, 2026).`
      : undefined;

  view.dispatch({
    selection: EditorSelection.cursor(pos),
    effects: [
      setGhostSuggestion.of({
        pos,
        text: draftBody,
        citation,
        citationId: matchedCit?.id,
        authorLabel: "AI 제안",
      }),
      EditorView.scrollIntoView(pos, { y: "center" }),
    ],
  });
  view.focus();
  notice("빈칸 메모를 바탕으로 회색 AI 제안을 띄웠습니다 — Tab/→ 또는 [수락]으로 반영");
}

function extractMentionedSources(raw: string): { cleanText: string; sources: string[]; wantsGhost: boolean } {
  const sources: string[] = [];
  const wantsGhost = /@이어쓰기\b/.test(raw);
  const withoutSources = raw
    .replace(/@\[([^\]]+)\]/g, (_, label: string) => {
      const trimmed = label.trim();
      if (trimmed && !sources.includes(trimmed)) sources.push(trimmed);
      return "";
    })
    .replace(/@이어쓰기\b/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { cleanText: withoutSources, sources, wantsGhost };
}

/* ------------------------------------------------------------------ */
/* 2. CommentPopoverHost: Floating Popover + Focused Thread Modal (↗)  */
/* ------------------------------------------------------------------ */

export function CommentPopoverHost() {
  const c = useStore(commentsStore);
  const popoverRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const [draftText, setDraftText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [draftChips, setDraftChips] = useState<CommentInlineChip[]>([]);
  const [replyChips, setReplyChips] = useState<CommentInlineChip[]>([]);
  const [draftImages, setDraftImages] = useState<string[]>([]);
  const [replyImages, setReplyImages] = useState<string[]>([]);
  const [popDragOver, setPopDragOver] = useState(false);
  const [quoteBar, setQuoteBar] = useState<{ text: string; top: number; left: number } | null>(null);

  const handleBodyMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !bodyScrollRef.current) {
      setQuoteBar(null);
      return;
    }
    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (text.length < 2) {
      setQuoteBar(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!bodyScrollRef.current.contains(range.commonAncestorContainer)) {
      setQuoteBar(null);
      return;
    }
    const r = range.getBoundingClientRect();
    const popRect = popoverRef.current?.getBoundingClientRect();
    if (!popRect) return;
    setQuoteBar({
      text,
      top: Math.max(44, r.top - popRect.top - 34),
      left: Math.max(12, Math.min(popRect.width - 110, r.left - popRect.left + r.width / 2 - 42)),
    });
  };

  const canAcceptCommentDrop = (dt: DataTransfer) => {
    const types = Array.from(dt.types);
    return (
      hasHarvestDrag(dt) ||
      types.includes(DRAG_MIME) ||
      types.includes(OUTLINE_DRAG_MIME) ||
      Boolean(dragManager.draggable)
    );
  };

  const extractDroppedCommentChips = (dt: DataTransfer): CommentInlineChip[] => {
    const out: CommentInlineChip[] = [];
    const mkId = () => `cc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const clip = readHarvestDragPayload(dt);
    if (clip) {
      clearActiveHarvestDrag();
      out.push({ id: mkId(), label: clip.sourceRef || clip.title, kind: "clip" });
      return out;
    }

    const outlineRaw = dt.getData(OUTLINE_DRAG_MIME);
    if (outlineRaw) {
      try {
        const payload = JSON.parse(outlineRaw) as ExternalOutlineDragPayload;
        if (payload.nodes?.length) {
          const first = (payload.nodes[0].text || "아웃라인 불릿").trim();
          const short = first.length > 26 ? `${first.slice(0, 24)}…` : first;
          const label = payload.nodes.length > 1 ? `${short} 외 ${payload.nodes.length - 1}개` : short;
          out.push({ id: mkId(), label, kind: "bullet" });
          return out;
        }
      } catch {
        /* ignore */
      }
    }

    let paths: string[] = [];
    const vaultRaw = dt.getData(DRAG_MIME);
    if (vaultRaw) {
      try {
        paths = JSON.parse(vaultRaw) as string[];
      } catch {
        paths = [];
      }
    } else if (dragManager.draggable) {
      const d = dragManager.draggable;
      if (d.type === "file") paths = [d.path];
      else if (d.type === "files") paths = d.paths;
    }
    for (const p of paths) {
      const name = p.split("/").pop() || p;
      out.push({ id: mkId(), label: name, kind: "file" });
    }
    return out;
  };

  // Listen to block-handle & inline-highlight custom events
  useEffect(() => {
    const onOpenComposer = (e: Event) => {
      const d = (e as CustomEvent).detail as {
        targetKind: "block" | "selection" | "node";
        pagePath?: string;
        from?: number;
        to?: number;
        lineFrom?: number;
        lineTo?: number;
        nodeId?: string;
        quote?: string;
        rect?: AnchorRect;
      };
      const pagePath = d.pagePath || getWritingTab()?.view.path || "";
      const rect: AnchorRect = d.rect ?? { top: 160, left: 480, right: 520, bottom: 184 };
      setDraftText("");
      openNewCommentPopover({
        pagePath,
        targetKind: d.targetKind,
        from: d.from,
        to: d.to,
        lineFrom: d.lineFrom,
        lineTo: d.lineTo,
        nodeId: d.nodeId,
        quote: d.quote,
        rect,
      });
    };

    const onHighlightClick = (e: Event) => {
      const d = (e as CustomEvent).detail as { threadId: string; rect: AnchorRect };
      setReplyText("");
      const pinEl = document.querySelector<HTMLElement>(`[data-pin-thread="${d.threadId}"]`);
      if (pinEl) {
        const r = pinEl.getBoundingClientRect();
        openThreadPopover(d.threadId, { top: r.top, left: r.left, right: r.right, bottom: r.bottom });
      } else {
        openThreadPopover(d.threadId, d.rect);
      }
    };

    window.addEventListener("jenni:open-comment-composer", onOpenComposer);
    window.addEventListener("jenni:comment-highlight-click", onHighlightClick);
    return () => {
      window.removeEventListener("jenni:open-comment-composer", onOpenComposer);
      window.removeEventListener("jenni:comment-highlight-click", onHighlightClick);
    };
  }, []);

  // Auto-scroll thread body when new messages or working status arrive
  const activeThread = c.activePopover ? c.threads.find((t) => t.id === c.activePopover?.threadId) : null;
  const [liveAnchor, setLiveAnchor] = useState<AnchorRect | null>(null);
  const [liveDraftAnchor, setLiveDraftAnchor] = useState<AnchorRect | null>(null);
  const [, setPaneResizeTick] = useState(0);

  // Re-compute adaptive GitBook placement live whenever the document pane resizes (split/unsplit/window resize)
  useEffect(() => {
    if (!c.draft && !c.activePopover) return;
    const editorEl =
      document.querySelector<HTMLElement>(".workspace-leaf.mod-active .jenni-md-main") ??
      document.querySelector<HTMLElement>(".workspace-leaf.mod-active .outline-view") ??
      document.querySelector<HTMLElement>(".workspace-leaf.mod-active .media-harvest-shell") ??
      document.querySelector<HTMLElement>(".workspace-leaf.mod-active .pdf-ai-root") ??
      document.querySelector<HTMLElement>(".workspace-leaf.mod-active .view-content") ??
      document.querySelector<HTMLElement>(".jenni-md-main") ??
      document.querySelector<HTMLElement>(".outline-view");
    const bump = () => setPaneResizeTick((n) => n + 1);
    const ro = editorEl && typeof ResizeObserver !== "undefined" ? new ResizeObserver(bump) : null;
    if (ro && editorEl) ro.observe(editorEl);
    window.addEventListener("resize", bump);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", bump);
    };
  }, [c.draft, c.activePopover]);

  // Sync liveAnchor whenever activePopover / draft changes
  useEffect(() => {
    setLiveAnchor(c.activePopover?.rect ?? null);
    setQuoteBar(null);
  }, [c.activePopover]);

  useEffect(() => {
    setLiveDraftAnchor(c.draft?.rect ?? null);
    setDraftImages([]);
    setDraftChips([]);
  }, [c.draft]);

  // Lock Comment Draft popover to its exact line when the active document scrolls (never drift, never close when scrolling other panes!)
  useEffect(() => {
    if (!c.draft) return;
    const scroller =
      document.querySelector<HTMLElement>(".jenni-md-main .cm-scroller") ??
      document.querySelector<HTMLElement>(".jenni-md-main") ??
      document.querySelector<HTMLElement>(".outline-view");
    if (!scroller) return;
    let lastScrollTop = scroller.scrollTop;
    const onDocScroll = () => {
      const nextScrollTop = scroller.scrollTop;
      const delta = nextScrollTop - lastScrollTop;
      lastScrollTop = nextScrollTop;
      if (delta === 0) return;
      setLiveDraftAnchor((prev) => {
        if (!prev) return prev;
        const nextTop = prev.top - delta;
        const nextBottom = prev.bottom - delta;
        const sr = scroller.getBoundingClientRect();
        if (nextBottom < sr.top + 8 || nextTop > sr.bottom - 8) {
          closeCommentPopover();
          return prev;
        }
        return { ...prev, top: nextTop, bottom: nextBottom };
      });
    };
    scroller.addEventListener("scroll", onDocScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onDocScroll);
  }, [c.draft]);

  // Lock Active Thread popover to its canvas pin when the active document scrolls (never drift, never close when scrolling other panes!)
  useEffect(() => {
    if (!c.activePopover) return;
    const threadId = c.activePopover.threadId;

    const syncPos = (e?: Event) => {
      if (e?.target instanceof Node && popoverRef.current?.contains(e.target)) return;
      const pinEl = document.querySelector<HTMLElement>(`[data-pin-thread="${threadId}"]`);
      if (!pinEl) return;
      const scrollerEl = pinEl.closest<HTMLElement>(".jenni-md-main, .outline-view");
      // Only react when scrolling THIS document's scroller (not Explorer / Library / PDF)
      if (e?.type === "scroll" && scrollerEl && e.target instanceof Node && !scrollerEl.contains(e.target) && e.target !== scrollerEl) {
        return;
      }
      const r = pinEl.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      if (scrollerEl) {
        const sr = scrollerEl.getBoundingClientRect();
        if (r.bottom < sr.top + 8 || r.top > sr.bottom - 8) {
          closeCommentPopover();
          return;
        }
      }
      setLiveAnchor({ top: r.top, left: r.left, right: r.right, bottom: r.bottom });
    };

    document.addEventListener("scroll", syncPos, true);
    window.addEventListener("resize", syncPos);
    return () => {
      document.removeEventListener("scroll", syncPos, true);
      window.removeEventListener("resize", syncPos);
    };
  }, [c.activePopover]);

  useEffect(() => {
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = bodyScrollRef.current.scrollHeight;
    }
  }, [activeThread?.replies.length, activeThread ? c.workingByThread[activeThread.id]?.step : undefined]);

  // 1) Auto-close only when the comment's document/image/PDF tab is no longer visible in any active split group
  const popoverPagePath = activeThread?.pagePath ?? c.draft?.pagePath ?? null;
  useLayoutState();
  const isPopoverPageVisible = popoverPagePath
    ? layout.getGroups().some((g) => {
        const activeTab = g.tabs.find((t) => t.id === g.activeTabId);
        return activeTab?.view.path === popoverPagePath;
      })
    : true;
  useEffect(() => {
    if (!popoverPagePath) return;
    if (!isPopoverPageVisible) {
      closeCommentPopover();
    }
  }, [isPopoverPageVisible, popoverPagePath]);

  // 2) Close on Escape OR when clicking inside THIS document's editor body (outside the popover/pins).
  //    Clicking/dragging in OTHER panes (Explorer, Library/Context sidebar, split right tab, AI Chat) keeps it OPEN!
  useEffect(() => {
    if (!c.draft && !c.activePopover) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (popoverRef.current?.contains(t)) return;
      if (t.closest(".fg-canvas-pin, .cm-block-comment-trigger, .cm-comment-highlight, .fg-thread-row, .pdf-hl-pill, .pdf-harvest-mark")) return;
      // Keep open when interacting with sidebars, file explorer, AI chat, or a split reference tab
      if (
        t.closest(
          ".workspace-sidedock, .jenni-right-panel, .scaffold-sidebar, .jenni-left-pane, .dl-root, .jn-sp-root, .ob-webviewer, .ob-media-leaf",
        )
      ) {
        return;
      }
      // Close when clicking inside the active document's own canvas (`.jenni-md-main` / `.outline-view` / `.media-harvest-shell` / `.pdf-ai-root`)
      const clickedEditor = t.closest<HTMLElement>(".jenni-md-main, .outline-view, .media-harvest-shell, .pdf-ai-root");
      if (clickedEditor) {
        // Only close if the clicked canvas belongs to the active leaf (not a split reference pane)
        const leaf = clickedEditor.closest<HTMLElement>(".workspace-leaf");
        const isPrimaryWriting = !leaf || leaf.classList.contains("mod-active");
        if (isPrimaryWriting) {
          closeCommentPopover();
        }
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeCommentPopover();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [c.draft, c.activePopover]);

  /* ----- Floating Draft Popover (Exact Figma Right-Margin Comment Card) ----- */
  if (c.draft) {
    const pos = clampPopoverPos(liveDraftAnchor ?? c.draft.rect, 344, 150);

    const submitDraft = () => {
      const chipPrefix = draftChips.map((ch) => `@[${ch.label}]`).join(" ");
      const fullText = [chipPrefix, draftText.trim()].filter(Boolean).join(" ").trim();
      if ((!fullText && draftImages.length === 0) || !c.draft) return;
      const target = {
        pagePath: c.draft.pagePath,
        targetKind: c.draft.targetKind,
        lineFrom: c.draft.lineFrom,
        lineTo: c.draft.lineTo,
        from: c.draft.from,
        to: c.draft.to,
        nodeId: c.draft.nodeId,
        quote: c.draft.quote,
      };
      const { cleanText, sources, wantsGhost } = extractMentionedSources(fullText);

      if (wantsGhost) {
        const lineFrom = c.draft.lineFrom;
        const memoBody = cleanText || "핵심 내용 정리";
        createSlotMemoThread(target, memoBody, sources, false);
        setDraftText("");
        setDraftChips([]);
        setDraftImages([]);
        closeCommentPopover();
        triggerGhostFromSlotMemo(lineFrom, memoBody, sources);
        return;
      }

      const created = createCommentThread(
        { ...target, contextSources: sources.length > 0 ? sources : undefined },
        fullText,
        draftImages,
      );
      setDraftText("");
      setDraftChips([]);
      setDraftImages([]);
      if (created) {
        openThreadPopover(created.id, liveDraftAnchor ?? c.draft.rect);
      }
    };

    return (
      <div
        ref={popoverRef}
        className={cx("fg-popover mod-draft", popDragOver && "is-drag-over")}
        style={{ top: pos.top, left: pos.left, width: pos.width }}
        onDragOver={(e) => {
          if (!canAcceptCommentDrop(e.dataTransfer)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          if (!popDragOver) setPopDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setPopDragOver(false);
        }}
        onDrop={(e) => {
          if (!canAcceptCommentDrop(e.dataTransfer)) return;
          e.preventDefault();
          e.stopPropagation();
          setPopDragOver(false);
          const dropped = extractDroppedCommentChips(e.dataTransfer);
          if (dropped.length > 0) {
            setDraftChips((prev) => [
              ...prev,
              ...dropped.filter((d) => !prev.some((p) => p.label === d.label)),
            ]);
            notice(`인라인 칩 ${dropped.length}건을 댓글 입력창에 추가했습니다`);
          }
        }}
      >
        <div className="fg-popover-head is-draft-head">
          <span className="fg-popover-title">Comment</span>
          <button
            type="button"
            className="fg-icon-btn"
            title="닫기 (Esc)"
            onClick={closeCommentPopover}
          >
            <X size={14} />
          </button>
        </div>
        <div className="fg-draft-body">
          <div className="fg-reply-bar">
            <FigmaAvatar role="user" />
            <MentionReplyInput
              value={draftText}
              onChange={setDraftText}
              onSubmit={submitDraft}
              chips={draftChips}
              onRemoveChip={(id) => setDraftChips((prev) => prev.filter((x) => x.id !== id))}
              images={draftImages}
              onAddImages={(urls) => setDraftImages((prev) => [...prev, ...urls].slice(0, 5))}
              onRemoveImage={(idx) => setDraftImages((prev) => prev.filter((_, i) => i !== idx))}
              placeholder={popDragOver ? "여기에 놓아 인라인 칩으로 추가..." : "댓글 추가... (@로 매니저 · 자료)"}
              autoFocus
            />
          </div>
        </div>
      </div>
    );
  }

  /* ----- Floating Small Thread Popover ----- */
  if (c.activePopover && activeThread) {
    const pos = clampPopoverPos(liveAnchor ?? c.activePopover.rect, 348, 480);
    const work = c.workingByThread[activeThread.id];
    const hasManager = activeThread.replies.some((r) => r.authorRole && r.authorRole !== "user");

    const submitReply = () => {
      const chipPrefix = replyChips.map((ch) => `@[${ch.label}]`).join(" ");
      const fullText = [chipPrefix, replyText.trim()].filter(Boolean).join(" ").trim();
      if (!fullText && replyImages.length === 0) return;
      const { cleanText, sources, wantsGhost } = extractMentionedSources(fullText);
      addCommentReply(activeThread.id, fullText, hasManager, sources, replyImages);
      setReplyText("");
      setReplyChips([]);
      setReplyImages([]);
      if (wantsGhost) {
        const mergedSources = [...new Set([...sources, ...(activeThread.contextSources ?? [])])];
        closeCommentPopover();
        triggerGhostFromSlotMemo(activeThread.lineFrom, cleanText || activeThread.memo || "이어쓰기", mergedSources);
      }
    };

    return (
      <div
        ref={popoverRef}
        className={cx("fg-popover is-thread-pop", popDragOver && "is-drag-over")}
        style={{ top: pos.top, left: pos.left, width: pos.width }}
        onDragOver={(e) => {
          if (!canAcceptCommentDrop(e.dataTransfer)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          if (!popDragOver) setPopDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setPopDragOver(false);
        }}
        onDrop={(e) => {
          if (!canAcceptCommentDrop(e.dataTransfer)) return;
          e.preventDefault();
          e.stopPropagation();
          setPopDragOver(false);
          const dropped = extractDroppedCommentChips(e.dataTransfer);
          if (dropped.length > 0) {
            setReplyChips((prev) => [
              ...prev,
              ...dropped.filter((d) => !prev.some((p) => p.label === d.label)),
            ]);
            notice(`인라인 칩 ${dropped.length}건을 댓글 입력창에 추가했습니다`);
          }
        }}
      >
        <div className="fg-popover-head">
          <button
            type="button"
            className="fg-popover-title-btn"
            title="우측 Comments 패널에서 전체 목록 보기"
            onClick={() => revealCommentsSidebarForThread(activeThread.id)}
          >
            <span>Comment</span>
          </button>
          <div className="fg-popover-head-actions">
            <button
              type="button"
              className="fg-icon-btn"
              title="우측 Comments 패널 열기"
              onClick={() => {
                closeCommentPopover();
                revealCommentsSidebarForThread(activeThread.id);
              }}
            >
              <PanelRight size={14} />
            </button>
            <button
              type="button"
              className="fg-icon-btn"
              title="사이드바에서 집중 보기 (줌인)"
              onClick={() => {
                closeCommentPopover();
                zoomIntoThreadInSidebar(activeThread.id);
              }}
            >
              <Maximize2 size={14} />
            </button>
            <button
              type="button"
              className={cx("fg-icon-btn", activeThread.resolved && "is-resolved")}
              title={activeThread.resolved ? "다시 열기" : "Resolve"}
              onClick={() => toggleResolveThread(activeThread.id)}
            >
              <CheckCircle2 size={15} />
            </button>
            <button
              type="button"
              className="fg-icon-btn"
              title="닫기"
              onClick={closeCommentPopover}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div
          className="fg-popover-body"
          ref={bodyScrollRef}
          onMouseUp={handleBodyMouseUp}
          onMouseDown={() => setQuoteBar(null)}
        >
          {activeThread.replies.map((rep) => (
            <div key={rep.id} className="fg-msg">
              <FigmaAvatar role={rep.authorRole} />
              <div className="fg-msg-col">
                <div className="fg-msg-head">
                  <span className="fg-msg-author">{rep.author}</span>
                  <span className="fg-msg-time">{formatRelativeTime(rep.createdAt)}</span>
                </div>
                {rep.body && <div className="fg-msg-text">{renderMentionText(rep.body)}</div>}
                {rep.images && rep.images.length > 0 && (
                  <div className="fg-figma-img-grid is-sent">
                    {rep.images.map((src, i) => (
                      <img key={i} src={src} alt={`첨부 이미지 ${i + 1}`} className="fg-figma-img-thumb" />
                    ))}
                  </div>
                )}
                <FigmaActionCards
                  items={rep.evidence}
                  pagePath={activeThread.pagePath}
                  adopted={Boolean(rep.adopted)}
                  thread={activeThread}
                />
              </div>
            </div>
          ))}
          {work && <ManagerWorkingRow work={work} threadId={activeThread.id} />}
        </div>

        {quoteBar && (
          <button
            type="button"
            className="fg-quote-float-btn"
            style={{ top: quoteBar.top, left: quoteBar.left }}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => {
              const short = quoteBar.text.length > 48 ? `${quoteBar.text.slice(0, 46)}…` : quoteBar.text;
              setReplyChips((prev) => [
                ...prev,
                {
                  id: `quote-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  label: `“${short}”`,
                  kind: "clip",
                },
              ]);
              setQuoteBar(null);
              window.getSelection()?.removeAllRanges();
              notice("선택한 문장을 답글 인용 칩으로 추가했습니다");
            }}
          >
            <Quote size={12} />
            <span>Quote</span>
          </button>
        )}

        <div className={cx("fg-popover-foot", popDragOver && "is-drag-over")}>
          <div className="fg-reply-bar">
            <FigmaAvatar role="user" />
            <MentionReplyInput
              value={replyText}
              onChange={setReplyText}
              onSubmit={submitReply}
              chips={replyChips}
              onRemoveChip={(id) => setReplyChips((prev) => prev.filter((x) => x.id !== id))}
              images={replyImages}
              onAddImages={(urls) => setReplyImages((prev) => [...prev, ...urls].slice(0, 5))}
              onRemoveImage={(idx) => setReplyImages((prev) => prev.filter((_, i) => i !== idx))}
              placeholder={popDragOver ? "여기에 놓아 인라인 칩 추가..." : "Reply (@로 매니저 · 자료 드래그 가능)"}
            />
          </div>
        </div>
      </div>
    );
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* 3. CommentsPaneBody: Exact Figma Right Sidebar Comment List         */
/* ------------------------------------------------------------------ */

export function CommentsPaneBody() {
  const c = useStore(commentsStore);
  const layoutState = useLayoutState();
  void layoutState;

  const activePath = layout.getActiveTab()?.view.path ?? getWritingTab()?.view.path ?? "";
  const [searchQuery, setSearchQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortBy, setSortBy] = useState<"date" | "replies">("date");
  const [showResolved, setShowResolved] = useState(false);
  const [onlyCurrentPage, setOnlyCurrentPage] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);
  const [zoomReplyText, setZoomReplyText] = useState("");
  const filterRef = useRef<HTMLDivElement>(null);
  const zoomScrollRef = useRef<HTMLDivElement>(null);

  const focusedThread = c.focusedThreadId ? c.threads.find((t) => t.id === c.focusedThreadId) : null;

  useEffect(() => {
    if (zoomScrollRef.current) {
      zoomScrollRef.current.scrollTop = zoomScrollRef.current.scrollHeight;
    }
  }, [focusedThread?.replies.length, focusedThread ? c.workingByThread[focusedThread.id]?.step : undefined]);

  useEffect(() => {
    if (!filterOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!filterRef.current?.contains(e.target as Node)) setFilterOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [filterOpen]);

  const scrollToThreadTarget = (t: CommentThread) => {
    selectCommentThread(t.id);
    if (t.pagePath && t.pagePath !== activePath) {
      openFile(t.pagePath, "current");
    }
    window.setTimeout(() => {
      if (t.targetKind === "block" || t.targetKind === "selection") {
        const view = activeEditor.api?.getEditorView();
        if (view) {
          const resolved = resolveThreadDocRange(view.state.doc, t);
          if (resolved) {
            view.dispatch({ selection: { anchor: resolved.from }, scrollIntoView: true });
          }
        }
      } else if (t.targetKind === "node" && t.nodeId) {
        const rowEl = document.querySelector<HTMLElement>(`.outline-view [data-node-id="${CSS.escape(t.nodeId)}"]`);
        rowEl?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 60);
  };

  const visibleThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = c.threads.filter((t) => {
      if (onlyCurrentPage && t.pagePath !== activePath) return false;
      if (!showResolved && t.resolved) return false;
      if (onlyMine && !t.replies.some((r) => (r.authorRole ?? "user") === "user")) return false;
      if (q) {
        const hay = [
          t.quote ?? "",
          ...t.replies.map((r) => `${r.author} ${r.body} ${(r.evidence ?? []).map((e) => e.label).join(" ")}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (sortBy === "replies") {
      return [...list].sort((a, b) => b.replies.length - a.replies.length);
    }
    return list;
  }, [c.threads, onlyCurrentPage, activePath, showResolved, onlyMine, searchQuery, sortBy]);

  const { allCount, thisPageCount } = useMemo(() => {
    let all = 0;
    let here = 0;
    for (const t of c.threads) {
      if (!showResolved && t.resolved) continue;
      if (onlyMine && !t.replies.some((r) => (r.authorRole ?? "user") === "user")) continue;
      all++;
      if (t.pagePath === activePath) here++;
    }
    return { allCount: all, thisPageCount: here };
  }, [c.threads, activePath, showResolved, onlyMine]);

  /* ----- Zoomed-in Single Thread View (Exact GitBook Design) ----- */
  if (focusedThread) {
    const file = focusedThread.pagePath ? vault.getFileByPath(focusedThread.pagePath) : null;
    const work = c.workingByThread[focusedThread.id];
    const hasManager = focusedThread.replies.some((r) => r.authorRole && r.authorRole !== "user");
    const selectedSources = focusedThread.contextSources ?? [];

    const submitZoomReply = () => {
      if (!zoomReplyText.trim()) return;
      addCommentReply(focusedThread.id, zoomReplyText, hasManager, selectedSources);
      setZoomReplyText("");
    };

    return (
      <div className="fg-panel is-zoomed gb-thread-panel">
        <div className="gb-thread-header">
          <button
            type="button"
            className="gb-thread-back"
            title="전체 코멘트 목록으로 돌아가기"
            onClick={() => closeFocusedThread()}
          >
            <ChevronLeft size={16} strokeWidth={1.8} />
            <span>Thread</span>
          </button>
          <div className="fg-popover-head-actions">
            <button
              type="button"
              className="fg-icon-btn"
              title="삭제"
              onClick={() => deleteCommentThread(focusedThread.id)}
            >
              <Trash2 size={14} />
            </button>
            <button
              type="button"
              className={cx("fg-icon-btn", focusedThread.resolved && "is-resolved")}
              title={focusedThread.resolved ? "대화 다시 열기" : "대화 전체 마무리"}
              onClick={() => toggleResolveThread(focusedThread.id)}
            >
              <CheckCircle2 size={15} />
            </button>
          </div>
        </div>

        <div className="gb-thread-scroll" ref={zoomScrollRef}>
          {focusedThread.replies.map((rep, idx) => {
            const isLast = idx === focusedThread.replies.length - 1 && !work;
            return (
              <div
                key={rep.id}
                data-reply-id={rep.id}
                className={cx("gb-msg-row", isLast && "is-last")}
              >
                <div className="gb-msg-rail">
                  <FigmaAvatar role={rep.authorRole} />
                  {!isLast && <span className="gb-msg-line" aria-hidden="true" />}
                </div>
                <div className="gb-msg-body-col">
                  <div className="gb-msg-head">
                    <span className="gb-msg-author">{rep.author}</span>
                    <span className="gb-msg-time">{formatRelativeTime(rep.createdAt)}</span>
                  </div>

                  {idx === 0 && focusedThread.quote && (
                    <button
                      type="button"
                      className="gb-inline-quote-wrap is-clickable"
                      title={`${file?.basename ?? "본문"} 해당 위치로 이동`}
                      onClick={() => scrollToThreadTarget(focusedThread)}
                    >
                      <span className="gb-inline-quote-pill">{focusedThread.quote}</span>
                    </button>
                  )}

                  <div className="gb-msg-text">{renderMentionText(rep.body)}</div>

                  {rep.attachedSources && rep.attachedSources.length > 0 && (
                    <div className="gb-source-chips">
                      {rep.attachedSources.map((src) => (
                        <span key={src} className="gb-source-chip" title={src}>
                          <Paperclip size={10} />
                          <span>{src}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {rep.draftText && (
                    <div className={cx("gb-draft-quote", rep.adopted && "is-adopted")}>
                      {rep.draftText}
                    </div>
                  )}

                  <FigmaActionCards
                    items={rep.evidence}
                    pagePath={focusedThread.pagePath}
                    adopted={Boolean(rep.adopted)}
                    keepRightPanel
                    thread={focusedThread}
                  />

                  {rep.draftText && (
                    <div className="gb-msg-actions-right">
                      <button
                        type="button"
                        className={cx("gb-resolve-btn", rep.adopted && "is-adopted")}
                        onClick={() =>
                          adoptDraftIntoEditor(focusedThread, rep.id, rep.draftText!, rep.adopted)
                        }
                      >
                        <CheckCircle2 size={14} strokeWidth={1.8} />
                        <span>{rep.adopted ? "채택됨" : "채택"}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {work && <ManagerWorkingRow work={work} threadId={focusedThread.id} variant="gitbook" />}
        </div>

        <GitBookReplyComposer
          value={zoomReplyText}
          onChange={setZoomReplyText}
          onSubmit={submitZoomReply}
          thread={focusedThread}
        />
      </div>
    );
  }

  const selectAndOpenThread = (t: CommentThread) => {
    selectCommentThread(t.id);
    if (t.pagePath && t.pagePath !== activePath) {
      openFile(t.pagePath, "current");
    }
    window.setTimeout(() => {
      if (t.targetKind === "block" || t.targetKind === "selection") {
        const view = activeEditor.api?.getEditorView();
        if (view) {
          const resolved = resolveThreadDocRange(view.state.doc, t);
          if (resolved) {
            view.dispatch({ selection: { anchor: resolved.from }, scrollIntoView: true });
          }
        }
      } else if (t.targetKind === "node" && t.nodeId) {
        const rowEl = document.querySelector<HTMLElement>(`.outline-view [data-node-id="${CSS.escape(t.nodeId)}"]`);
        rowEl?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      window.requestAnimationFrame(() => {
        const pinEl = document.querySelector<HTMLElement>(`[data-pin-thread="${t.id}"]`);
        if (pinEl) {
          const r = pinEl.getBoundingClientRect();
          openThreadPopover(t.id, { top: r.top, left: r.left, right: r.right, bottom: r.bottom });
          return;
        }
        const rightPanel = document.querySelector<HTMLElement>(".jenni-right-panel");
        const anchorRight = rightPanel ? rightPanel.getBoundingClientRect().left - 16 : window.innerWidth - 40;
        openThreadPopover(t.id, { top: 120, left: anchorRight - 28, right: anchorRight, bottom: 148 });
      });
    }, 80);
  };

  return (
    <div className="fg-panel">
      {/* GitBook-style scope tabs (All pages / This page) + filter menu */}
      <div className="fg-scope-bar">
        <div className="fg-scope-tabs" role="tablist" aria-label="코멘트 범위">
          <button
            type="button"
            role="tab"
            aria-selected={!onlyCurrentPage}
            className={cx("fg-scope-tab", !onlyCurrentPage && "is-active")}
            onClick={() => setOnlyCurrentPage(false)}
          >
            <span>All pages</span>
            <span className="fg-scope-count">{allCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={onlyCurrentPage}
            className={cx("fg-scope-tab", onlyCurrentPage && "is-active")}
            onClick={() => setOnlyCurrentPage(true)}
          >
            <span>This page</span>
            <span className="fg-scope-count">{thisPageCount}</span>
          </button>
        </div>

        <div className="fg-menu-anchor" ref={filterRef}>
          <button
            type="button"
            className={cx("fg-toolbar-icon", (filterOpen || showResolved || onlyMine) && "is-active")}
            title="Filter & sort"
            onClick={() => setFilterOpen((v) => !v)}
          >
            <ListFilter size={14} />
          </button>
          {filterOpen && (
            <div className="fg-dark-menu">
              <button type="button" onClick={() => setSortBy("date")}>
                <span className="fg-menu-check">{sortBy === "date" && <Check size={12} />}</span>
                <span>Sort by date</span>
              </button>
              <button type="button" onClick={() => setSortBy("replies")}>
                <span className="fg-menu-check">{sortBy === "replies" && <Check size={12} />}</span>
                <span>Sort by replies</span>
              </button>
              <div className="fg-menu-sep" />
              <button type="button" onClick={() => setShowResolved((v) => !v)}>
                <span className="fg-menu-check">{showResolved && <Check size={12} />}</span>
                <span>Show resolved comments</span>
              </button>
              <button type="button" onClick={() => setOnlyMine((v) => !v)}>
                <span className="fg-menu-check">{onlyMine && <Check size={12} />}</span>
                <span>Only your threads</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Compact search box */}
      <div className="fg-panel-toolbar">
        <div className="fg-search-box">
          <Search size={13} />
          <input
            type="text"
            placeholder="Search comments..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button type="button" className="fg-search-clear" onClick={() => setSearchQuery("")}>
              <X size={11} />
            </button>
          )}
        </div>
      </div>

      {/* Flat Figma comment list */}
      <div className="fg-thread-list">
        {visibleThreads.length === 0 ? (
          <div className="fg-empty">
            <MessageSquare size={22} />
            <div className="fg-empty-title">No comments</div>
            <div className="fg-empty-sub">
              {onlyCurrentPage && allCount > 0
                ? "이 페이지에는 코멘트가 없습니다."
                : "문서에서 텍스트를 드래그하거나 블록 우측 아이콘을 눌러 코멘트를 남겨보세요."}
            </div>
            {onlyCurrentPage && allCount > 0 && (
              <button
                type="button"
                className="fg-empty-switch-btn"
                onClick={() => setOnlyCurrentPage(false)}
              >
                전체 페이지 코멘트 보기 ({allCount})
              </button>
            )}
          </div>
        ) : (
          visibleThreads.map((t) => {
            const first = t.replies[0];
            if (!first) return null;
            const roles = uniqueRolesOf(t);
            const file = t.pagePath ? vault.getFileByPath(t.pagePath) : null;
            const isSelected = c.selectedThreadId === t.id;
            const replyCount = t.replies.length - 1;
            const work = c.workingByThread[t.id];

            return (
              <div
                key={t.id}
                data-comment-row={t.id}
                className={cx("fg-thread-row", isSelected && "is-selected", t.resolved && "is-resolved")}
                onClick={() => selectAndOpenThread(t)}
              >
                <div className="fg-thread-row-top">
                  <div className="fg-avatar-group">
                    {roles.map((role) => (
                      <FigmaAvatar key={role} role={role} />
                    ))}
                  </div>
                  <div className="fg-row-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="fg-icon-btn"
                      title="이 코멘트에 줌인해서 디벨롭"
                      onClick={() => {
                        scrollToThreadTarget(t);
                        zoomIntoThreadInSidebar(t.id);
                      }}
                    >
                      <Maximize2 size={13} />
                    </button>
                    <button
                      type="button"
                      className="fg-icon-btn"
                      title="Delete"
                      onClick={() => deleteCommentThread(t.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                    <button
                      type="button"
                      className={cx("fg-icon-btn", t.resolved && "is-resolved")}
                      title={t.resolved ? "Reopen" : "Resolve"}
                      onClick={() => toggleResolveThread(t.id)}
                    >
                      <CheckCircle2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="fg-thread-meta">
                  {t.pinNumber ? `#${t.pinNumber}` : "Comment"}
                  {file ? ` · ${file.basename}` : ""}
                </div>

                <div className="fg-thread-author-line">
                  <span className="fg-msg-author">{first.author}</span>
                  <span className="fg-msg-time">{formatRelativeTime(first.createdAt)}</span>
                </div>

                <div className="fg-thread-preview">{first.body}</div>

                {work ? (
                  <div className="fg-row-working">
                    <span className="fg-working-dot" />
                    <span>
                      {work.author} · {work.step}
                    </span>
                  </div>
                ) : (
                  replyCount > 0 && (
                    <div className="fg-thread-replies-link">
                      {replyCount} {replyCount === 1 ? "reply" : "replies"}
                    </div>
                  )
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
