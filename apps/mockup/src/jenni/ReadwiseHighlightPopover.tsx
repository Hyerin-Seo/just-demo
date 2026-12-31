import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen,
  Copy,
  FileText,
  HelpCircle,
  Lightbulb,
  Link2,
  Loader2,
  MessageCircle,
  MessageSquarePlus,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { createStore, openFile, useStore } from "../app/store";
import {
  addPdfHighlightMark,
  ensureHighlightClassified,
  findRelatedItems,
  pdfHighlightStore,
  removePdfHighlightMark,
  runGhostreaderOnHighlight,
  toggleHighlightFavorite,
  updateHighlightNote,
  updatePdfHighlightColor,
  type GhostreaderAction,
  type PdfHighlightColor,
  type PdfHighlightMark,
} from "./doc-library-store";

export const READWISE_COLORS: Array<{ id: PdfHighlightColor; label: string }> = [
  { id: "yellow", label: "노란 형광펜" },
  { id: "green", label: "초록 형광펜" },
  { id: "blue", label: "파란 형광펜" },
  { id: "pink", label: "분홍 형광펜" },
];

export interface ReadwiseHighlightPopoverProps {
  markId: string;
  top: number;
  left: number;
  initialTab?: "none" | "note" | "related" | "ai";
  onClose: () => void;
  onQuoteToChat: (mark: PdfHighlightMark) => void;
  onComment?: (mark: PdfHighlightMark, rect: { top: number; left: number }) => void;
}

export interface MyMindCaptureDraft {
  pdfPath: string;
  page: number;
  title: string;
  excerpt: string;
  mediaKind: PdfHighlightMark["mediaKind"];
  top: number;
  left: number;
}

export const activeHighlightPopoverStore = createStore<{
  draft: MyMindCaptureDraft | null;
}>({
  draft: null,
});

export function closeHighlightPopover() {
  activeHighlightPopoverStore.set({ draft: null });
}

export interface CaptureHighlightOptions {
  pdfPath: string;
  page?: number;
  title?: string;
  excerpt: string;
  mediaKind?: PdfHighlightMark["mediaKind"];
  anchorRect?: { top: number; left: number; bottom?: number; right?: number; width?: number; height?: number } | null;
  noticeText?: string;
}

/**
 * Resolve a trustworthy viewport coordinate for the capture popover.
 * Ignores hidden/detached 0x0 DOM rects (e.g. inactive tab nodes) so the popover
 * never jumps to the top-left corner of the window.
 */
function resolveAnchorPosition(
  rect?: { top: number; left: number; bottom?: number; right?: number; width?: number; height?: number } | null,
): { top: number; left: number } {
  const popW = 316;
  const popH = 210;
  const valid =
    rect &&
    ((rect.width ?? 0) > 0 || (rect.height ?? 0) > 0 || rect.top > 24 || rect.left > 24);

  if (valid && rect) {
    const below = (rect.bottom ?? rect.top + 28) + 8;
    const fitsBelow = below + popH <= window.innerHeight - 16;
    const rawTop = fitsBelow ? below : Math.max(16, rect.top - popH - 10);
    const rawLeft = rect.left;
    return {
      top: Math.min(window.innerHeight - popH - 12, Math.max(16, Math.round(rawTop))),
      left: Math.min(window.innerWidth - popW - 12, Math.max(16, Math.round(rawLeft))),
    };
  }

  // Fallback: center horizontally in the active workspace root
  const root = document.querySelector<HTMLElement>(".workspace-split.mod-root");
  const rr = root?.getBoundingClientRect();
  const centerX = rr ? rr.left + rr.width / 2 - popW / 2 : window.innerWidth / 2 - popW / 2;
  const centerY = rr ? rr.top + Math.min(220, rr.height * 0.35) : 180;
  return {
    top: Math.min(window.innerHeight - popH - 12, Math.max(16, Math.round(centerY))),
    left: Math.min(window.innerWidth - popW - 12, Math.max(16, Math.round(centerX))),
  };
}

