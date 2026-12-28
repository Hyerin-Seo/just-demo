import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquarePlus, NotebookPen, ShieldCheck } from "lucide-react";
import { generateNodeId, type OutlineNode } from "@vibe/outliner/core";
import { cx, notice } from "@just-demo/ui";
import { settings, useStore, vault } from "../app/store";
import { readOutlineText, writeOutlineText } from "../outline/outline-document";
import { DUMMY_CITATIONS } from "./dummy-data";
import { InlineNotePopover } from "./InlineNotePopover";
import { buildSlotDraft } from "./SlotMemoOverlay";
import {
  appendSlotRevision,
  resolveSlotMemo,
  saveSlotMemo,
  slotMemoStore,
  stripInlineRefTokens,
  updateSlotMemoFields,
  type InlinePromptRef,
  type SlotMemoRecord,
} from "./slot-memo-store";
import { addChatContextChip, jenniUi, openCitationPopover } from "./store";
import {
  commentsStore,
  openNewCommentPopover,
  openThreadPopover,
  type CommentAuthorRole,
  type CommentThread,
} from "./comments-store";
import type { CitationItem } from "./types";
import { keepIfSame, markRows, useTabVisible } from "./useTracking";

const CITATION_RE = /\(([^()]{2,60}?,\s*\d{4}(?:\s*,\s*p\.?\s*\d+)?)\)/g;

function uniqueRolesOf(t: CommentThread): CommentAuthorRole[] {
  const seen: CommentAuthorRole[] = [];
  for (const r of t.replies) {
    const role = r.authorRole ?? "user";
    if (!seen.includes(role)) seen.push(role);
  }
  return seen.length > 0 ? seen : ["user"];
}

function resolveCitationFromInline(rawMatch: string): CitationItem {
  const norm = rawMatch.trim().toLowerCase();
  const matched = Object.values(DUMMY_CITATIONS).find(
    (c) =>
      c.inlineLabel.toLowerCase() === norm ||
      norm.includes(c.inlineLabel.replace(/[()]/g, "").toLowerCase()),
  );
  if (matched) return matched;

  const inner = rawMatch.replace(/^\(|\)$/g, "").trim();
  const yearMatch = inner.match(/\b(19|20)\d{2}\b/);
  const year = yearMatch ? Number(yearMatch[0]) : 2026;
  const author = inner.split(",")[0]?.trim() || inner;
  return {
    id: `ol-cit-${inner.slice(0, 20)}-${year}`,
    inlineLabel: rawMatch,
    narrativeLabel: `${author} (${year})`,
    title: `${author} — 관련 참고 문헌 및 근거 자료`,
    authors: author,
    venue: "참고 문헌 · 아웃라인 인용",
    year,
    type: "논문",
    openAccess: true,
    abstract: `${rawMatch} 인용 근거입니다. 원문 열기를 눌러 오른쪽 분할 탭에서 발췌 문단과 AI 요약을 확인할 수 있습니다.`,
    citedQuote: `${author} (${year})의 핵심 논지와 검증 근거를 본문 및 아웃라인 노드에 연결했습니다.`,
    citedPage: 2,
  };
}

function getBulletText(rowEl: HTMLElement): string {
  const textEl = rowEl.querySelector<HTMLElement>("[data-row-text]") ?? rowEl;
  return (textEl.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 140);
}

/**
 * Brings full Markdown-editor parity to `.outline` tabs:
 * 1. Hover right-edge `💬+` comment button per bullet + Figma teardrop avatar pins + warm highlight
 * 2. Floating text-selection bar (`AI 편집 | 댓글 | 검토 | N단어`)
 * 3. Direct click on inline citations `(저자, 2026)` to open the Jenni AI Citation Detail Popover
 */
