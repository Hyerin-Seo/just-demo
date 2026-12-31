import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Calendar,
  Highlighter,
  MessageCircle,
  MessageSquarePlus,
  Minus,
  Pencil,
  Quote,
  ShieldCheck,
  StickyNote,
} from "lucide-react";
import { generateNodeId, type OutlineNode } from "@vibe/outliner/core";
import { cx, notice } from "@just-demo/ui";
import { settings, useStore, vault } from "../app/store";
import { avatarStore } from "./avatar-store";
import { readOutlineText, writeOutlineText } from "../outline/outline-document";
import {
  acceptOutlineGhost,
  clearOutlineGhost,
  getOutlineGhost,
  showOutlineGhostForPath,
  subscribeOutlineGhost,
} from "../outline/outline-ghost";
import { docLibraryStore, pdfHighlightStore } from "./doc-library-store";
import { captureHighlightAndOpenPopover } from "./ReadwiseHighlightPopover";
import { DUMMY_CITATIONS } from "./dummy-data";
import { InlineNotePopover } from "./InlineNotePopover";
import { buildSlotDraft } from "./SlotMemoOverlay";
import {
  appendSlotRevision,
  deleteSlotMemo,
  resolveSlotMemo,
  saveSlotMemo,
  slotMemoStore,
  stripInlineRefTokens,
  updateSlotMemoFields,
  type InlinePromptRef,
  type SlotMemoRecord,
} from "./slot-memo-store";
import { addChatContextChip, jenniUi, openCitationPopover } from "./store";
import { openCitationSourceInSplit, resolveCitationsForBadge } from "./Modals";
import {
  commentsStore,
  openNewCommentPopover,
  openThreadPopover,
  type CommentAuthorRole,
  type CommentThread,
} from "./comments-store";
import type { CitationItem } from "./types";
import { keepIfSame, markRows, useTabVisible } from "./useTracking";

const CITATION_RE = /\(([^()]{2,60}?(?:,\s*\d{4}(?:\s*,\s*p\.?\s*\d+)?|(?:,|·)\s*p\.?\s*\d+))\)/g;

function uniqueRolesOf(t: CommentThread): CommentAuthorRole[] {
  const seen: CommentAuthorRole[] = [];
  for (const r of t.replies) {
    const role = r.authorRole ?? "user";
    if (!seen.includes(role)) seen.push(role);
  }
  return seen.length > 0 ? seen : ["user"];
}