/**
 * Draft highlight capture popover (shared across `.md` and `.outline`):
 * nothing is saved until the user confirms (`저장` / Enter).
 * Esc or clicking outside cancels cleanly.
 */
export function captureHighlightAndOpenPopover(opts: CaptureHighlightOptions): void {
  const cleanExcerpt = opts.excerpt.trim();
  const fallbackTitle = cleanExcerpt.slice(0, 64) + (cleanExcerpt.length > 64 ? "…" : "");
  const pos = resolveAnchorPosition(opts.anchorRect);

  activeHighlightPopoverStore.set({
    draft: {
      pdfPath: opts.pdfPath || "현재 문서.md",
      page: opts.page ?? 1,
      mediaKind: opts.mediaKind ?? "doc",
      title: opts.title?.trim() || fallbackTitle || "하이라이트",
      excerpt: cleanExcerpt || opts.title?.trim() || "하이라이트",
      top: pos.top,
      left: pos.left,
    },
  });
}

function parseMindInput(raw: string): { note: string; tags: string[] } {
  const tags: string[] = [];
  const seen = new Set<string>();
  const cleaned = raw
    .replace(/#([^\s#.,!?;:()[\]{}]+)/g, (_m, tag: string) => {
      const t = tag.trim();
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        tags.push(t);
      }
      return "";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { note: cleaned, tags };
}

function MyMindCapturePopover({
  draft,
  onClose,
}: {
  draft: MyMindCaptureDraft;
  onClose: () => void;
}) {
  const [color, setColor] = useState<PdfHighlightColor>("yellow");
  const [memoInput, setMemoInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [draft]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const parsed = useMemo(() => parseMindInput(memoInput), [memoInput]);

  const commitSave = (chosenColor: PdfHighlightColor = color) => {
    const { note, tags } = parseMindInput(memoInput);
    addPdfHighlightMark({
      pdfPath: draft.pdfPath,
      page: draft.page,
      rects: [],
      mediaKind: draft.mediaKind,
      title: draft.title,
      excerpt: draft.excerpt,
      color: chosenColor,
      note: note || undefined,
      tags,
    });
    onClose();
    notice("수집함에 저장했습니다 — AI가 자동 분류·연결합니다");
  };

  return createPortal(
    <div
      className="arena-cap-wrap rw-hl-pop-wrap"
      style={{ top: draft.top, left: draft.left }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="arena-cap-card">
        <div className="arena-cap-head">
          <span className="arena-cap-title">하이라이트</span>
          <div className="arena-cap-head-right">
            <div className="arena-cap-dots" role="radiogroup" aria-label="색상 선택">
              {READWISE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={cx("arena-cap-dot", `mod-${c.id}`, color === c.id && "is-active")}
                  title={`${c.label} (더블클릭: 바로 저장)`}
                  onClick={() => setColor(c.id)}
                  onDoubleClick={() => commitSave(c.id)}
                />
              ))}
            </div>
            <button type="button" className="arena-cap-close" title="닫기 (Esc)" onClick={onClose}>
              <X size={13} />
            </button>
          </div>
        </div>

        <div className={cx("arena-cap-quote", `mod-${color}`)}>
          {draft.excerpt}
        </div>

        <input
          ref={inputRef}
          type="text"
          className="arena-cap-input"
          placeholder="메모 또는 #태그 (선택 · Enter로 저장)"
          value={memoInput}
          onChange={(e) => setMemoInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              commitSave();
            }
          }}
        />

        {parsed.tags.length > 0 && (
          <div className="arena-cap-tags">
            {parsed.tags.map((t) => (
              <span key={t} className="arena-cap-tag">
                #{t}
              </span>
            ))}
          </div>
        )}

        <div className="arena-cap-foot">
          <button type="button" className="arena-cap-cancel" onClick={onClose}>
            취소
          </button>
          <button type="button" className="arena-cap-save" onClick={() => commitSave()}>
            저장
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Single global host mounted in `App.tsx` (mirrors `CommentPopoverHost`). */
export function HighlightPopoverHost() {
  const draft = useStore(activeHighlightPopoverStore, (s) => s.draft);

  useEffect(() => {
    if (!draft) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest(".mymind-cap-wrap, .rw-hl-pop-wrap, .pdf-hl-pill, .jenni-selection-bar, .outline-menu-pop")) return;
      closeHighlightPopover();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [draft]);

  if (!draft) return null;

  return <MyMindCapturePopover draft={draft} onClose={closeHighlightPopover} />;
}

