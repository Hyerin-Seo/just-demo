import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowUp,
  AtSign,
  Check,
  CheckCircle2,
  ChevronLeft,
  ListFilter,
  Loader2,
  Maximize2,
  MessageSquare,
  PanelRight,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { EditorView } from "@codemirror/view";
import { setCommentHighlights, type CommentHighlightRange } from "@just-demo/editor";
import { cx } from "@just-demo/ui";
import { activeEditor, layout, openFile, settings, useStore, vault } from "../app/store";
import { jenniUi } from "./store";
import {
  addCommentReply,
  cancelManagerWork,
  closeCommentPopover,
  closeFocusedThread,
  commentsStore,
  createCommentThread,
  deleteCommentThread,
  formatRelativeTime,
  openFocusedThread,
  openNewCommentPopover,
  openThreadPopover,
  selectCommentThread,
  toggleResolveThread,
  type AnchorRect,
  type CommentAuthorRole,
  type CommentEvidenceItem,
  type CommentThread,
  type ManagerWorkState,
} from "./comments-store";

const MANAGER_MENTIONS: Array<{ role: CommentAuthorRole; name: string; desc: string }> = [
  { role: "research", name: "리서치 매니저", desc: "학술 · 웹 최신 근거 탐색" },
  { role: "reference", name: "레퍼런스 매니저", desc: "참고문헌 검증 · 논리 조합" },
  { role: "resource", name: "리소스 매니저", desc: "볼트 노트 · 자료 연결" },
];

function clampPopoverPos(rect: AnchorRect, width = 328, height = 300) {
  const rightPanel = document.querySelector<HTMLElement>(".jenni-right-panel");
  const rightLimit = rightPanel ? rightPanel.getBoundingClientRect().left - 12 : window.innerWidth - 16;
  const vh = window.innerHeight;

  let left = rect.right + 12;
  if (left + width > rightLimit) {
    left = rect.left - width - 12;
  }
  left = Math.max(16, Math.min(rightLimit - width, left));
  const top = Math.max(52, Math.min(vh - height - 16, rect.top - 4));
  return { top, left };
}

/** Figma-style solid circular initial avatar — role is distinguished purely by color & initial */
function FigmaAvatar({
  role = "user",
  size = "md",
  title,
}: {
  role?: CommentAuthorRole;
  size?: "sm" | "md";
  title?: string;
}) {
  const initial = role === "research" ? "R" : role === "reference" ? "F" : role === "resource" ? "S" : "Y";
  const label =
    title ??
    (role === "research"
      ? "리서치 매니저"
      : role === "reference"
        ? "레퍼런스 매니저"
        : role === "resource"
          ? "리소스 매니저"
          : "You");
  return (
    <span className={cx("fg-avatar", `mod-${role}`, `is-${size}`)} title={label} aria-hidden="true">
      {initial}
    </span>
  );
}