function resolveCitationFromInline(rawMatch: string, pagePath?: string): CitationItem {
  const norm = rawMatch.trim().toLowerCase();
  const matched = Object.values(DUMMY_CITATIONS).find(
    (c) =>
      c.inlineLabel.toLowerCase() === norm ||
      norm.includes(c.inlineLabel.replace(/[()]/g, "").toLowerCase()),
  );
  if (matched) return matched;

  const inner = rawMatch.replace(/^\(|\)$/g, "").trim();
  const pageMatch = inner.match(/p\.?\s*(\d+)/i);
  const citedPage = pageMatch ? Number(pageMatch[1]) : undefined;
  const yearMatch = inner.match(/\b(19|20)\d{2}\b/);
  const year = yearMatch ? Number(yearMatch[0]) : 2026;
  const author = inner.split(/[,·]/)[0]?.trim() || inner;

  // Resolve harvested PDF/Library highlight or source if available
  const libItems = pagePath ? (docLibraryStore.get().byDoc[pagePath] ?? []) : [];
  const matchedLib =
    libItems.find(
      (it) =>
        it.kind === "highlight" &&
        ((it.sourceRef && it.sourceRef.toLowerCase().includes(author.toLowerCase())) ||
          (it.path && it.path.toLowerCase().includes(author.toLowerCase()))) &&
        (!citedPage || it.page === citedPage),
    ) ??
    libItems.find(
      (it) =>
        (it.title && it.title.toLowerCase().includes(author.toLowerCase())) ||
        (it.path && it.path.toLowerCase().includes(author.toLowerCase())),
    );
  const matchedPdfMark = pdfHighlightStore
    .get()
    .marks.find(
      (m) =>
        m.pdfPath.toLowerCase().includes(author.toLowerCase()) &&
        (!citedPage || m.page === citedPage),
    );
  const resolvedPdfPath = matchedLib?.path ?? matchedPdfMark?.pdfPath;
  const resolvedQuote = matchedLib?.excerpt ?? matchedPdfMark?.excerpt;

  return {
    id: `ol-cit-${inner.slice(0, 20)}-${year}`,
    inlineLabel: rawMatch,
    narrativeLabel: author,
    title: resolvedPdfPath ? resolvedPdfPath.split("/").pop() ?? author : `${author} — 참고 자료`,
    authors: author,
    venue: citedPage ? `PDF 발췌 · p.${citedPage}` : "참고 문헌 · 아웃라인 인용",
    year,
    type: resolvedPdfPath?.endsWith(".pdf") ? "PDF" : "논문",
    openAccess: true,
    abstract:
      resolvedQuote ||
      `${rawMatch} 인용 근거입니다. 원문 열기를 눌러 오른쪽 분할 탭에서 발췌 문단과 AI 요약을 확인할 수 있습니다.`,
    citedQuote: resolvedQuote,
    citedPage: citedPage ?? matchedLib?.page ?? 1,
    vaultPath: resolvedPdfPath,
    previewKind: resolvedPdfPath?.endsWith(".pdf") ? "pdf" : undefined,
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
  const avatars = useStore(avatarStore);
  const [hoveredRow, setHoveredRow] = useState<{
    nodeId: string;
    quote: string;
    top: number;
    left: number;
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
    width: number;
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
  const [olSlash, setOlSlash] = useState<{
    nodeId: string;
    rowEl: HTMLElement;
    inputEl: HTMLElement;
    top: number;
    left: number;
    query: string;
    activeIdx: number;
  } | null>(null);
  const olSlashRef = useRef<HTMLDivElement>(null);
  const olSlashFilterRef = useRef<HTMLInputElement>(null);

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

  // Ephemeral Sticky Notes in `.outline`: auto-delete if the anchored bullet is deleted or cleared
  useEffect(() => {
    let timer: number | null = null;
    const pruneOutlineStickies = () => {
      const f = vault.getFileByPath(path);
      if (!f || f.extension !== "outline") return;
      const activeSlots = slotMemoStore
        .get()
        .slots.filter((sl) => sl.pagePath === path && !sl.resolved && sl.outlineNodeId);
      if (activeSlots.length === 0) return;

      const { project } = readOutlineText(vault.read(f), f.basename);
      if (!project) return;
      const textById = new Map<string, string>();
      const walk = (nodes: OutlineNode[]) => {
        for (const n of nodes) {
          textById.set(n.id, n.text ?? "");
          if (n.children.length) walk(n.children);
        }
      };
      walk(project.rootNodes);

      for (const slot of activeSlots) {
        if (!slot.outlineNodeId) continue;
        if (notePop && (notePop.slotId === slot.id || notePop.nodeId === slot.outlineNodeId)) continue;
        const curText = textById.get(slot.outlineNodeId);
        const hadRealAnchor = Boolean(
          slot.anchorSnippet &&
            slot.anchorSnippet.trim().length >= 2 &&
            slot.anchorSnippet.trim() !== "불릿 메모",
        );
        if (curText === undefined || (hadRealAnchor && curText.trim().length === 0)) {
          deleteSlotMemo(slot.id);
        }
      }
    };

    pruneOutlineStickies();
    const unsub = vault.subscribe((e) => {
      if (e.type !== "modify" || e.file.path !== path) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(pruneOutlineStickies, 280);
    });
    return () => {
      unsub();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [path, notePop]);

  const activeNoteSlot = useMemo<SlotMemoRecord | null>(() => {
    if (!notePop) return null;
    if (notePop.slotId) return pageSlots.find((sl) => sl.id === notePop.slotId) ?? null;
    return pageSlots.find((sl) => sl.outlineNodeId === notePop.nodeId) ?? null;
  }, [notePop, pageSlots]);

  const openNoteForRowEl = useCallback(
    (rowEl: HTMLElement, explicitSlot?: SlotMemoRecord) => {
      const shell = shellRef.current;
      const nodeId = rowEl.dataset.nodeId ?? "";
      const quote = getBulletText(rowEl);
      const existing = explicitSlot ?? pageSlots.find((sl) => sl.outlineNodeId === nodeId) ?? null;
      const r = rowEl.getBoundingClientRect();
      if (shell) {
        const sr = shell.getBoundingClientRect();
        const cr = rowEl.getBoundingClientRect();
        const width = Math.max(460, Math.min(720, Math.round(Math.min(cr.width, sr.width - 48))));
        const left = Math.max(16, Math.min(Math.round(sr.width - width - 16), Math.round(cr.left - sr.left)));
        const top = Math.max(16, Math.round(r.bottom - sr.top + shell.scrollTop + 8));
        setDraftMemo(existing?.memo ?? "");
        setDraftRefs(existing?.inlineRefs ?? {});
        setNotePop({
          nodeId,
          quote,
          slotId: existing?.id ?? null,
          top,
          left,
          width,
        });
      } else {
        const width = Math.min(680, Math.max(460, window.innerWidth - 64));
        const top = Math.max(56, Math.min(window.innerHeight - 260, Math.round(r.bottom + 8)));
        const left = Math.max(16, Math.min(window.innerWidth - width - 16, Math.round(r.left)));
        setDraftMemo(existing?.memo ?? "");
        setDraftRefs(existing?.inlineRefs ?? {});
        setNotePop({
          nodeId,
          quote,
          slotId: existing?.id ?? null,
          top,
          left,
          width,
        });
      }
      if (existing) slotMemoStore.set({ activeSlotId: existing.id });
      window.requestAnimationFrame(() => {
        notePopRef.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
      });
    },
    [pageSlots, shellRef],
  );

  // `Alt+\` inside `.outline` opens Sticky (edit existing if present, create new if absent)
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

  // Fabric-style `/` gray chip + Slash Command Menu inside `.outline` bullets
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (!t || !shell.contains(t)) return;
      if (!t.isContentEditable) return;
      if (t.closest(".nlm-fn-popover, .ol-slash-wrap")) return;
      const rowEl = t.closest<HTMLElement>("[data-node-id]");
      if (!rowEl || !rowEl.dataset.nodeId) return;

      const sel = window.getSelection();
      const range = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
      const rect = range?.getBoundingClientRect();
      const rowRect = rowEl.getBoundingClientRect();
      const top = rect && rect.height > 0 ? rect.top : rowRect.top;
      const left = rect && rect.left > 0 ? rect.left : rowRect.left + 24;

      e.preventDefault();
      e.stopPropagation();
      setOlSlash({
        nodeId: rowEl.dataset.nodeId,
        rowEl,
        inputEl: t,
        top: Math.max(56, Math.min(window.innerHeight - 320, top)),
        left: Math.max(16, Math.min(window.innerWidth - 280, left)),
        query: "",
        activeIdx: 0,
      });
      window.requestAnimationFrame(() => olSlashFilterRef.current?.focus());
    };

    const onOutsideDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && olSlashRef.current?.contains(t)) return;
      setOlSlash(null);
    };

    shell.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("mousedown", onOutsideDown);
    return () => {
      shell.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("mousedown", onOutsideDown);
    };
  }, [shellRef]);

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
        const top = Math.round(r.top - shellRect.top + scrollTop + 6);
        // Reserve 34px to the right so Comment pin / Hover 💬+ sits side-by-side without ever colliding
        const right = Math.max(42, Math.round(shellRect.right - r.right - 30));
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

  // Listen to Notes sidebar clicks (`jenni:open-inline-note` / `jenni:close-inline-note`)
  // and `...` bullet menu actions (`jenni:outline-open-context` / `jenni:outline-ai-continue`)
  useEffect(() => {
    const onOpenContext = (e: Event) => {
      const d = (e as CustomEvent).detail as { path?: string; nodeId?: string };
      if (d?.path && d.path !== path) return;
      const shell = shellRef.current;
      if (!shell || !d?.nodeId) return;
      const rowEl = shell.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(d.nodeId)}"]`);
      if (rowEl) openNoteForRowEl(rowEl);
    };
    const onAiContinue = (e: Event) => {
      const d = (e as CustomEvent).detail as { path?: string; nodeId?: string; quote?: string };
      if (d?.path && d.path !== path) return;
      const f = path ? vault.getFileByPath(path) : null;
      if (!f || f.extension !== "outline" || !d?.nodeId) return;
      const existing = pageSlots.find((sl) => sl.outlineNodeId === d.nodeId) ?? null;
      const prompt = (existing ? stripInlineRefTokens(existing.memo).trim() : "") || d.quote || "핵심 내용 이어쓰기";
      const sources = existing?.sources ?? [];
      const { draftText } = buildSlotDraft(prompt, sources, Boolean(existing?.revisions.length));
      const { project } = readOutlineText(vault.read(f), f.basename);
      if (!project) return;
      const now = Date.now();
      const insertChild = (nodes: OutlineNode[]): { next: OutlineNode[]; hit: boolean } => {
        let hit = false;
        const next = nodes.map((n) => {
          if (n.id === d.nodeId) {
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
      vault.modify(f, writeOutlineText({ ...project, rootNodes: nextRoots, updatedAt: now }, f.basename));
      notice("AI 이어쓰기 불릿을 추가했습니다");
    };
    window.addEventListener("jenni:outline-open-context", onOpenContext);
    window.addEventListener("jenni:outline-ai-continue", onAiContinue);
    return () => {
      window.removeEventListener("jenni:outline-open-context", onOpenContext);
      window.removeEventListener("jenni:outline-ai-continue", onAiContinue);
    };
  }, [path, pageSlots, shellRef, openNoteForRowEl]);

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
        openNoteForRowEl(rowEl, slot);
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
      if (t.closest(".ip-mention-pop, .ol-hover-actions, .ol-note-badge, .jn-sp-collapsed-row, .jn-sp-card-title-btn, .modal-container")) return;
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

  const showOutlineGhost = useCallback(
    (opts: { nodeId?: string; slotId?: string; mode?: "ghost" | "diff"; text: string; citation?: string; citationId?: string }) => {
      const shell = shellRef.current;
      let rowEl: HTMLElement | null = null;
      if (shell && opts.nodeId) {
        rowEl = shell.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(opts.nodeId)}"]`);
      }
      if (shell && !rowEl && opts.slotId) {
        const slot = pageSlots.find((sl) => sl.id === opts.slotId);
        if (slot) rowEl = findRowElForSlot(shell, slot);
      }
      if (shell && !rowEl) rowEl = shell.querySelector<HTMLElement>("[data-node-id]");
      const resolvedNodeId = rowEl?.dataset.nodeId ?? opts.nodeId ?? "";
      if (!resolvedNodeId) return;

      setNotePop(null);
      showOutlineGhostForPath(path, {
        nodeId: resolvedNodeId,
        slotId: opts.slotId,
        mode: opts.mode,
        text: opts.text,
        citation: opts.citation,
        citationId: opts.citationId,
      });
      rowEl?.scrollIntoView({ behavior: "smooth", block: "center" });
    },
    [path, shellRef, pageSlots, findRowElForSlot],
  );

  // Listen to sidebar "이 근거로 다듬기" (`jenni:outline-ghost-preview`)
  useEffect(() => {
    const onGhostPreview = (e: Event) => {
      const d = (
        e as CustomEvent<{
          path?: string;
          slotId?: string;
          nodeId?: string;
          mode?: "ghost" | "diff";
          text?: string;
          citation?: string;
          citationId?: string;
        }>
      ).detail;
      if (!d?.text || (d.path && d.path !== path)) return;
      showOutlineGhost({
        nodeId: d.nodeId,
        slotId: d.slotId,
        mode: d.mode,
        text: d.text,
        citation: d.citation,
        citationId: d.citationId,
      });
    };
    window.addEventListener("jenni:outline-ghost-preview", onGhostPreview);
    return () => window.removeEventListener("jenni:outline-ghost-preview", onGhostPreview);
  }, [path, showOutlineGhost]);

  // Keyboard shortcuts (Tab / ArrowRight -> accept, Escape -> dismiss) when a native outline ghost is active
  useEffect(() => {
    const syncAndBind = () => {
      if (!getOutlineGhost(path)) return undefined;
      const onKeyDown = (e: KeyboardEvent) => {
        if (!getOutlineGhost(path)) return;
        if (e.key === "Escape") {
          e.preventDefault();
          clearOutlineGhost(path);
          return;
        }
        if (e.key === "Tab" || e.key === "ArrowRight") {
          const active = document.activeElement as HTMLElement | null;
          if (active?.closest(".nlm-fn-popover, .jn-sp-root, input, textarea")) return;
          e.preventDefault();
          e.stopPropagation();
          acceptOutlineGhost(path);
        }
      };
      window.addEventListener("keydown", onKeyDown, true);
      return () => window.removeEventListener("keydown", onKeyDown, true);
    };
    let unbind = syncAndBind();
    const unsub = subscribeOutlineGhost(() => {
      unbind?.();
      unbind = syncAndBind();
    });
    return () => {
      unbind?.();
      unsub();
    };
  }, [path]);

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
        const matchingBadge = noteBadges.find((b) => b.nodeId === t.nodeId);
        const right = matchingBadge
          ? Math.max(8, matchingBadge.right - 32)
          : Math.max(10, Math.round(shellRect.right - r.right - 38));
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
  }, [pageThreads, noteBadges, c.selectedThreadId, c.activePopover?.threadId, c.focusedThreadId, shellRef, tabVisible]);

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
            e.clientX >= ar.left - 44 &&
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
      const left = Math.max(6, Math.round(r.left - shellRect.left - 28));
      const right = Math.max(10, Math.round(shellRect.right - r.right - 38));
      hoveredRowElRef.current = rowEl;
      hoveredRightRef.current = right;
      const quote = getBulletText(rowEl);
      setHoveredRow((prev) =>
        prev && prev.nodeId === nodeId && prev.top === top && prev.left === left && prev.right === right
          ? prev
          : { nodeId, quote, top, left, right },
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
        left: Math.max(16, Math.min(window.innerWidth - 540, rect.left)),
      });
    };

    const onMouseUp = () => window.setTimeout(syncSelection, 25);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelBar(null);
    };

    // Click on inline citation `(Author, 2026)` or `(문서명, p.1)` inside a bullet opens Citation Detail Popover
    const onClick = (e: MouseEvent) => {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const citEl = target.closest<HTMLElement>(".ol-nlm-cite-chip:not(.is-nav), .ol-nlm-cite-badge, .ol-inline-citation");
      if (citEl && shell.contains(citEl)) {
        e.preventDefault();
        e.stopPropagation();
        const rawCit = citEl.dataset.citation || citEl.textContent || "";
        const sourceIdx = citEl.dataset.sourceIndex ? Number(citEl.dataset.sourceIndex) : undefined;
        if (rawCit) {
          const items = resolveCitationsForBadge(rawCit, path, sourceIdx);
          if (items.length > 0) {
            // Exact NotebookLM spec: hover shows preview popover; click directly opens source in split tab!
            openCitationSourceInSplit(items[0]);
          }
        }
        return;
      }

      if (target.closest("button, a, .ol-hover-comment-btn, .fg-canvas-pin, .jenni-selection-bar")) return;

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
          const item = resolveCitationFromInline(m[0], path);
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

  const jState = useStore(jenniUi);

  // Sync persistent highlight on `.outline` bullets currently attached as AI Chat context chips
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    const chips = [...jState.contextChips, ...jState.pendingInlineChips];
    const activeIds = new Set<string>();
    for (const ch of chips) {
      if (ch.path && ch.path !== path) continue;
      if (ch.nodeIds) {
        for (const id of ch.nodeIds) activeIds.add(id);
      }
    }
    const syncQuotedRows = () => {
      for (const row of shell.querySelectorAll<HTMLElement>("[data-node-id]")) {
        const id = row.dataset.nodeId ?? "";
        const want = activeIds.has(id);
        if (row.classList.contains("ol-chat-quoted-row") !== want) {
          row.classList.toggle("ol-chat-quoted-row", want);
        }
      }
    };
    syncQuotedRows();
    const mo = new MutationObserver(() => syncQuotedRows());
    mo.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, [jState.contextChips, jState.pendingInlineChips, path, shellRef]);

  // Spotlight Focus mode for `.outline` while an inline Sticky popover is open
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    for (const el of shell.querySelectorAll<HTMLElement>(".ol-spotlight-focus")) {
      el.classList.remove("ol-spotlight-focus");
    }
    if (!notePop) {
      shell.classList.remove("ol-has-spotlight");
      return;
    }
    shell.classList.add("ol-has-spotlight");
    const targetEl = notePop.nodeId
      ? shell.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(notePop.nodeId)}"]`)
      : null;
    if (targetEl) {
      targetEl.classList.add("ol-spotlight-focus");
    }
    return () => {
      shell.classList.remove("ol-has-spotlight");
      if (targetEl) targetEl.classList.remove("ol-spotlight-focus");
    };
  }, [notePop, shellRef]);

  const file = path ? vault.getFileByPath(path) : null;

  return (
    <>
      {/* Right-side Comment button per bullet (shifts cleanly right of any Sticky badge on the same row) */}
      {hoveredRow && !pins.some((p) => p.thread.nodeId === hoveredRow.nodeId) && (() => {
        const badgeOnRow = noteBadges.find((b) => b.nodeId === hoveredRow.nodeId);
        const hoverRight = badgeOnRow ? Math.max(8, badgeOnRow.right - 32) : hoveredRow.right;
        return (
        <div
          className="ol-hover-actions"
          style={{
            top: hoveredRow.top,
            right: hoverRight,
          }}
        >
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
        </div>
        );
      })()}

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

            const handleGenerateIntoOutline = (genMode: "refine" | "continue" = "continue") => {
              const clean = stripInlineRefTokens(currentMemo).trim();
              const sources = Object.values(currentRefs).map((r) => r.label);
              const { draftText, citation, citationId } = buildSlotDraft(
                clean || slotTitle,
                sources,
                genMode === "refine" || Boolean(activeNoteSlot?.revisions.length),
                genMode === "refine" ? notePop.quote : undefined,
              );
              const rec = ensureSavedSlot();
              appendSlotRevision(rec.id, {
                prompt: clean || slotTitle,
                draftText,
                citation,
              });
              setNotePop(null);
              showOutlineGhost({
                nodeId: notePop.nodeId || rec.outlineNodeId,
                slotId: rec.id,
                mode: genMode === "refine" && notePop.quote.trim().length > 0 ? "diff" : "ghost",
                text: draftText,
                citation,
                citationId,
              });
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
                blockText={notePop.quote}
                pagePath={path}
                top={notePop.top}
                left={notePop.left}
                width={notePop.width}
                portalHost={shellRef.current}
                canResolve={Boolean(activeNoteSlot)}
                onToggleExcludeSource={(key) => {
                  const rec = ensureSavedSlot();
                  const cur = new Set(rec.excludedSourceKeys ?? []);
                  if (cur.has(key)) cur.delete(key);
                  else cur.add(key);
                  updateSlotMemoFields(rec.id, { excludedSourceKeys: [...cur] });
                }}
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
                        notice("포스트잇을 완료 처리했습니다. Sticky 완료 히스토리에서 다시 열 수 있어요.");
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
                openNoteForRowEl(rowEl, slot);
              }
            }}
          >
            {num}
          </button>
        );
      })}

      {/* Slim Figma teardrop avatar pin (1 lead avatar + reply count badge) in right gutter */}
      {pins.map(({ thread, top, right }) => {
        const isActive =
          c.selectedThreadId === thread.id ||
          c.activePopover?.threadId === thread.id ||
          c.focusedThreadId === thread.id;
        const leadRole = uniqueRolesOf(thread)[0] ?? "user";
        const replyCount = thread.replies.length;
        return (
          <button
            key={thread.id}
            type="button"
            data-pin-thread={thread.id}
            className={cx(
              "fg-canvas-pin ol-canvas-pin",
              isActive && "is-active",
              c.activePopover?.threadId === thread.id && "is-popover-open",
            )}
            style={{ top, right }}
            title={`${thread.replies[0]?.author ?? "Comment"} (${replyCount})`}
            onClick={(e) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              openThreadPopover(thread.id, { top: r.top, left: r.left, right: r.right, bottom: r.bottom });
            }}
          >
            <span className={cx("fg-avatar", `mod-${leadRole}`, "is-sm")} aria-hidden="true">
              <img src={avatars[leadRole]} alt={leadRole} className="fg-avatar-img" />
            </span>
            {replyCount > 1 && <span className="fg-canvas-pin-count">{replyCount}</span>}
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
              title="포스트잇 없이 선택한 문장을 바로 AI 편집·다듬기"
              onClick={() => {
                const targetNodeId = selBar.nodeId ?? "";
                const origText = selBar.text;
                const top = selBar.top + 44;
                const left = selBar.left;
                setSelBar(null);
                window.dispatchEvent(
                  new CustomEvent("jenni:open-ghost-refine", {
                    detail: {
                      rect: {
                        top,
                        left,
                        width: 520,
                        outlineTarget: {
                          path,
                          nodeId: targetNodeId,
                          text: origText,
                        },
                      },
                    },
                  }),
                );
              }}
            >
              <span>AI 편집</span>
            </button>
            <button
              type="button"
              className="jenni-sel-btn"
              title="이 불릿에 포스트잇 붙이기 (Alt+\)"
              onClick={() => {
                const shell = shellRef.current;
                const rowEl = selBar.nodeId
                  ? shell?.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(selBar.nodeId)}"]`)
                  : shell?.querySelector<HTMLElement>("[data-node-id]");
                setSelBar(null);
                if (rowEl) openNoteForRowEl(rowEl);
              }}
            >
              <StickyNote size={13} />
              <span>포스트잇</span>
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
              <span>코멘트</span>
            </button>
            <button
              type="button"
              className="jenni-sel-btn"
              title="선택한 아웃라인 문장을 AI 채팅창에 인용 첨부"
              onClick={() => {
                addChatContextChip({
                  kind: "bullet",
                  label: file ? file.basename : "아웃라인",
                  path: path || undefined,
                  detail: selBar.text,
                  nodeIds: selBar.nodeId ? [selBar.nodeId] : undefined,
                });
                setSelBar(null);
              }}
            >
              <MessageCircle size={13} />
              <span>채팅에서 인용</span>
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
            <button
              type="button"
              className="jenni-sel-btn"
              title="하이라이트로 수집 (색상 · 메모 · #태그)"
              onClick={() => {
                const popRect = selBarRef.current?.getBoundingClientRect();
                const text = selBar.text;
                window.getSelection()?.removeAllRanges();
                setSelBar(null);
                captureHighlightAndOpenPopover({
                  pdfPath: path || "아웃라인.outline",
                  page: 1,
                  mediaKind: "doc",
                  excerpt: text,
                  anchorRect: popRect
                    ? { top: popRect.top, left: popRect.left, bottom: popRect.bottom, right: popRect.right, width: popRect.width, height: popRect.height }
                    : null,
                });
              }}
            >
              <Highlighter size={13} />
              <span>하이라이트</span>
            </button>
            <span className="jenni-sel-count">{selBar.words}단어</span>
          </div>,
          document.body,
        )}

      {/* Fabric-style `/Type to filter...` gray chip + Slash Command Menu for `.outline` */}
      {olSlash &&
        (() => {
          const quote = getBulletText(olSlash.rowEl);
          const todayIso = new Date().toISOString().slice(0, 10);
          const insertTextAtBullet = (snippet: string) => {
            olSlash.inputEl.focus();
            document.execCommand("insertText", false, snippet);
          };
          const allSlashItems: Array<{
            id: string;
            section: string;
            label: string;
            hint?: string;
            icon: React.ReactNode;
            run: () => void;
          }> = [
            {
              id: "sticky",
              section: "AI · 작성",
              label: "포스트잇",
              hint: "Alt+\\",
              icon: <StickyNote size={14} strokeWidth={1.75} />,
              run: () => openNoteForRowEl(olSlash.rowEl),
            },
            {
              id: "chat-quote",
              section: "AI · 작성",
              label: "채팅에서 인용",
              hint: "Ctrl+L",
              icon: <MessageCircle size={14} strokeWidth={1.75} />,
              run: () => {
                addChatContextChip({
                  kind: "selection",
                  label: file ? file.basename : "아웃라인",
                  path: path || undefined,
                  detail: quote || "빈 불릿",
                  nodeIds: [olSlash.nodeId],
                });
              },
            },
            {
              id: "comment",
              section: "AI · 작성",
              label: "코멘트 남기기",
              hint: "Ctrl+Shift+M",
              icon: <MessageSquarePlus size={14} strokeWidth={1.75} />,
              run: () => {
                const r = olSlash.rowEl.getBoundingClientRect();
                openNewCommentPopover({
                  pagePath: path,
                  targetKind: "node",
                  nodeId: olSlash.nodeId,
                  quote: quote || "빈 불릿",
                  rect: { top: r.top, left: r.left, right: r.right, bottom: r.bottom },
                });
              },
            },
            {
              id: "highlight",
              section: "AI · 작성",
              label: "하이라이트",
              hint: "H",
              icon: <Highlighter size={14} strokeWidth={1.75} />,
              run: () => {
                const excerpt = quote || "아웃라인 발췌";
                const r = olSlash.rowEl.getBoundingClientRect();
                captureHighlightAndOpenPopover({
                  pdfPath: path || "아웃라인.outline",
                  page: 1,
                  mediaKind: "doc",
                  title: excerpt.slice(0, 48),
                  excerpt,
                  anchorRect: { top: r.top, left: r.left, bottom: r.bottom, right: r.right },
                });
              },
            },
            {
              id: "ai-edit",
              section: "AI · 작성",
              label: "AI 편집",
              icon: <Pencil size={14} strokeWidth={1.75} />,
              run: () => {
                const r = olSlash.rowEl.getBoundingClientRect();
                window.dispatchEvent(
                  new CustomEvent("jenni:open-ghost-refine", {
                    detail: {
                      rect: {
                        top: Math.round(r.bottom + 10),
                        left: Math.round(Math.max(16, r.left)),
                        width: Math.max(480, Math.min(680, Math.round(r.width || 560))),
                        outlineTarget: {
                          path,
                          nodeId: olSlash.nodeId,
                          text: quote,
                        },
                      },
                    },
                  }),
                );
              },
            },
            {
              id: "today",
              section: "블록",
              label: `오늘 날짜 (${todayIso})`,
              icon: <Calendar size={14} strokeWidth={1.75} />,
              run: () => insertTextAtBullet(todayIso),
            },
            {
              id: "quote",
              section: "블록",
              label: "인용구",
              icon: <Quote size={14} strokeWidth={1.75} />,
              run: () => insertTextAtBullet("> "),
            },
            {
              id: "divider",
              section: "블록",
              label: "구분선",
              icon: <Minus size={14} strokeWidth={1.75} />,
              run: () => insertTextAtBullet("---"),
            },
          ];
          const q = olSlash.query.trim().toLowerCase();
          const filtered = q
            ? allSlashItems.filter((it) => it.label.toLowerCase().includes(q) || it.section.toLowerCase().includes(q))
            : allSlashItems;
          const clampedIdx = Math.min(olSlash.activeIdx, Math.max(0, filtered.length - 1));

          return createPortal(
            <div
              ref={olSlashRef}
              className="ol-slash-wrap"
              style={{ top: olSlash.top, left: olSlash.left }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="ol-slash-chip">
                <span className="ol-slash-prefix">/</span>
                <input
                  ref={olSlashFilterRef}
                  type="text"
                  className="ol-slash-input"
                  placeholder="명령어 검색..."
                  value={olSlash.query}
                  onChange={(e) =>
                    setOlSlash((prev) => (prev ? { ...prev, query: e.target.value, activeIdx: 0 } : null))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setOlSlash(null);
                      olSlash.inputEl.focus();
                    } else if (e.key === "Backspace" && olSlash.query === "") {
                      e.preventDefault();
                      setOlSlash(null);
                      olSlash.inputEl.focus();
                    } else if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setOlSlash((prev) =>
                        prev ? { ...prev, activeIdx: (prev.activeIdx + 1) % Math.max(1, filtered.length) } : null,
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setOlSlash((prev) =>
                        prev
                          ? {
                              ...prev,
                              activeIdx: (prev.activeIdx - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length),
                            }
                          : null,
                      );
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      const chosen = filtered[clampedIdx];
                      setOlSlash(null);
                      chosen?.run();
                    }
                  }}
                />
              </div>
              <div className="ol-slash-menu" role="menu">
                {filtered.length === 0 ? (
                  <div className="ol-slash-empty">일치하는 명령어가 없습니다</div>
                ) : (
                  filtered.map((it, idx) => {
                    const showSection = idx === 0 || filtered[idx - 1]?.section !== it.section;
                    return (
                      <div key={it.id}>
                        {showSection && <div className="ol-slash-section">{it.section}</div>}
                        <button
                          type="button"
                          role="menuitem"
                          className={cx("ol-slash-item", idx === clampedIdx && "is-active")}
                          onMouseEnter={() =>
                            setOlSlash((prev) => (prev ? { ...prev, activeIdx: idx } : null))
                          }
                          onClick={() => {
                            setOlSlash(null);
                            it.run();
                          }}
                        >
                          <span className="ol-slash-glyph">{it.icon}</span>
                          <span className="ol-slash-label">{it.label}</span>
                          {it.hint && (
                            <span className={cx("fb-kbd-group", idx === clampedIdx && "is-on-dark")}>
                              {it.hint.split("+").map((k, kIdx) => (
                                <span key={`${k}-${kIdx}`} className="fb-kbd-wrap">
                                  {kIdx > 0 && <span className="fb-kbd-plus">+</span>}
                                  <kbd className="fb-kbd">{k}</kbd>
                                </span>
                              ))}
                            </span>
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>,
            document.body,
          );
        })()}
    </>
  );
}