export function ReadwiseHighlightPopover({
  markId,
  top,
  left,
  initialTab = "none",
  onClose,
  onQuoteToChat,
  onComment,
}: ReadwiseHighlightPopoverProps) {
  const hlState = useStore(pdfHighlightStore);
  const rawMark = hlState.marks.find((m) => m.id === markId) ?? null;
  const mark = useMemo(() => (rawMark ? ensureHighlightClassified(rawMark) : null), [rawMark]);

  const related = useMemo(
    () => (mark ? findRelatedItems(mark, hlState.marks) : []),
    [mark, hlState.marks],
  );

  const [subPanel, setSubPanel] = useState<"none" | "note" | "related" | "ai">(initialTab);
  const [noteDraft, setNoteDraft] = useState(mark?.note ?? "");
  const popRef = useRef<HTMLDivElement>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setNoteDraft(mark?.note ?? "");
  }, [mark?.id, mark?.note]);

  useEffect(() => {
    if (subPanel === "note") {
      window.requestAnimationFrame(() => noteInputRef.current?.focus());
    }
  }, [subPanel]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "n") {
        e.preventDefault();
        setSubPanel((cur) => (cur === "note" ? "none" : "note"));
      } else if (k === "r") {
        e.preventDefault();
        setSubPanel((cur) => (cur === "related" ? "none" : "related"));
      } else if (k === "f" && mark) {
        e.preventDefault();
        toggleHighlightFavorite(mark.id);
      } else if ((e.key === "Delete" || e.key === "Backspace") && mark) {
        e.preventDefault();
        removePdfHighlightMark(mark.id);
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mark, onClose]);

  if (!mark) return null;

  const popHeight = subPanel === "none" ? 196 : 376;
  const clampedLeft = Math.min(window.innerWidth - 364, Math.max(12, left));
  const clampedTop = Math.min(window.innerHeight - popHeight - 16, Math.max(12, top));

  const commitNote = () => {
    updateHighlightNote(mark.id, noteDraft);
  };

  const triggerAi = (action: GhostreaderAction, label: string) => {
    runGhostreaderOnHighlight(mark.id, action);
    setSubPanel("none");
    notice(`Fabric AI: ${label}을(를) 하이라이트에 추가했습니다.`);
  };

  return createPortal(
    <div
      ref={popRef}
      className="arena-cap-wrap rw-hl-pop-wrap pdf-hl-pill-host"
      style={{ top: clampedTop, left: clampedLeft }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="arena-cap-card">
        <div className="arena-cap-head">
          <span className="arena-cap-title">
            하이라이트
            {mark.aiSpace && (
              <span className="arena-cap-space">
                {mark.aiOrganizing ? " · 분류 중" : ` · ${mark.aiSpace}`}
              </span>
            )}
          </span>
          <div className="arena-cap-head-right">
            <div className="arena-cap-dots" role="radiogroup" aria-label="색상 선택">
              {READWISE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={cx("arena-cap-dot", `mod-${c.id}`, (mark.color ?? "yellow") === c.id && "is-active")}
                  title={c.label}
                  onClick={() => updatePdfHighlightColor(mark.id, c.id)}
                />
              ))}
            </div>
            <button type="button" className="arena-cap-close" title="닫기 (Esc)" onClick={onClose}>
              <X size={13} />
            </button>
          </div>
        </div>

        <div className={cx("arena-cap-quote", `mod-${mark.color ?? "yellow"}`)}>
          {mark.excerpt}
        </div>

        <input
          ref={noteInputRef as unknown as React.RefObject<HTMLInputElement>}
          type="text"
          className="arena-cap-input"
          placeholder="메모 남기기 (Enter로 저장)"
          value={noteDraft}
          onChange={(e) => setNoteDraft(e.target.value)}
          onBlur={commitNote}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              commitNote();
              notice("메모를 저장했습니다.");
            }
          }}
        />

        <div className="arena-cap-toolbar">
          <div className="arena-cap-tools-left">
            <button
              type="button"
              className={cx("arena-tool-btn", subPanel === "related" && "is-active")}
              title="연결된 자료 보기 (R)"
              onClick={() => setSubPanel((cur) => (cur === "related" ? "none" : "related"))}
            >
              <Link2 size={12} />
              <span>연결{related.length > 0 ? ` ${related.length}` : ""}</span>
            </button>
            <button
              type="button"
              className={cx("arena-tool-btn", subPanel === "ai" && "is-active")}
              title="AI 요약 · 설명 · 질문"
              onClick={() => setSubPanel((cur) => (cur === "ai" ? "none" : "ai"))}
            >
              <Sparkles size={12} />
              <span>AI</span>
            </button>
            {onComment && (
              <button
                type="button"
                className="arena-tool-ico"
                title="코멘트 남기기"
                onClick={() => onComment(mark, { top: clampedTop, left: clampedLeft })}
              >
                <MessageSquarePlus size={12} />
              </button>
            )}
            <button
              type="button"
              className={cx("arena-tool-ico", mark.favorited && "is-fav")}
              title="즐겨찾기 (F)"
              onClick={() => toggleHighlightFavorite(mark.id)}
            >
              <Star size={12} fill={mark.favorited ? "currentColor" : "none"} />
            </button>
            <button
              type="button"
              className="arena-tool-ico"
              title="복사"
              onClick={() => {
                const out = mark.note ? `> ${mark.excerpt}\n- ${mark.note}` : mark.excerpt;
                navigator.clipboard?.writeText(out).catch(() => {});
                notice("하이라이트를 복사했습니다.");
              }}
            >
              <Copy size={12} />
            </button>
          </div>
          <div className="arena-cap-tools-right">
            <button
              type="button"
              className="arena-cap-secondary"
              onClick={() => {
                commitNote();
                onQuoteToChat(mark);
                onClose();
              }}
            >
              AI Chat →
            </button>
            <button
              type="button"
              className="arena-cap-save"
              onClick={() => {
                commitNote();
                onClose();
                notice("하이라이트를 저장했습니다.");
              }}
            >
              저장
            </button>
          </div>
        </div>

        {/* Connections Drawer (R) */}
        {subPanel === "related" && (
          <div className="arena-cap-drawer">
            {related.length === 0 ? (
              <div className="arena-cap-drawer-empty">연결된 관련 자료가 없습니다.</div>
            ) : (
              <div className="arena-conn-list">
                {related.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    className="arena-conn-row"
                    onClick={() => {
                      if (rel.path && !rel.path.startsWith("http")) {
                        openFile(rel.path, "split");
                      } else if (rel.path?.startsWith("http")) {
                        window.open(rel.path, "_blank", "noopener,noreferrer");
                      }
                      onClose();
                    }}
                  >
                    <span className="arena-conn-title">{rel.title}</span>
                    <span className="arena-conn-space">{rel.kind === "file" ? "문서" : "클립"}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* AI Actions Drawer */}
        {subPanel === "ai" && (
          <div className="arena-cap-drawer">
            <button type="button" className="arena-ai-row" onClick={() => triggerAi("summarize", "핵심 요약")}>
              <Sparkles size={12} />
              <span>한 줄 핵심 요약</span>
            </button>
            <button type="button" className="arena-ai-row" onClick={() => triggerAi("explain", "맥락·쉬운 설명")}>
              <Lightbulb size={12} />
              <span>맥락·쉬운 설명 추가</span>
            </button>
            <button type="button" className="arena-ai-row" onClick={() => triggerAi("qa", "핵심 질문 카드")}>
              <HelpCircle size={12} />
              <span>Q&A 질문 만들기</span>
            </button>
            <button type="button" className="arena-ai-row" onClick={() => triggerAi("define", "용어·개념 정리")}>
              <BookOpen size={12} />
              <span>핵심 개념 정의</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