export function OutlineInteractiveLayer({
  path,
  shellRef,
}: {
  path: string;
  shellRef: React.RefObject<HTMLDivElement | null>;
}) {
  const c = useStore(commentsStore);
  const sMemos = useStore(slotMemoStore);
  const [hoveredRow, setHoveredRow] = useState<{
    nodeId: string;
    quote: string;
    top: number;
    right: number;
  } | null>(null);
  const hoveredRowElRef = useRef<HTMLElement | null>(null);
  const hoveredRightRef = useRef<number>(0);
  const tabVisible = useTabVisible();
  const [pins, setPins] = useState<Array<{ thread: CommentThread; top: number; right: number }>>([]);
  const [noteBadges, setNoteBadges] = useState<
    Array<{ slot: SlotMemoRecord; num: number; nodeId: string; top: number; right: number }>
  >([]);
  const [notePop, setNotePop] = useState<{
    nodeId: string;
    quote: string;
    slotId: string | null;
    top: number;
    left: number;
  } | null>(null);
  const [draftMemo, setDraftMemo] = useState("");
  const [draftRefs, setDraftRefs] = useState<Record<string, InlinePromptRef>>({});
  const notePopRef = useRef<HTMLDivElement>(null);
  const [selBar, setSelBar] = useState<{
    text: string;
    words: number;
    nodeId?: string;
    top: number;
    left: number;
  } | null>(null);
  const selBarRef = useRef<HTMLDivElement>(null);

  const pageSlots = useMemo(
    () => sMemos.slots.filter((sl) => sl.pagePath === path && !sl.resolved),
    [sMemos.slots, path],
  );

  const pageThreads = useMemo(
    () =>
      c.threads.filter(
        (t) => t.pagePath === path && !t.resolved && (t.targetKind === "node" || Boolean(t.nodeId)),
      ),
    [c.threads, path],
  );

  const activeNoteSlot = useMemo<SlotMemoRecord | null>(() => {
    if (!notePop) return null;
    if (notePop.slotId) return pageSlots.find((sl) => sl.id === notePop.slotId) ?? null;
    return pageSlots.find((sl) => sl.outlineNodeId === notePop.nodeId) ?? null;
  }, [notePop, pageSlots]);

  const openNoteForRowEl = useCallback(
    (rowEl: HTMLElement) => {
      const nodeId = rowEl.dataset.nodeId ?? "";
      const quote = getBulletText(rowEl);
      const existing = pageSlots.find((sl) => sl.outlineNodeId === nodeId) ?? null;
      const r = rowEl.getBoundingClientRect();
      const popW = 310;
      const top = Math.max(56, Math.min(window.innerHeight - 220, Math.round(r.bottom + 8)));
      const left = Math.max(16, Math.min(window.innerWidth - popW - 16, Math.round(r.left + 20)));
      setDraftMemo(existing?.memo ?? "");
      setDraftRefs(existing?.inlineRefs ?? {});
      setNotePop({
        nodeId,
        quote,
        slotId: existing?.id ?? null,
        top,
        left,
      });
      if (existing) slotMemoStore.set({ activeSlotId: existing.id });
      window.requestAnimationFrame(() => {
        notePopRef.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
      });
    },
    [pageSlots],
  );

  // `Alt+\` inside `.outline` opens the exact same Note popover as `.md`
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "\\" || e.code === "Backslash")) {
        const shell = shellRef.current;
        if (!shell) return;
        const activeEl = document.activeElement as HTMLElement | null;
        const inShell = Boolean(activeEl && shell.contains(activeEl));
        const rowEl =
          (inShell ? activeEl?.closest<HTMLElement>("[data-node-id]") : null) ??
          (hoveredRowElRef.current && hoveredRowElRef.current.isConnected ? hoveredRowElRef.current : null);
        if (!inShell && !rowEl) return;
        const targetRow = rowEl ?? shell.querySelector<HTMLElement>("[data-node-id]");
        if (!targetRow) return;
        e.preventDefault();
        e.stopPropagation();
        openNoteForRowEl(targetRow);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [shellRef, openNoteForRowEl]);

  const findRowElForSlot = useCallback(
    (shell: HTMLElement, slot: SlotMemoRecord): HTMLElement | null => {
      if (slot.outlineNodeId) {
        const direct = shell.querySelector<HTMLElement>(
          `[data-node-id="${CSS.escape(slot.outlineNodeId)}"]`,
        );
        if (direct) return direct;
      }
      const needle = (slot.anchorSnippet || slot.title || "").trim().slice(0, 18);
      if (needle.length >= 4 && !/^L\d+\s*빈칸 메모$/.test(needle)) {
        for (const row of shell.querySelectorAll<HTMLElement>("[data-node-id]")) {
          if (getBulletText(row).includes(needle)) return row;
        }
      }
      return shell.querySelector<HTMLElement>("[data-node-id]");
    },
    [],
  );

  // Sync numbered Note badges (`①`, `②`) + soft gray highlight for active Notes in `.outline`
  useEffect(() => {
    if (!tabVisible) return;
    const syncNoteBadges = () => {
      const shell = shellRef.current;
      if (!shell) return;
      const shellRect = shell.getBoundingClientRect();
      const scrollTop = shell.scrollTop;

      const marked = new Set<HTMLElement>();
      const activeId = notePop?.slotId ?? sMemos.activeSlotId;
      const nextBadges: Array<{
        slot: SlotMemoRecord;
        num: number;
        nodeId: string;
        top: number;
        right: number;
      }> = [];

      pageSlots.forEach((slot, idx) => {
        const rowEl = findRowElForSlot(shell, slot);
        if (!rowEl) return;
        const nodeId = rowEl.dataset.nodeId ?? "";
        if (activeId === slot.id) {
          marked.add(rowEl);
        }
        const r = rowEl.getBoundingClientRect();
        const hasPin = pageThreads.some((t) => t.nodeId === nodeId);
        const top = Math.round(r.top - shellRect.top + scrollTop + 6);
        const right = Math.max(12, Math.round(shellRect.right - r.right - (hasPin ? 64 : 34)));
        nextBadges.push({ slot, num: idx + 1, nodeId, top, right });
      });

      for (const el of shell.querySelectorAll<HTMLElement>(".ol-note-row-hl")) {
        if (!marked.has(el)) el.classList.remove("ol-note-row-hl");
      }
      for (const el of marked) if (!el.classList.contains("ol-note-row-hl")) el.classList.add("ol-note-row-hl");
      setNoteBadges((prev) => keepIfSame(prev, nextBadges));
    };

    syncNoteBadges();
    const shell = shellRef.current;
    shell?.addEventListener("scroll", syncNoteBadges, true);
    window.addEventListener("resize", syncNoteBadges);
    const id = window.setInterval(syncNoteBadges, 1000);
    return () => {
      shell?.removeEventListener("scroll", syncNoteBadges, true);
      window.removeEventListener("resize", syncNoteBadges);
      window.clearInterval(id);
    };
  }, [pageSlots, pageThreads, notePop?.slotId, sMemos.activeSlotId, shellRef, findRowElForSlot, tabVisible]);

  // Listen to Notes sidebar clicks (`jenni:open-inline-note` / `jenni:close-inline-note`) -> scroll & open popover!
  useEffect(() => {
    const onOpenInline = (e: Event) => {
      const d = (e as CustomEvent<{ slotId?: string; path?: string }>).detail;
      if (!d?.slotId || (d.path && d.path !== path)) return;
      const shell = shellRef.current;
      if (!shell) return;
      const slot = pageSlots.find((sl) => sl.id === d.slotId);
      if (!slot) return;
      const rowEl = findRowElForSlot(shell, slot);
      if (!rowEl) return;
      rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => {
        const nodeId = rowEl.dataset.nodeId ?? "";
        const r = rowEl.getBoundingClientRect();
        const popW = 310;
        const top = Math.max(56, Math.min(window.innerHeight - 220, Math.round(r.bottom + 8)));
        const left = Math.max(16, Math.min(window.innerWidth - popW - 16, Math.round(r.left + 20)));
        setDraftMemo(slot.memo);
        setDraftRefs(slot.inlineRefs ?? {});
        setNotePop({
          nodeId,
          quote: getBulletText(rowEl),
          slotId: slot.id,
          top,
          left,
        });
      }, 140);
    };
    const onCloseInline = () => setNotePop(null);
    window.addEventListener("jenni:open-inline-note", onOpenInline);
    window.addEventListener("jenni:close-inline-note", onCloseInline);
    return () => {
      window.removeEventListener("jenni:open-inline-note", onOpenInline);
      window.removeEventListener("jenni:close-inline-note", onCloseInline);
    };
  }, [path, pageSlots, shellRef, findRowElForSlot]);

  // Close outline Note popover on outside click / Escape
  useEffect(() => {
    if (!notePop) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (notePopRef.current?.contains(t)) return;
      if (t.closest(".ip-mention-pop, .ol-hover-actions, .ol-note-badge, .jn-sp-collapsed-row, .jn-sp-card-title-btn")) return;
      setNotePop(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNotePop(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [notePop]);

  // 1) Sync warm-sand highlight classes on commented bullets + compute right-margin Figma pins
  useEffect(() => {
    if (!tabVisible) return;
    const syncPinsAndHighlights = () => {
      const shell = shellRef.current;
      if (!shell) return;
      const shellRect = shell.getBoundingClientRect();
      const scrollTop = shell.scrollTop;

      const marked = new Map<HTMLElement, boolean>();

      const nextPins: Array<{ thread: CommentThread; top: number; right: number }> = [];
      for (const t of pageThreads) {
        if (!t.nodeId) continue;
        const rowEl = shell.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(t.nodeId)}"]`);
        if (!rowEl) continue;
        const isActive =
          c.selectedThreadId === t.id ||
          c.activePopover?.threadId === t.id ||
          c.focusedThreadId === t.id;
        marked.set(rowEl, isActive || (marked.get(rowEl) ?? false));

        const r = rowEl.getBoundingClientRect();
        const top = Math.round(r.top - shellRect.top + scrollTop + 4);
        const right = Math.max(12, Math.round(shellRect.right - r.right - 34));
        nextPins.push({ thread: t, top, right });
      }
      markRows(shell, "ol-comment-row-hl", marked);
      setPins((prev) => keepIfSame(prev, nextPins));
    };

    syncPinsAndHighlights();
    const shell = shellRef.current;
    shell?.addEventListener("scroll", syncPinsAndHighlights, true);
    window.addEventListener("resize", syncPinsAndHighlights);
    const id = window.setInterval(syncPinsAndHighlights, 1000);
    return () => {
      shell?.removeEventListener("scroll", syncPinsAndHighlights, true);
      window.removeEventListener("resize", syncPinsAndHighlights);
      window.clearInterval(id);
    };
  }, [pageThreads, c.selectedThreadId, c.activePopover?.threadId, c.focusedThreadId, shellRef, tabVisible]);

  // 2) Hovering any bullet row shows the subtle right-edge `💬+` comment button
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;

    const clearHovered = () => {
      hoveredRowElRef.current = null;
      setHoveredRow(null);
    };

    const onMove = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (t.closest(".ol-hover-comment-btn, .ol-hover-actions, .fg-canvas-pin")) return;
      const rowEl = t.closest<HTMLElement>("[data-node-id]");
      if (!rowEl || !shell.contains(rowEl)) {
        // Keep the hover button visible while the cursor travels across the gap
        // between the hovered bullet row and the right-edge comment button.
        const activeRow = hoveredRowElRef.current;
        if (activeRow && activeRow.isConnected) {
          const ar = activeRow.getBoundingClientRect();
          const shellRect = shell.getBoundingClientRect();
          const btnRightEdge = shellRect.right - hoveredRightRef.current + 12;
          const inCorridor =
            e.clientY >= ar.top - 4 &&
            e.clientY <= ar.bottom + 4 &&
            e.clientX >= ar.left &&
            e.clientX <= Math.max(ar.right + 44, btnRightEdge);
          if (inCorridor) return;
        }
        clearHovered();
        return;
      }
      const nodeId = rowEl.dataset.nodeId;
      if (!nodeId) return;
      const r = rowEl.getBoundingClientRect();
      const shellRect = shell.getBoundingClientRect();
      const top = Math.round(r.top - shellRect.top + shell.scrollTop + 4);
      const right = Math.max(12, Math.round(shellRect.right - r.right - 34));
      hoveredRowElRef.current = rowEl;
      hoveredRightRef.current = right;
      const quote = getBulletText(rowEl);
      setHoveredRow((prev) =>
        prev && prev.nodeId === nodeId && prev.top === top && prev.right === right
          ? prev
          : { nodeId, quote, top, right },
      );
    };

    const onLeave = () => clearHovered();
    shell.addEventListener("mousemove", onMove);
    shell.addEventListener("mouseleave", onLeave);
    return () => {
      shell.removeEventListener("mousemove", onMove);
      shell.removeEventListener("mouseleave", onLeave);
    };
  }, [shellRef]);

  // 3) Text selection floating bar + inline citation click inside `.outline`
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;

    const syncSelection = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        setSelBar(null);
        return;
      }
      const anchorNode = sel.anchorNode;
      if (!anchorNode || !shell.contains(anchorNode)) {
        setSelBar(null);
        return;
      }
      const text = sel.toString().trim();
      if (text.length < 2) {
        setSelBar(null);
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const el = anchorNode instanceof HTMLElement ? anchorNode : anchorNode.parentElement;
      const rowEl = el?.closest<HTMLElement>("[data-node-id]");
      const words = text.split(/\s+/).filter(Boolean).length;
      setSelBar({
        text,
        words,
        nodeId: rowEl?.dataset.nodeId,
        top: Math.max(56, Math.min(window.innerHeight - 80, rect.top - 48)),
        left: Math.min(window.innerWidth - 320, Math.max(24, rect.left)),
      });
    };

    const onMouseUp = () => window.setTimeout(syncSelection, 25);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelBar(null);
    };

    // Click on inline citation `(Author, 2026)` inside a bullet opens Citation Detail Popover
    const onClick = (e: MouseEvent) => {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      const target = e.target as HTMLElement | null;
      if (!target || target.closest("button, a, .ol-hover-comment-btn, .fg-canvas-pin, .jenni-selection-bar")) return;
      const rowEl = target.closest<HTMLElement>("[data-node-id]");
      if (!rowEl || !shell.contains(rowEl)) return;

      // Locate clicked character offset via caretRangeFromPoint
      const docWithCaret = document as Document & {
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
      };
      const range = docWithCaret.caretRangeFromPoint?.(e.clientX, e.clientY);
      if (!range || range.startContainer.nodeType !== Node.TEXT_NODE) return;
      const text = range.startContainer.textContent ?? "";
      const offset = range.startOffset;
      CITATION_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = CITATION_RE.exec(text)) !== null) {
        if (offset >= m.index && offset <= m.index + m[0].length) {
          e.preventDefault();
          e.stopPropagation();
          const item = resolveCitationFromInline(m[0]);
          openCitationPopover(item, {
            top: Math.min(window.innerHeight - 280, e.clientY + 10),
            left: Math.max(16, Math.min(window.innerWidth - 360, e.clientX - 40)),
          });
          return;
        }
      }
    };

    shell.addEventListener("mouseup", onMouseUp);
    shell.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      shell.removeEventListener("mouseup", onMouseUp);
      shell.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [shellRef]);

  const file = path ? vault.getFileByPath(path) : null;

  return (
    <>
      {/* Hover `[📝 | 💬+]` Note + Comment buttons per bullet */}
      {hoveredRow && (
        <div
          className="ol-hover-actions"
          style={{
            top: hoveredRow.top,
            right: pins.some((p) => p.thread.nodeId === hoveredRow.nodeId)
              ? hoveredRow.right + 34
              : hoveredRow.right,
          }}
        >
          <button
            type="button"
            className="ol-hover-comment-btn"
            title="이 불릿에 메모 추가 (Alt+\)"
            aria-label="이 불릿에 메모 추가"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              const shell = shellRef.current;
              const rowEl =
                shell?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(hoveredRow.nodeId)}"]`) ??
                hoveredRowElRef.current;
              if (rowEl) openNoteForRowEl(rowEl);
            }}
          >
            <NotebookPen size={13} />
          </button>
          {!pins.some((p) => p.thread.nodeId === hoveredRow.nodeId) && (
            <button
              type="button"
              className="ol-hover-comment-btn"
              title="이 불릿에 코멘트 남기기"
              aria-label="이 불릿에 코멘트 남기기"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                openNewCommentPopover({
                  pagePath: path,
                  targetKind: "node",
                  nodeId: hoveredRow.nodeId,
                  quote: hoveredRow.quote,
                  rect: { top: r.top, left: r.left, right: r.right, bottom: r.bottom },
                });
              }}
            >
              <MessageSquarePlus size={14} />
            </button>
          )}
        </div>
      )}

      {/* Unified InlineNotePopover for `.outline` (`Alt+\`, hover 📝, or `①` badge) */}
      {notePop &&
        (() => {
            const currentMemo = activeNoteSlot ? activeNoteSlot.memo : draftMemo;
            const currentRefs = activeNoteSlot ? (activeNoteSlot.inlineRefs ?? {}) : draftRefs;
            const slotNum = activeNoteSlot
              ? Math.max(1, pageSlots.findIndex((sl) => sl.id === activeNoteSlot.id) + 1)
              : pageSlots.length + 1;
            const slotTitle =
              activeNoteSlot?.title ??
              (notePop.quote ? `${notePop.quote.slice(0, 26)}${notePop.quote.length > 26 ? "…" : ""}` : "불릿 메모");

            const ensureSavedSlot = () => {
              if (activeNoteSlot) return activeNoteSlot;
              const saved = saveSlotMemo({
                pagePath: path,
                lineNo: 1,
                anchorSnippet: notePop.quote || slotTitle,
                memo: currentMemo,
                sources: Object.values(currentRefs).map((r) => r.label),
                prompt: currentMemo.trim() || slotTitle,
                draftText: "",
                outlineNodeId: notePop.nodeId || undefined,
              });
              if (Object.keys(currentRefs).length > 0) {
                updateSlotMemoFields(saved.id, { inlineRefs: currentRefs });
              }
              return saved;
            };

            const handleGenerateIntoOutline = () => {
              const clean = stripInlineRefTokens(currentMemo).trim();
              const sources = Object.values(currentRefs).map((r) => r.label);
              const { draftText } = buildSlotDraft(clean || slotTitle, sources, Boolean(activeNoteSlot?.revisions.length));
              const rec = ensureSavedSlot();
              appendSlotRevision(rec.id, {
                prompt: clean || slotTitle,
                draftText,
              });
              if (file && file.extension === "outline") {
                const { project } = readOutlineText(vault.read(file), file.basename);
                if (project) {
                  const now = Date.now();
                  const insertChild = (nodes: OutlineNode[]): { next: OutlineNode[]; hit: boolean } => {
                    let hit = false;
                    const next = nodes.map((n) => {
                      if (n.id === notePop.nodeId) {
                        hit = true;
                        return {
                          ...n,
                          children: [
                            ...n.children,
                            { id: generateNodeId(), text: draftText, children: [], createdAt: now, updatedAt: now },
                          ],
                          updatedAt: now,
                        };
                      }
                      if (n.children.length) {
                        const sub = insertChild(n.children);
                        if (sub.hit) {
                          hit = true;
                          return { ...n, children: sub.next };
                        }
                      }
                      return n;
                    });
                    return { next, hit };
                  };
                  const res = insertChild(project.rootNodes);
                  const nextRoots = res.hit
                    ? res.next
                    : [
                        ...project.rootNodes,
                        { id: generateNodeId(), text: draftText, children: [], createdAt: now, updatedAt: now },
                      ];
                  vault.modify(file, writeOutlineText({ ...project, rootNodes: nextRoots, updatedAt: now }, file.basename));
                  notice("메모 내용을 바탕으로 아웃라인에 초안 불릿을 추가했습니다");
                }
              }
              setNotePop(null);
            };

            const handleOpenInNotesTab = () => {
              const rec = ensureSavedSlot();
              setNotePop(null);
              slotMemoStore.set({ activeSlotId: rec.id });
              window.dispatchEvent(
                new CustomEvent("jenni:open-note-detail", {
                  detail: { slotId: rec.id, path, zoom: true },
                }),
              );
            };

            return (
              <InlineNotePopover
                ref={notePopRef}
                num={slotNum}
                title={slotTitle}
                memo={currentMemo}
                inlineRefs={currentRefs}
                sources={activeNoteSlot?.sources ?? Object.values(currentRefs).map((r) => r.label)}
                excludedSourceKeys={activeNoteSlot?.excludedSourceKeys}
                pagePath={path}
                top={notePop.top}
                left={notePop.left}
                canResolve={Boolean(activeNoteSlot)}
                onChange={(nextMemo, nextRefs) => {
                  if (activeNoteSlot) {
                    updateSlotMemoFields(activeNoteSlot.id, {
                      memo: nextMemo,
                      inlineRefs: nextRefs,
                    });
                  } else {
                    setDraftMemo(nextMemo);
                    setDraftRefs(nextRefs);
                  }
                }}
                onAddSources={(targets) => {
                  const rec = ensureSavedSlot();
                  const targetSet = new Set(targets);
                  updateSlotMemoFields(rec.id, {
                    sources: [...new Set([...(rec.sources ?? []), ...targets])],
                    excludedSourceKeys: (rec.excludedSourceKeys ?? []).filter((k) => !targetSet.has(k)),
                  });
                }}
                onGenerate={handleGenerateIntoOutline}
                onOpenInSidebar={handleOpenInNotesTab}
                onResolve={
                  activeNoteSlot
                    ? () => {
                        resolveSlotMemo(activeNoteSlot.id, true);
                        setNotePop(null);
                        notice("메모를 완료 처리했습니다. Notes 완료 히스토리에서 다시 열 수 있어요.");
                      }
                    : undefined
                }
                onClose={() => setNotePop(null)}
              />
            );
          })()}

      {/* Numbered Note footnote badges (`①`, `②`) anchored to `.outline` bullets */}
      {noteBadges.map(({ slot, num, nodeId, top, right }) => {
        const isActive = notePop?.slotId === slot.id || sMemos.activeSlotId === slot.id;
        return (
          <button
            key={slot.id}
            type="button"
            className={cx("ol-note-badge", isActive && "is-active")}
            style={{ top, right }}
            title={`메모 ${num}: ${slot.title} (클릭해 인라인 메모 열기)`}
            aria-label={`메모 ${num}: ${slot.title}`}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              const shell = shellRef.current;
              const rowEl = nodeId
                ? shell?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(nodeId)}"]`)
                : null;
              if (notePop?.slotId === slot.id) {
                setNotePop(null);
                return;
              }
              if (rowEl) {
                const r = rowEl.getBoundingClientRect();
                const popW = 310;
                setDraftMemo(slot.memo);
                setDraftRefs(slot.inlineRefs ?? {});
                setNotePop({
                  nodeId,
                  quote: getBulletText(rowEl),
                  slotId: slot.id,
                  top: Math.max(56, Math.min(window.innerHeight - 220, Math.round(r.bottom + 8))),
                  left: Math.max(16, Math.min(window.innerWidth - popW - 16, Math.round(r.left + 20))),
                });
                slotMemoStore.set({ activeSlotId: slot.id });
              }
            }}
          >
            {num}
          </button>
        );
      })}

      {/* Figma teardrop avatar pins for commented bullets */}
      {pins.map(({ thread, top, right }) => {
        const isActive =
          c.selectedThreadId === thread.id ||
          c.activePopover?.threadId === thread.id ||
          c.focusedThreadId === thread.id;
        const roles = uniqueRolesOf(thread).slice(0, 2);
        return (
          <button
            key={thread.id}
            type="button"
            data-pin-thread={thread.id}
            className={cx("fg-canvas-pin ol-canvas-pin", roles.length > 1 && "is-multi", isActive && "is-active")}
            style={{ top, right }}
            title={`${thread.replies[0]?.author ?? "Comment"} (${thread.replies.length})`}
            onClick={(e) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              openThreadPopover(thread.id, { top: r.top, left: r.left, right: r.right, bottom: r.bottom });
            }}
          >
            {roles.map((role) => (
              <span key={role} className={cx("fg-avatar", `mod-${role}`, "is-sm")} aria-hidden="true">
                {role === "research" ? "R" : role === "reference" ? "F" : role === "resource" ? "S" : "Y"}
              </span>
            ))}
          </button>
        );
      })}

      {/* Floating text selection bar (AI 편집 | 댓글 | 검토 | N단어) — portaled outside `.vibe-outliner` so outliner Tailwind preflight doesn't override `.jenni-selection-bar` */}
      {selBar &&
        createPortal(
          <div
            ref={selBarRef}
            className="jenni-selection-bar"
            style={{ top: selBar.top, left: selBar.left }}
            onMouseDown={(e) => e.preventDefault()}
          >
            <button
              type="button"
              className="jenni-sel-btn is-accent"
              title="선택한 아웃라인 문장을 AI 채팅창에 인용 첨부"
              onClick={() => {
                addChatContextChip({
                  kind: "bullet",
                  label: file ? file.basename : "아웃라인",
                  path: path || undefined,
                  detail: selBar.text,
                });
                setSelBar(null);
              }}
            >
              <span>AI 편집</span>
            </button>
            <button
              type="button"
              className="jenni-sel-btn"
              title="선택한 불릿에 코멘트 남기기"
              onClick={() => {
                const rect = {
                  top: selBar.top + 44,
                  left: selBar.left,
                  right: selBar.left + 120,
                  bottom: selBar.top + 68,
                };
                const quote = selBar.text;
                const nodeId = selBar.nodeId;
                setSelBar(null);
                openNewCommentPopover({
                  pagePath: path,
                  targetKind: "node",
                  nodeId,
                  quote,
                  rect,
                });
              }}
            >
              <MessageSquarePlus size={13} />
              <span>댓글</span>
            </button>
            <button
              type="button"
              className="jenni-sel-btn"
              onClick={() => {
                settings.set({ rightOpen: true });
                jenniUi.set({ rightPanelMode: "review" });
                setSelBar(null);
              }}
            >
              <ShieldCheck size={13} />
              <span>검토</span>
            </button>
            {(() => {
              const matchedSlot = selBar.nodeId
                ? pageSlots.find((sl) => sl.outlineNodeId === selBar.nodeId) ?? null
                : null;
              if (matchedSlot) {
                return (
                  <button
                    type="button"
                    className="jenni-sel-btn"
                    title="좌측 Notes 탭에서 이 불릿의 메모를 열어 수정·재생성"
                    onClick={() => {
                      setSelBar(null);
                      slotMemoStore.set({ activeSlotId: matchedSlot.id });
                      window.dispatchEvent(
                        new CustomEvent("jenni:open-note-detail", {
                          detail: { slotId: matchedSlot.id, path },
                        }),
                      );
                    }}
                  >
                    <span>메모 열기</span>
                  </button>
                );
              }
              return (
                <button
                  type="button"
                  className="jenni-sel-btn"
                  title="이 위치에 메모 추가 (Alt+\)"
                  onClick={() => {
                    const shell = shellRef.current;
                    const rowEl = selBar.nodeId
                      ? shell?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(selBar.nodeId)}"]`)
                      : shell?.querySelector<HTMLElement>("[data-node-id]");
                    setSelBar(null);
                    if (rowEl) openNoteForRowEl(rowEl);
                  }}
                >
                  <span>메모</span>
                </button>
              );
            })()}
            <span className="jenni-sel-count">{selBar.words}단어</span>
          </div>,
          document.body,
        )}
    </>
  );
}