/** Highlight `@리서치 매니저` etc. in Figma Blue inside rendered comment messages */
function renderMentionText(text: string) {
  const parts = text.split(/(@(?:리서치|레퍼런스|리소스)\s*매니저|@\S+)/g);
  return parts.map((part, i) =>
    part.startsWith("@") ? (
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

/** Minimal Figma-AI-style action/evidence pill inside a reply */
function FigmaActionCards({ items }: { items?: CommentEvidenceItem[] }) {
  if (!items || items.length === 0) return null;
  return (
    <div className="fg-action-cards">
      {items.map((ev, i) => (
        <div key={i} className="fg-action-card" title={ev.excerpt}>
          <span className="fg-action-check">
            <Check size={11} strokeWidth={3} />
          </span>
          <span className="fg-action-text">{ev.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Live AI Manager working indicator inside a thread */
function ManagerWorkingRow({ work, threadId }: { work: ManagerWorkState; threadId: string }) {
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

/** Reusable Figma-style Reply / Comment input with `@` Manager Mention autocomplete */
function MentionReplyInput({
  value,
  onChange,
  onSubmit,
  placeholder,
  autoFocus = false,
  multiline = false,
}: {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  placeholder: string;
  autoFocus?: boolean;
  multiline?: boolean;
}) {
  const [mentionIdx, setMentionIdx] = useState(0);
  const [forceMention, setForceMention] = useState(false);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);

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
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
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
      onSubmit();
    }
  };

  return (
    <div className="fg-mention-input-wrap">
      {mentionOpen && filteredManagers.length > 0 && (
        <div className="fg-mention-menu" role="listbox" aria-label="AI 매니저 멘션">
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

      <div className={cx("fg-reply-pill", multiline && "is-multiline")}>
        {multiline ? (
          <textarea
            ref={inputRef as React.RefObject<HTMLTextAreaElement>}
            rows={2}
            autoFocus={autoFocus}
            placeholder={placeholder}
            value={value}
            onChange={(e) => {
              setForceMention(false);
              onChange(e.target.value);
            }}
            onKeyDown={handleKeyDown}
          />
        ) : (
          <input
            ref={inputRef as React.RefObject<HTMLInputElement>}
            type="text"
            autoFocus={autoFocus}
            placeholder={placeholder}
            value={value}
            onChange={(e) => {
              setForceMention(false);
              onChange(e.target.value);
            }}
            onKeyDown={handleKeyDown}
          />
        )}
        <button
          type="button"
          className={cx("fg-mention-trigger", mentionOpen && "is-active")}
          title="AI 매니저 호출 (@)"
          onMouseDown={(e) => {
            e.preventDefault();
            setForceMention((v) => !v);
            inputRef.current?.focus();
          }}
        >
          <AtSign size={13} />
        </button>
        <button
          type="button"
          className={cx("fg-send-circle", value.trim() && "is-ready")}
          disabled={!value.trim()}
          aria-label="Send"
          onClick={onSubmit}
        >
          <ArrowUp size={13} strokeWidth={2.5} />
        </button>
      </div>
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
    const compute = () => {
      const shell = shellRef.current;
      const view = getPaneView();
      if (!shell || !view || pageThreads.length === 0) {
        setPins([]);
        return;
      }
      const mainEl = shell.querySelector<HTMLElement>(".jenni-md-main");
      if (!mainEl) return;
      const mainRect = mainEl.getBoundingClientRect();
      const contentRect = view.contentDOM.getBoundingClientRect();
      const rightOffset = Math.max(12, mainRect.right - contentRect.right - 56);
      const next: Array<{ thread: CommentThread; top: number; right: number }> = [];
      const doc = view.state.doc;

      for (const t of pageThreads) {
        const resolved = resolveThreadDocRange(doc, t);
        const pos = resolved ? resolved.from : null;
        if (pos === null) continue;
        const lb = view.lineBlockAt(pos);
        const docTop = view.documentTop + lb.top;
        const top = docTop - mainRect.top - 2;
        if (top < -12 || top > mainRect.height - 16) continue;
        next.push({ thread: t, top, right: rightOffset });
      }
      setPins(next);
    };

    compute();
    const shell = shellRef.current;
    // Capture scroll from any inner scroller (.view-scroller, .cm-scroller, etc.)
    shell?.addEventListener("scroll", compute, true);
    window.addEventListener("resize", compute);
    const id = window.setInterval(compute, 400);
    return () => {
      shell?.removeEventListener("scroll", compute, true);
      window.removeEventListener("resize", compute);
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageThreads, shellRef]);

  if (pins.length === 0) return null;

  return (
    <div className="gb-margin-badges-layer" aria-hidden={false}>
      {pins.map(({ thread, top, right }) => {
        const isActive =
          c.selectedThreadId === thread.id ||
          c.activePopover?.threadId === thread.id ||
          c.focusedThreadId === thread.id;
        const working = c.workingByThread[thread.id];
        const roles = uniqueRolesOf(thread).slice(0, 2);
        return (
          <button
            key={thread.id}
            type="button"
            data-pin-thread={thread.id}
            className={cx(
              "fg-canvas-pin",
              roles.length > 1 && "is-multi",
              isActive && "is-active",
              working && "is-working",
            )}
            style={{ top: Math.round(top), right: Math.round(right) }}
            title={
              working
                ? `${working.author}: ${working.step}`
                : `#${thread.pinNumber ?? ""} · ${thread.replies[0]?.author ?? "Comment"} (${thread.replies.length})`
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
            {roles.map((role) => (
              <FigmaAvatar key={role} role={role} size="sm" />
            ))}
          </button>
        );
      })}
    </div>
  );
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
      const pagePath = d.pagePath || layout.getActiveTab()?.view.path || "";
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

  // Sync liveAnchor whenever activePopover changes
  useEffect(() => {
    setLiveAnchor(c.activePopover?.rect ?? null);
  }, [c.activePopover]);

  // Track document scroll & resize so the floating Comment popover stays anchored to its pin (not stuck on screen)
  useEffect(() => {
    if (!c.activePopover && !c.draft) return;
    const threadId = c.activePopover?.threadId ?? null;

    const syncPos = (e?: Event) => {
      // Ignore scrolling inside the popover's own message list
      if (e?.target instanceof Node && popoverRef.current?.contains(e.target)) return;

      if (c.draft) {
        // Close draft popover if the editor itself scrolls away
        if (e?.type === "scroll") closeCommentPopover();
        return;
      }

      if (!threadId) return;
      const pinEl = document.querySelector<HTMLElement>(`[data-pin-thread="${threadId}"]`);
      if (!pinEl) {
        // Pin scrolled off-screen — close the floating popover cleanly
        closeCommentPopover();
        return;
      }
      const r = pinEl.getBoundingClientRect();
      const scroller = pinEl.closest(".jenni-md-main")?.getBoundingClientRect();
      if (scroller && (r.bottom < scroller.top + 8 || r.top > scroller.bottom - 8)) {
        closeCommentPopover();
        return;
      }
      setLiveAnchor({ top: r.top, left: r.left, right: r.right, bottom: r.bottom });
    };

    document.addEventListener("scroll", syncPos, true);
    window.addEventListener("resize", syncPos);
    return () => {
      document.removeEventListener("scroll", syncPos, true);
      window.removeEventListener("resize", syncPos);
    };
  }, [c.activePopover, c.draft]);

  useEffect(() => {
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = bodyScrollRef.current.scrollHeight;
    }
  }, [activeThread?.replies.length, activeThread ? c.workingByThread[activeThread.id]?.step : undefined]);

  // Close popover on outside click / Escape
  useEffect(() => {
    if (!c.draft && !c.activePopover) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (popoverRef.current?.contains(t)) return;
      if (t.closest(".fg-canvas-pin, .cm-block-comment-trigger, .cm-comment-highlight, .fg-thread-row")) return;
      closeCommentPopover();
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

  /* ----- Floating Draft Popover ----- */
  if (c.draft) {
    const pos = clampPopoverPos(c.draft.rect, 324, 120);
    const submitDraft = () => {
      if (!draftText.trim() || !c.draft) return;
      const created = createCommentThread(
        {
          pagePath: c.draft.pagePath,
          targetKind: c.draft.targetKind,
          lineFrom: c.draft.lineFrom,
          lineTo: c.draft.lineTo,
          from: c.draft.from,
          to: c.draft.to,
          nodeId: c.draft.nodeId,
          quote: c.draft.quote,
        },
        draftText,
      );
      setDraftText("");
      if (created) {
        openThreadPopover(created.id, c.draft.rect);
      }
    };

    return (
      <div ref={popoverRef} className="fg-popover mod-draft" style={{ top: pos.top, left: pos.left }}>
        <div className="fg-reply-bar">
          <FigmaAvatar role="user" />
          <MentionReplyInput
            value={draftText}
            onChange={setDraftText}
            onSubmit={submitDraft}
            placeholder="Add a comment (@로 매니저 호출)"
            autoFocus
          />
        </div>
      </div>
    );
  }

  /* ----- Floating Small Thread Popover ----- */
  if (c.activePopover && activeThread) {
    const pos = clampPopoverPos(liveAnchor ?? c.activePopover.rect, 332, 360);
    const work = c.workingByThread[activeThread.id];
    const hasManager = activeThread.replies.some((r) => r.authorRole && r.authorRole !== "user");

    const submitReply = () => {
      if (!replyText.trim()) return;
      addCommentReply(activeThread.id, replyText, hasManager);
      setReplyText("");
    };

    return (
      <div ref={popoverRef} className="fg-popover" style={{ top: pos.top, left: pos.left }}>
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
              onClick={() => revealCommentsSidebarForThread(activeThread.id)}
            >
              <PanelRight size={14} />
            </button>
            <button
              type="button"
              className="fg-icon-btn"
              title="사이드바에서 집중 보기 (줌인)"
              onClick={() => zoomIntoThreadInSidebar(activeThread.id)}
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

        <div className="fg-popover-body" ref={bodyScrollRef}>
          {activeThread.replies.map((rep) => (
            <div key={rep.id} className="fg-msg">
              <FigmaAvatar role={rep.authorRole} />
              <div className="fg-msg-col">
                <div className="fg-msg-head">
                  <span className="fg-msg-author">{rep.author}</span>
                  <span className="fg-msg-time">{formatRelativeTime(rep.createdAt)}</span>
                </div>
                <div className="fg-msg-text">{renderMentionText(rep.body)}</div>
                <FigmaActionCards items={rep.evidence} />
              </div>
            </div>
          ))}
          {work && <ManagerWorkingRow work={work} threadId={activeThread.id} />}
        </div>

        <div className="fg-popover-foot">
          <div className="fg-reply-bar">
            <FigmaAvatar role="user" />
            <MentionReplyInput
              value={replyText}
              onChange={setReplyText}
              onSubmit={submitReply}
              placeholder="Reply (@로 매니저 호출)"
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
  const layoutState = useSyncExternalStore(layout.subscribe, layout.getState);
  void layoutState;

  const activePath = layout.getActiveTab()?.view.path ?? "";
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

  /* ----- Zoomed-in Single Thread View inside Right Sidebar ----- */
  if (focusedThread) {
    const file = focusedThread.pagePath ? vault.getFileByPath(focusedThread.pagePath) : null;
    const work = c.workingByThread[focusedThread.id];
    const hasManager = focusedThread.replies.some((r) => r.authorRole && r.authorRole !== "user");

    const submitZoomReply = () => {
      if (!zoomReplyText.trim()) return;
      addCommentReply(focusedThread.id, zoomReplyText, hasManager);
      setZoomReplyText("");
    };

    return (
      <div className="fg-panel is-zoomed">
        <div className="fg-zoom-head">
          <button
            type="button"
            className="fg-zoom-back"
            title="전체 코멘트 목록으로 돌아가기"
            onClick={closeFocusedThread}
          >
            <ChevronLeft size={15} />
            <span className="fg-focus-pin">#{focusedThread.pinNumber ?? 1}</span>
            <span className="fg-zoom-doc">{file?.basename ?? "Comments"}</span>
          </button>
          <div className="fg-popover-head-actions">
            <button
              type="button"
              className="fg-icon-btn"
              title="Delete"
              onClick={() => deleteCommentThread(focusedThread.id)}
            >
              <Trash2 size={14} />
            </button>
            <button
              type="button"
              className={cx("fg-icon-btn", focusedThread.resolved && "is-resolved")}
              title={focusedThread.resolved ? "다시 열기" : "Resolve"}
              onClick={() => toggleResolveThread(focusedThread.id)}
            >
              <CheckCircle2 size={15} />
            </button>
          </div>
        </div>

        {focusedThread.quote && (
          <button
            type="button"
            className="fg-focus-quote-banner is-clickable"
            title="클릭해 본문 해당 위치로 이동"
            onClick={() => scrollToThreadTarget(focusedThread)}
          >
            <div className="fg-focus-quote-text">{focusedThread.quote}</div>
          </button>
        )}

        <div className="fg-focus-body" ref={zoomScrollRef}>
          {focusedThread.replies.map((rep) => (
            <div key={rep.id} className="fg-msg">
              <FigmaAvatar role={rep.authorRole} />
              <div className="fg-msg-col">
                <div className="fg-msg-head">
                  <span className="fg-msg-author">{rep.author}</span>
                  <span className="fg-msg-time">{formatRelativeTime(rep.createdAt)}</span>
                </div>
                <div className="fg-msg-text">{renderMentionText(rep.body)}</div>
                <FigmaActionCards items={rep.evidence} />
              </div>
            </div>
          ))}
          {work && <ManagerWorkingRow work={work} threadId={focusedThread.id} />}
        </div>

        <div className="fg-focus-foot">
          <div className="fg-quick-mentions">
            {MANAGER_MENTIONS.map((m) => (
              <button
                key={m.role}
                type="button"
                className="fg-quick-mention-chip"
                onClick={() =>
                  setZoomReplyText((v) => `${v}${v && !v.endsWith(" ") ? " " : ""}@${m.name} `)
                }
              >
                <FigmaAvatar role={m.role} size="sm" />
                <span>@{m.name}</span>
              </button>
            ))}
          </div>
          <div className="fg-reply-bar">
            <FigmaAvatar role="user" />
            <MentionReplyInput
              value={zoomReplyText}
              onChange={setZoomReplyText}
              onSubmit={submitZoomReply}
              placeholder="Reply (@로 매니저 호출)"
              autoFocus
              multiline
            />
          </div>
        </div>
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
