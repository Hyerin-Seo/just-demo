import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, X } from "lucide-react";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  embedFor,
  ghostSuggestionField,
  renderPdfCover,
  setGhostSuggestion,
  setInlineDiff,
  setLiveEditZone,
} from "@just-demo/editor";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, useStore, vault } from "../app/store";
import { DUMMY_CITATIONS } from "./dummy-data";
import {
  HARVEST_CLIP_MIME,
  clearActiveHarvestDrag,
  setActiveHarvestDrag,
  type HarvestClipDragPayload,
} from "./doc-library-store";
import { jenniUi, openFileBeside, openSourceReader, openWebBeside } from "./store";
import { triggerGhostAtCursor } from "./useInlineGhost";
import { InlineNotePopover, type NoteGenerateMode } from "./InlineNotePopover";
import { useTabVisible } from "./useTracking";
import {
  appendSlotRevision,
  closeSlotMemoPopover,
  deleteSlotMemo,
  findSlotForLine,
  hydrateSlotsFromOutline,
  parseInlineRefIds,
  resolveSlotMemo,
  saveSlotMemo,
  slotMemoStore,
  stripInlineRefTokens,
  updateSlotMemoFields,
  type InlinePromptRef,
  type SlotMemoRecord,
} from "./slot-memo-store";

interface ActiveCardState {
  lineNo: number;
  lineTop: number;
  lineHeight: number;
  screenTop: number;
  screenLeft: number;
  screenWidth: number;
  slotId: string | null;
  portalHost: HTMLElement;
  mode?: "note" | "rewrite";
  selection?: { from: number; to: number; text: string };
  includedSlotIds?: string[];
}

export function buildSlotDraft(
  memo: string,
  sources: string[],
  isRefinement: boolean,
  originalText?: string,
): { draftText: string; citation?: string; citationId?: string } {
  const cleanMemo = stripInlineRefTokens(memo)
    .split("\n")
    .filter((l) => !/^\s*[-*•]\s*\[[xX]\]/.test(l))
    .map((l) => l.replace(/^\s*[-*•]\s*(?:\[\s\]\s*)?/, "").trim())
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
  const topic = cleanMemo || (firstSource ? `${firstSource.replace(/\.[^.]+$/, "")}의 핵심 내용` : "핵심 논지");
  const cleanOrig = (originalText ?? "")
    .replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s*(?:\[.\]\s*)?/, "")
    .trim();

  let draftText: string;
  if (isRefinement && cleanOrig.length >= 8) {
    // Realistic in-place refinement: keep the lead of the original sentence and refine the tail so word-level Diff highlights only changed words!
    const words = cleanOrig.split(/\s+/);
    const keepCount = Math.max(2, Math.floor(words.length * 0.65));
    const kept = words.slice(0, keepCount).join(" ");
    draftText = `${kept} — ${topic} 관점을 반영해 근거와 표현을 더 명확하게 다듬었습니다.`;
  } else if (isRefinement) {
    draftText = `${topic}을(를) 반영해 핵심 주장과 근거를 더 명확하고 간결하게 다듬어 연결합니다`;
  } else {
    draftText = `${topic}을(를) 바탕으로 핵심 기준과 실행 절차를 명확히 정리하고, 독자가 바로 검증할 수 있도록 근거를 연결합니다`;
  }

  const citation =
    sources.length > 1
      ? `[1..${sources.length}]`
      : sources.length === 1 || matchedCit
        ? "[1]"
        : undefined;
  return { draftText, citation, citationId: matchedCit?.id };
}

export function previewDraftAsGhost(
  lineNo: number,
  draftText: string,
  citation?: string,
  citationId?: string,
  opts?: { silent?: boolean; sourceBadge?: string; sourceBadgeTitle?: string; sourceSlotId?: string; sourcePath?: string },
) {
  const view = activeEditor.api?.getEditorView();
  if (!view) return;
  const doc = view.state.doc;
  const clampedLine = Math.max(1, Math.min(lineNo, doc.lines));
  const line = doc.line(clampedLine);
  const pos = line.to;
  const needsSpace = line.text.length > 0 && !line.text.endsWith(" ");
  const curGhost = view.state.field(ghostSuggestionField, false);
  const prevVariants =
    curGhost && curGhost.pos === pos
      ? curGhost.variants && curGhost.variants.length > 0
        ? curGhost.variants
        : [
            {
              text: curGhost.text,
              citation: curGhost.citation,
              citationId: curGhost.citationId,
              sourceBadge: curGhost.sourceBadge,
              sourceBadgeTitle: curGhost.sourceBadgeTitle,
              sourceSlotId: curGhost.sourceSlotId,
              sourcePath: curGhost.sourcePath,
            },
          ]
      : [];
  const nextText = (needsSpace ? " " : "") + draftText;
  const nextVariant = {
    text: nextText,
    citation,
    citationId,
    sourceBadge: opts?.sourceBadge ?? "포스트잇 1건",
    sourceBadgeTitle: opts?.sourceBadgeTitle,
    sourceSlotId: opts?.sourceSlotId,
    sourcePath: opts?.sourcePath,
  };
  const allVariants = [...prevVariants, nextVariant];

  view.dispatch({
    selection: EditorSelection.cursor(pos),
    effects: [
      setGhostSuggestion.of({
        pos,
        text: nextText,
        citation,
        citationId,
        authorLabel: "AI 제안",
        sourceBadge: nextVariant.sourceBadge,
        sourceBadgeTitle: nextVariant.sourceBadgeTitle,
        sourceSlotId: nextVariant.sourceSlotId,
        sourcePath: nextVariant.sourcePath,
        variants: allVariants.length > 1 ? allVariants : undefined,
        variantIndex: allVariants.length > 1 ? allVariants.length - 1 : undefined,
      }),
      EditorView.scrollIntoView(pos, { y: "center" }),
    ],
  });
  if (!opts?.silent) {
    view.focus();
    notice("포스트잇 내용으로 회색 AI 제안을 띄웠습니다 — Tab/→ 또는 [수락]으로 반영");
  }
}

export function previewDraftAsDiff(
  lineNo: number,
  draftText: string,
  citation?: string,
  citationId?: string,
  opts?: { sourceBadge?: string; sourceBadgeTitle?: string; sourceSlotId?: string; sourcePath?: string },
) {
  const view = activeEditor.api?.getEditorView();
  if (!view) return;
  const doc = view.state.doc;
  const clampedLine = Math.max(1, Math.min(lineNo, doc.lines));
  const line = doc.line(clampedLine);
  // Keep leading markdown list/heading/blockquote prefix intact so Diff only replaces the sentence body
  const prefixMatch = line.text.match(/^(\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s*(?:\[.\]\s*)?)/);
  const prefixLen = prefixMatch ? prefixMatch[1].length : 0;
  const from = line.from + prefixLen;
  const to = line.to;
  const original = line.text.slice(prefixLen).trim();
  if (!original) {
    previewDraftAsGhost(lineNo, draftText, citation, citationId, opts);
    return;
  }
  const replacement = citation ? `${draftText} ${citation}` : draftText;
  view.dispatch({
    effects: [
      setGhostSuggestion.of(null),
      setInlineDiff.of({
        from,
        to,
        original,
        replacement,
        onAccept: () => notice("포스트잇 내용으로 다듬은 결과를 본문에 반영했습니다"),
        onSwitchToContinue: () => previewDraftAsGhost(lineNo, draftText, citation, citationId, opts),
      }),
      EditorView.scrollIntoView(from, { y: "center" }),
    ],
  });
  view.focus();
  notice("기존 블록을 포스트잇 내용으로 다듬어 인라인 Diff로 띄웠습니다 — [수락] 또는 [이어쓰기]로 전환");
}

/**
 * Single unified Figma-minimal "빈칸 채우기" card + quiet right-margin `메모` chips.
 * Clicking `빈칸 채우기` OR clicking a line's `메모` chip opens the EXACT SAME single-input card,
 * with `전체 보기 ↗` (.outline split zoom) available from the very first moment.
 */
export function EditorSlotMemoLayer({
  path,
  shellRef,
}: {
  path: string;
  shellRef: React.RefObject<HTMLDivElement | null>;
}) {
  const s = useStore(slotMemoStore);
  const j = useStore(jenniUi);
  const [card, setCard] = useState<ActiveCardState | null>(null);
  const [emptyHint, setEmptyHint] = useState<{
    top: number;
    left: number;
    height: number;
    isEmptyLine: boolean;
    portalHost: HTMLElement;
  } | null>(null);
  const [text, setText] = useState("");
  const [draftRefs, setDraftRefs] = useState<Record<string, InlinePromptRef>>({});
  const tabVisible = useTabVisible();
  const [footnotes, setFootnotes] = useState<{
    portalHost: HTMLElement;
    groups: Array<{
      lineNo: number;
      top: number;
      left: number;
      items: Array<{ slot: SlotMemoRecord; num: number }>;
    }>;
  } | null>(null);
  const [openInlineNoteId, setOpenInlineNoteId] = useState<string | null>(null);
  const [scrollTick, setScrollTick] = useState(0);
  const [hoveredSlotId, setHoveredSlotId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; name: string } | null>(null);
  const [graySpanRects, setGraySpanRects] = useState<
    Array<{ top: number; left: number; width: number; height: number }>
  >([]);
  const inlineNoteRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const pageSlots = useMemo(
    () => s.slots.filter((sl) => sl.pagePath === path && !sl.resolved),
    [s.slots, path],
  );

  useEffect(() => {
    hydrateSlotsFromOutline(path);
  }, [path]);

  // Ephemeral Sticky Notes: auto-delete any sticky note whose anchored text/block was deleted from the document
  useEffect(() => {
    let timer: number | null = null;
    const pruneOrphanedStickies = () => {
      const f = vault.getFileByPath(path);
      if (!f) return;
      const full = vault.read(f);
      const lines = full.split("\n");
      const activeSlots = slotMemoStore
        .get()
        .slots.filter((sl) => sl.pagePath === path && !sl.resolved);
      if (activeSlots.length === 0) return;

      for (const slot of activeSlots) {
        // Don't prune a sticky while the user is actively editing its card
        if (card && (card.slotId === slot.id || card.lineNo === slot.lineNo)) continue;
        const latestDraft = slot.revisions[slot.revisions.length - 1]?.draftText ?? "";
        const rawAnchor = (latestDraft || slot.anchorSnippet || "").trim();
        const cleanAnchor = rawAnchor
          .replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s*(?:\[.\]\s*)?/, "")
          .trim();
        const hadRealAnchor = Boolean(cleanAnchor.length >= 2 && !/^L\d+$/.test(rawAnchor));

        if (hadRealAnchor) {
          const needle = cleanAnchor.slice(0, 14).trim();
          if (needle.length >= 4 && full.includes(needle)) continue;
          const lineRaw = lines[slot.lineNo - 1] ?? "";
          const lineBody = lineRaw
            .replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6}|>)\s*(?:\[.\]\s*)?/, "")
            .trim();
          if (slot.lineNo > lines.length || lineBody.length === 0) {
            deleteSlotMemo(slot.id);
            if (openInlineNoteId === slot.id) setOpenInlineNoteId(null);
          }
        } else if (slot.lineNo > lines.length) {
          deleteSlotMemo(slot.id);
          if (openInlineNoteId === slot.id) setOpenInlineNoteId(null);
        }
      }
    };

    const unsub = vault.subscribe((e) => {
      if (e.type !== "modify" || e.file.path !== path) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(pruneOrphanedStickies, 280);
    });
    return () => {
      unsub();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [path, card, openInlineNoteId]);
  const activeSlot = useMemo(() => {
    if (!card) return null;
    if (card.slotId) return pageSlots.find((sl) => sl.id === card.slotId) ?? null;
    return pageSlots.find((sl) => sl.lineNo === card.lineNo) ?? null;
  }, [card, pageSlots]);

  const closeCard = () => {
    setCard(null);
    closeSlotMemoPopover();
  };

  const openCardForLine = (
    lineNo: number,
    existingSlot?: SlotMemoRecord | null,
    extra?: {
      mode?: "note" | "rewrite";
      selection?: { from: number; to: number; text: string };
      includedSlotIds?: string[];
    },
  ) => {
    const shell = shellRef.current;
    const cmDom = shell?.querySelector<HTMLElement>(".cm-editor");
    const view = cmDom ? EditorView.findFromDOM(cmDom) : activeEditor.api?.getEditorView();
    if (!view) return;
    const clamped = Math.max(1, Math.min(lineNo, view.state.doc.lines));
    const line = view.state.doc.line(clamped);
    const lb = view.lineBlockAt(line.from);
    const offsetTop = view.contentDOM.offsetTop || 0;
    const lineTop = Math.round(offsetTop + lb.top);
    const lineHeight = Math.max(22, Math.round(lb.height));

    const hostRect = view.scrollDOM.getBoundingClientRect();
    const contentRect = view.contentDOM.getBoundingClientRect();
    const padL = parseFloat(window.getComputedStyle(view.contentDOM).paddingLeft) || 0;
    const padR = parseFloat(window.getComputedStyle(view.contentDOM).paddingRight) || 0;
    const colLeft = Math.round(contentRect.left - hostRect.left + view.scrollDOM.scrollLeft + padL);
    const colWidth = Math.max(360, Math.round(contentRect.width - padL - padR));
    const docTop = Math.round(lineTop + lineHeight + 12);

    setOpenInlineNoteId(null);
    setText(existingSlot?.memo ?? "");
    setDraftRefs(existingSlot?.inlineRefs ?? {});
    slotMemoStore.set({ activeSlotId: existingSlot?.id ?? null });
    setCard({
      lineNo: clamped,
      lineTop,
      lineHeight,
      screenTop: docTop,
      screenLeft: colLeft,
      screenWidth: colWidth,
      slotId: existingSlot?.id ?? null,
      portalHost: view.scrollDOM,
      mode: extra?.mode,
      selection: extra?.selection,
      includedSlotIds: extra?.includedSlotIds,
    });
    window.requestAnimationFrame(() => {
      const editable = cardRef.current?.querySelector<HTMLElement>('[contenteditable="true"]');
      editable?.focus();
    });
  };

  // Activate Apple Spotlight Focus mode (dim other paragraphs to 0.28) while an inline Sticky popover is open
  useEffect(() => {
    const view = activeEditor.api?.getEditorView();
    if (!view) return;
    if (!card) {
      if (!jenniUi.get().ghostRefineOpen) {
        view.dispatch({ effects: setLiveEditZone.of(null) });
      }
      return;
    }
    const docLen = view.state.doc.length;
    if (card.selection) {
      const from = Math.max(0, Math.min(card.selection.from, docLen));
      const to = Math.max(from, Math.min(card.selection.to, docLen));
      view.dispatch({
        effects: setLiveEditZone.of({ from, to, originalText: card.selection.text }),
      });
    } else if (card.lineNo >= 1 && card.lineNo <= view.state.doc.lines) {
      const line = view.state.doc.line(card.lineNo);
      view.dispatch({
        effects: setLiveEditZone.of({ from: line.from, to: line.to, originalText: line.text }),
      });
    }
    return () => {
      if (!jenniUi.get().ghostRefineOpen) {
        const v = activeEditor.api?.getEditorView();
        if (v) v.dispatch({ effects: setLiveEditZone.of(null) });
      }
    };
  }, [card]);

  // Listen to 메모/이어쓰기(V2) & Notes tab clicks (Alt+\ is handled cleanly in useInlineGhost.ts)
  useEffect(() => {
    const openAtCursor = (e?: Event) => {
      const container = shellRef.current;
      const view = activeEditor.api?.getEditorView();
      if (!container || !view || !container.contains(view.dom)) return;

      const detail = (
        e as
          | CustomEvent<{
              lineNo?: number;
              slotId?: string;
              mode?: "note" | "rewrite";
              selection?: { from: number; to: number; text: string };
              includedSlotIds?: string[];
            }>
          | undefined
      )?.detail;
      if (detail?.lineNo || detail?.slotId) {
        const existing = slotMemoStore
          .get()
          .slots.find((sl) => (detail.slotId ? sl.id === detail.slotId : sl.pagePath === path && sl.lineNo === detail.lineNo));
        let targetLine = detail.lineNo ?? existing?.lineNo ?? 1;
        // Re-verify line by matching text if the saved line number was stale or inside frontmatter
        if (existing) {
          const full = view.state.doc.toString();
          const latestDraft = existing.revisions[existing.revisions.length - 1]?.draftText ?? "";
          const needle = (latestDraft || existing.anchorSnippet || "").slice(0, 20).trim();
          if (needle.length >= 6) {
            const idx = full.indexOf(needle);
            if (idx >= 0) targetLine = view.state.doc.lineAt(idx).number;
          }
        }
        const clamped = Math.max(1, Math.min(targetLine, view.state.doc.lines));
        const line = view.state.doc.line(clamped);
        if (!detail.selection) {
          view.dispatch({
            selection: EditorSelection.cursor(line.to),
            effects: EditorView.scrollIntoView(line.from, { y: "center" }),
          });
        }
        // Wait for CM6 layout after scrollIntoView so lineBlockAt has exact measured height
        window.setTimeout(() => {
          const slotForCard = detail.mode === "note" || detail.mode === "rewrite" ? null : (existing ?? null);
          openCardForLine(clamped, slotForCard, {
            mode: detail.mode,
            selection: detail.selection,
            includedSlotIds: detail.includedSlotIds,
          });
        }, 40);
        return;
      }

      const sel = view.state.selection.main;
      let pos = sel.to;
      let line = view.state.doc.lineAt(pos);
      if (pos === line.from && /^#{1,6}\s/.test(line.text) && line.number > 1) {
        const prev = view.state.doc.line(line.number - 1);
        if (/^(?:\s*|(?:[-*+]|\d+[.)])\s*)$/.test(prev.text)) {
          line = prev;
          pos = prev.to;
        }
      }

      const existing = findSlotForLine(path, line.number, line.text);
      const slotForCard = detail?.mode === "note" || detail?.mode === "rewrite" ? null : existing;
      openCardForLine(line.number, slotForCard, {
        mode: detail?.mode,
        selection: detail?.selection,
        includedSlotIds: detail?.includedSlotIds,
      });
    };

    const onAltBackslash = (e: KeyboardEvent) => {
      if (!(e.altKey && (e.key === "\\" || e.code === "Backslash"))) return;
      const container = shellRef.current;
      const view = activeEditor.api?.getEditorView();
      if (!container || !view || !container.contains(view.dom)) return;
      e.preventDefault();
      e.stopPropagation();

      const sel = view.state.selection.main;
      if (!sel.empty) {
        const startLine = view.state.doc.lineAt(sel.from).number;
        const endLine = view.state.doc.lineAt(sel.to).number;
        const selectedText = view.state.sliceDoc(sel.from, sel.to).trim();
        const existingInRange = slotMemoStore
          .get()
          .slots.find(
            (sl) =>
              sl.pagePath === path &&
              !sl.resolved &&
              sl.lineNo >= startLine &&
              sl.lineNo <= endLine,
          );
        if (existingInRange) {
          openCardForLine(existingInRange.lineNo, existingInRange);
        } else {
          openCardForLine(endLine, null, {
            mode: "rewrite",
            selection: { from: sel.from, to: sel.to, text: selectedText },
          });
        }
        return;
      }

      openAtCursor();
    };

    window.addEventListener("jenni:open-slot-fill", openAtCursor);
    window.addEventListener("keydown", onAltBackslash, true);
    return () => {
      window.removeEventListener("jenni:open-slot-fill", openAtCursor);
      window.removeEventListener("keydown", onAltBackslash, true);
    };
  }, [path, shellRef]);

  // Keep card position synced with editor scroll so it never floats detached on screen
  useEffect(() => {
    if (!card) return;
    const el = card.portalHost;
    const onScroll = () => setScrollTick((t) => t + 1);
    el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [card]);

  // Close unified card on outside click / Escape
  useEffect(() => {
    if (!card) return;
    const onDown = (e: MouseEvent) => {
      if (lightbox) return;
      if (document.querySelector(".modal-container, .prompt, .suggestion-container")) return;
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (cardRef.current?.contains(t)) return;
      if (t.closest(".gb-note-slot-card, .nlm-fn-popover, .ip-mention-pop, .nlm-lightbox-backdrop, .modal-container, .prompt")) return;
      closeCard();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !lightbox && !document.querySelector(".modal-container, .prompt")) closeCard();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [card, lightbox]);

  // Show compact inline trigger right behind the cursor on empty lines ("이어쓰기") OR sentence ends (compact "→" icon)
  useEffect(() => {
    if (!tabVisible || card) {
      setEmptyHint(null);
      return;
    }
    const syncEmptyHint = () => {
      const shell = shellRef.current;
      const cmDom = shell?.querySelector<HTMLElement>(".cm-editor");
      const view = cmDom ? EditorView.findFromDOM(cmDom) : null;
      if (!view || !view.hasFocus) {
        setEmptyHint(null);
        return;
      }
      if (view.state.field(ghostSuggestionField, false)) {
        setEmptyHint(null);
        return;
      }
      const sel = view.state.selection.main;
      if (!sel.empty) {
        setEmptyHint(null);
        return;
      }
      const line = view.state.doc.lineAt(sel.head);
      // Show on empty lines OR at the very end of a non-heading text line
      if (sel.head !== line.to) {
        setEmptyHint(null);
        return;
      }
      const trimmed = line.text.trim();
      const isEmptyLine = trimmed === "";
      if (!isEmptyLine && (/^#{1,6}\s/.test(trimmed) || /^```/.test(trimmed) || trimmed === "---")) {
        setEmptyHint(null);
        return;
      }

      const scrollRect = view.scrollDOM.getBoundingClientRect();
      const scrollTop = view.scrollDOM.scrollTop;
      const scrollLeft = view.scrollDOM.scrollLeft;

      if (isEmptyLine) {
        const lb = view.lineBlockAt(line.from);
        const offsetTop = view.contentDOM.offsetTop || 0;
        const contentRect = view.contentDOM.getBoundingClientRect();
        const padLeft = parseFloat(window.getComputedStyle(view.contentDOM).paddingLeft) || 0;
        const left = Math.max(0, Math.round(contentRect.left - scrollRect.left + padLeft + 6));
        setEmptyHint({
          top: Math.round(offsetTop + lb.top),
          left,
          height: Math.max(22, Math.round(lb.height)),
          isEmptyLine: true,
          portalHost: view.scrollDOM,
        });
      } else {
        const coords = view.coordsAtPos(sel.head);
        if (!coords) {
          setEmptyHint(null);
          return;
        }
        const top = Math.round(coords.top - scrollRect.top + scrollTop);
        let left = Math.round(coords.right - scrollRect.left + scrollLeft + 8);
        // If this line has inline footnotes, place the arrow 6px to the right of the last footnote badge
        const fnGroupEl = view.scrollDOM.querySelector<HTMLElement>(
          `.fg-note-footnote-group[data-footnote-line="${line.number}"]`,
        );
        if (fnGroupEl) {
          const fnRect = fnGroupEl.getBoundingClientRect();
          left = Math.max(left, Math.round(fnRect.right - scrollRect.left + scrollLeft + 6));
        }
        const height = Math.max(20, Math.round(coords.bottom - coords.top));
        setEmptyHint({
          top,
          left,
          height,
          isEmptyLine: false,
          portalHost: view.scrollDOM,
        });
      }
    };

    const rafSync = () => window.requestAnimationFrame(syncEmptyHint);
    const shell = shellRef.current;
    shell?.addEventListener("mouseup", rafSync);
    shell?.addEventListener("keyup", rafSync);
    shell?.addEventListener("focusin", rafSync);
    shell?.addEventListener("focusout", rafSync);
    document.addEventListener("selectionchange", rafSync);
    window.addEventListener("jenni:ghost-accepted", rafSync);
    rafSync();

    return () => {
      shell?.removeEventListener("mouseup", rafSync);
      shell?.removeEventListener("keyup", rafSync);
      shell?.removeEventListener("focusin", rafSync);
      shell?.removeEventListener("focusout", rafSync);
      document.removeEventListener("selectionchange", rafSync);
      window.removeEventListener("jenni:ghost-accepted", rafSync);
    };
  }, [tabVisible, card, shellRef, path]);

  // Render clean iAsk-style superscript footnote markers `[1] [2]` inline at the end of each linked line
  useEffect(() => {
    if (!tabVisible) return;
    const syncFootnotes = () => {
      const shell = shellRef.current;
      const cmDom = shell?.querySelector<HTMLElement>(".cm-editor");
      const view = cmDom ? EditorView.findFromDOM(cmDom) : activeEditor.api?.getEditorView();
      if (!view || (shell && !shell.contains(view.dom)) || pageSlots.length === 0) {
        setFootnotes(null);
        return;
      }

      const full = view.state.doc.toString();
      const scrollRect = view.scrollDOM.getBoundingClientRect();
      const scrollTop = view.scrollDOM.scrollTop;
      const scrollLeft = view.scrollDOM.scrollLeft;

      const byLine = new Map<number, Array<{ slot: SlotMemoRecord; num: number }>>();
      pageSlots.forEach((slot, idx) => {
        let targetLine = slot.lineNo;
        const latestDraft = slot.revisions[slot.revisions.length - 1]?.draftText ?? "";
        const needle = (latestDraft || slot.anchorSnippet || "").slice(0, 20).trim();
        if (needle.length >= 6) {
          const posIdx = full.indexOf(needle);
          if (posIdx >= 0) targetLine = view.state.doc.lineAt(posIdx).number;
        }
        const clamped = Math.max(1, Math.min(targetLine, view.state.doc.lines));
        const list = byLine.get(clamped) ?? [];
        list.push({ slot, num: idx + 1 });
        byLine.set(clamped, list);
      });

      const groups: Array<{
        lineNo: number;
        top: number;
        left: number;
        items: Array<{ slot: SlotMemoRecord; num: number }>;
      }> = [];

      for (const [lineNo, items] of byLine.entries()) {
        const line = view.state.doc.line(lineNo);
        const coords = view.coordsAtPos(line.to);
        if (coords) {
          const top = Math.round(coords.top - scrollRect.top + scrollTop - 3);
          const maxLeft = Math.round(
            (view.contentDOM.offsetLeft || 0) + (view.contentDOM.clientWidth || 520) - 6,
          );
          const left = Math.min(maxLeft, Math.round(coords.right - scrollRect.left + scrollLeft + 4));
          groups.push({ lineNo, top, left, items });
        } else {
          const lb = view.lineBlockAt(line.from);
          const top = Math.round((view.contentDOM.offsetTop || 0) + lb.top + 1);
          const left = Math.round(
            (view.contentDOM.offsetLeft || 0) + (view.contentDOM.clientWidth || 520) + 4,
          );
          groups.push({ lineNo, top, left, items });
        }
      }

      setFootnotes((prev) => {
        const same =
          prev?.portalHost === view.scrollDOM &&
          prev.groups.length === groups.length &&
          prev.groups.every((p, i) => {
            const n = groups[i];
            return (
              p.lineNo === n.lineNo &&
              p.top === n.top &&
              p.left === n.left &&
              p.items.length === n.items.length &&
              p.items.every((it, k) => it.slot === n.items[k].slot && it.num === n.items[k].num)
            );
          });
        return same ? prev : { portalHost: view.scrollDOM, groups };
      });
    };

    syncFootnotes();
    const shell = shellRef.current;
    const cmDom = shell?.querySelector<HTMLElement>(".cm-editor");
    const view = cmDom ? EditorView.findFromDOM(cmDom) : activeEditor.api?.getEditorView();
    const scrollEl = view?.scrollDOM;

    const onJump = () => {
      syncFootnotes();
      window.setTimeout(syncFootnotes, 90);
    };

    const onScrollSync = () => {
      syncFootnotes();
      setScrollTick((t) => t + 1);
    };

    scrollEl?.addEventListener("scroll", onScrollSync, { passive: true });
    window.addEventListener("resize", onScrollSync);
    window.addEventListener("jenni:highlight-slot-line", onJump);
    const id = window.setInterval(syncFootnotes, 1000);
    return () => {
      scrollEl?.removeEventListener("scroll", onScrollSync);
      window.removeEventListener("resize", onScrollSync);
      window.removeEventListener("jenni:highlight-slot-line", onJump);
      window.clearInterval(id);
    };
  }, [pageSlots, path, shellRef, tabVisible]);

  // Listen for sidebar Note clicks (open inline popover) & zoom-in (close inline popover) — exact Comments parity
  useEffect(() => {
    const onOpenInline = (e: Event) => {
      const d = (e as CustomEvent<{ slotId?: string; path?: string }>).detail;
      if (!d?.slotId || (d.path && d.path !== path)) return;
      setOpenInlineNoteId(d.slotId);
    };
    const onCloseInline = () => setOpenInlineNoteId(null);
    window.addEventListener("jenni:open-inline-note", onOpenInline);
    window.addEventListener("jenni:close-inline-note", onCloseInline);
    return () => {
      window.removeEventListener("jenni:open-inline-note", onOpenInline);
      window.removeEventListener("jenni:close-inline-note", onCloseInline);
    };
  }, [path]);

  // Close lightbox on Escape
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [lightbox]);

  // Close inline note popover on outside click / Escape
  useEffect(() => {
    if (!openInlineNoteId) return;
    const onDown = (e: MouseEvent) => {
      if (lightbox) return;
      if (document.querySelector(".modal-container, .prompt, .suggestion-container")) return;
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (inlineNoteRef.current?.contains(t)) return;
      if (t.closest(".fg-note-footnote, .jn-sp-collapsed-row, .jn-sp-card-title-btn, .ip-mention-pop, .nlm-lightbox-backdrop, .modal-container, .prompt")) return;
      setOpenInlineNoteId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !lightbox && !document.querySelector(".modal-container, .prompt")) setOpenInlineNoteId(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openInlineNoteId, lightbox]);

  const zoomNoteInSidebar = (slot: SlotMemoRecord) => {
    setOpenInlineNoteId(null);
    slotMemoStore.set({ activeSlotId: slot.id });
    window.dispatchEvent(
      new CustomEvent("jenni:open-note-detail", {
        detail: { slotId: slot.id, path, zoom: true },
      }),
    );
  };

  const activeInlineAnchor = useMemo(() => {
    if (!openInlineNoteId || !footnotes) return null;
    const hostRect = footnotes.portalHost.getBoundingClientRect();
    const scrollTop = footnotes.portalHost.scrollTop;
    const scrollLeft = footnotes.portalHost.scrollLeft;
    const cmContent = shellRef.current?.querySelector<HTMLElement>(".cm-content");
    const contentRect = cmContent?.getBoundingClientRect();
    const padL = cmContent ? parseFloat(window.getComputedStyle(cmContent).paddingLeft) || 0 : 0;
    const padR = cmContent ? parseFloat(window.getComputedStyle(cmContent).paddingRight) || 0 : 0;
    const colWidth = contentRect ? Math.max(360, Math.round(contentRect.width - padL - padR)) : 560;
    const colLeft = contentRect
      ? Math.round(contentRect.left - hostRect.left + scrollLeft + padL)
      : 24;
    for (const g of footnotes.groups) {
      const found = g.items.find((it) => it.slot.id === openInlineNoteId);
      if (found) {
        // Document-space coordinates inside view.scrollDOM (scrolls natively with the sentence!)
        let docBottom = g.top + 22;
        const ghostEl = shellRef.current?.querySelector<HTMLElement>(".cm-ghost-inline");
        if (ghostEl) {
          const gr = ghostEl.getBoundingClientRect();
          const ghostDocTop = gr.top - hostRect.top + scrollTop;
          const ghostDocBottom = gr.bottom - hostRect.top + scrollTop;
          if (ghostDocTop >= g.top - 36 && ghostDocTop <= g.top + 48) {
            docBottom = Math.max(docBottom, ghostDocBottom);
          }
        }
        const cmDom = shellRef.current?.querySelector<HTMLElement>(".cm-editor");
        const view = cmDom ? EditorView.findFromDOM(cmDom) : activeEditor.api?.getEditorView();
        const blockText =
          view && g.lineNo >= 1 && g.lineNo <= view.state.doc.lines
            ? view.state.doc.line(g.lineNo).text
            : "";
        return {
          slot: found.slot,
          num: found.num,
          lineNo: g.lineNo,
          blockText,
          top: Math.round(docBottom + 12),
          left: colLeft,
          width: colWidth,
          portalHost: footnotes.portalHost,
        };
      }
    }
    return null;
  }, [openInlineNoteId, footnotes, shellRef]);

  // Highlight the exact sentence/phrase generated by the currently selected footnote/note in soft neutral gray
  const highlightedSlotId = hoveredSlotId ?? openInlineNoteId ?? s.activeSlotId;
  useEffect(() => {
    const computeGraySpan = () => {
      if (!highlightedSlotId) {
        setGraySpanRects([]);
        return;
      }
      const slot = pageSlots.find((sl) => sl.id === highlightedSlotId);
      if (!slot) {
        setGraySpanRects([]);
        return;
      }
      const shell = shellRef.current;
      const cmDom = shell?.querySelector<HTMLElement>(".cm-editor");
      const view = cmDom ? EditorView.findFromDOM(cmDom) : activeEditor.api?.getEditorView();
      if (!view || (shell && !shell.contains(view.dom))) {
        setGraySpanRects([]);
        return;
      }

      const full = view.state.doc.toString();
      const latestRev = [...slot.revisions].reverse().find((r) => r.draftText.trim().length > 0);
      const draft = latestRev?.draftText.trim() ?? "";

      let fromPos = -1;
      let toPos = -1;

      if (draft.length >= 6) {
        const exactIdx = full.indexOf(draft);
        if (exactIdx >= 0) {
          fromPos = exactIdx;
          toPos = exactIdx + draft.length;
        } else {
          const headIdx = full.indexOf(draft.slice(0, 18));
          if (headIdx >= 0) {
            const ln = view.state.doc.lineAt(headIdx);
            fromPos = headIdx;
            toPos = ln.to;
          }
        }
      }

      // Fallback: highlight the linked line (or a distinct phrase slice if multiple notes share a line)
      if (fromPos < 0) {
        const clamped = Math.max(1, Math.min(slot.lineNo, view.state.doc.lines));
        const ln = view.state.doc.line(clamped);
        const text = ln.text;
        const sameLineSlots = pageSlots.filter((sl) => sl.lineNo === slot.lineNo);
        if (sameLineSlots.length > 1 && text.length > 16) {
          const idxInLine = Math.max(0, sameLineSlots.findIndex((sl) => sl.id === slot.id));
          const chunk = Math.ceil(text.length / sameLineSlots.length);
          fromPos = ln.from + Math.min(text.length - 1, idxInLine * chunk);
          toPos = ln.from + Math.min(text.length, (idxInLine + 1) * chunk);
        } else {
          fromPos = ln.from;
          toPos = ln.to;
        }
      }

      if (fromPos < 0 || toPos <= fromPos) {
        setGraySpanRects([]);
        return;
      }

      const scrollRect = view.scrollDOM.getBoundingClientRect();
      const scrollTop = view.scrollDOM.scrollTop;
      const scrollLeft = view.scrollDOM.scrollLeft;

      // Measure visual rects cleanly via DOM Range across wrapped lines
      try {
        const startDom = view.domAtPos(fromPos);
        const endDom = view.domAtPos(toPos);
        const range = document.createRange();
        range.setStart(startDom.node, startDom.offset);
        range.setEnd(endDom.node, endDom.offset);
        const clientRects = Array.from(range.getClientRects()).filter(
          (r) => r.width > 2 && r.height > 2,
        );
        if (clientRects.length > 0) {
          setGraySpanRects(
            clientRects.map((r) => ({
              top: Math.round(r.top - scrollRect.top + scrollTop - 1),
              left: Math.round(r.left - scrollRect.left + scrollLeft - 2),
              width: Math.round(r.width + 4),
              height: Math.round(r.height + 2),
            })),
          );
          return;
        }
      } catch {
        /* fallback to lineBlock */
      }

      const lb = view.lineBlockAt(fromPos);
      setGraySpanRects([
        {
          top: Math.round((view.contentDOM.offsetTop || 0) + lb.top - 1),
          left: Math.max(0, Math.round((view.contentDOM.offsetLeft || 0) - 4)),
          width: Math.round((view.contentDOM.clientWidth || 520) + 8),
          height: Math.round(lb.height + 2),
        },
      ]);
    };

    computeGraySpan();
    const t = window.setTimeout(computeGraySpan, 90);
    window.addEventListener("resize", computeGraySpan);
    window.addEventListener("jenni:highlight-slot-line", computeGraySpan);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("resize", computeGraySpan);
      window.removeEventListener("jenni:highlight-slot-line", computeGraySpan);
    };
  }, [highlightedSlotId, pageSlots, path, shellRef, footnotes]);

  const footnotePortal =
    footnotes && footnotes.groups.length > 0
      ? createPortal(
          <>
            {/* Soft neutral gray highlight behind the exact sentence/phrase generated by the selected Note */}
            {graySpanRects.map((r, i) => (
              <div
                key={`gray-${i}`}
                className="fg-note-gray-hl"
                style={{ top: r.top, left: r.left, width: r.width, height: r.height }}
                aria-hidden="true"
              />
            ))}

            {footnotes.groups.map((g) => (
              <span
                key={g.lineNo}
                className="fg-note-footnote-group"
                data-footnote-line={g.lineNo}
                style={{ top: g.top, left: g.left }}
              >
                {g.items.map(({ slot, num }) => {
                  const isActive =
                    openInlineNoteId === slot.id || s.activeSlotId === slot.id;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      draggable
                      className={cx("fg-note-footnote", isActive && "is-active")}
                      title={`포스트잇 ${num}: ${slot.title} (클릭: 열기 · 드래그: AI 채팅/코멘트에 첨부)`}
                      aria-label={`포스트잇 ${num}: ${slot.title}`}
                      onMouseEnter={() => setHoveredSlotId(slot.id)}
                      onMouseLeave={() => setHoveredSlotId((cur) => (cur === slot.id ? null : cur))}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                      }}
                      onDragStart={(e) => {
                        e.stopPropagation();
                        const detail = [
                          stripInlineRefTokens(slot.memo).trim(),
                          slot.sources.length > 0 ? `참고 자료: ${slot.sources.join(", ")}` : "",
                        ]
                          .filter(Boolean)
                          .join("\n") || slot.title;
                        const payload: HarvestClipDragPayload = {
                          kind: "note",
                          title: `포스트잇 #${num}: ${slot.title}`,
                          excerpt: detail,
                          insertText: detail,
                          path,
                          sourceRef: `Sticky #${num}`,
                        };
                        setActiveHarvestDrag(payload);
                        e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
                        e.dataTransfer.setData("text/plain", detail);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onDragEnd={() => clearActiveHarvestDrag()}
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextId = openInlineNoteId === slot.id ? null : slot.id;
                        setOpenInlineNoteId(nextId);
                        slotMemoStore.set({ activeSlotId: slot.id });
                      }}
                    >
                      {num}
                    </button>
                  );
                })}
              </span>
            ))}

            {/* Click-to-open Inline Note Popover (unified with sidebar & .outline) */}
            {activeInlineAnchor && (
              <InlineNotePopover
                ref={inlineNoteRef}
                num={activeInlineAnchor.num}
                title={activeInlineAnchor.slot.title}
                memo={activeInlineAnchor.slot.memo}
                inlineRefs={activeInlineAnchor.slot.inlineRefs ?? {}}
                sources={activeInlineAnchor.slot.sources}
                excludedSourceKeys={activeInlineAnchor.slot.excludedSourceKeys}
                pagePath={path}
                blockText={activeInlineAnchor.blockText}
                top={activeInlineAnchor.top}
                left={activeInlineAnchor.left}
                width={activeInlineAnchor.width}
                portalHost={activeInlineAnchor.portalHost}
                canResolve
                onChange={(nextMemo, nextRefs) =>
                  updateSlotMemoFields(activeInlineAnchor.slot.id, {
                    memo: nextMemo,
                    inlineRefs: nextRefs,
                  })
                }
                onAddSources={(targets) => {
                  const slot = activeInlineAnchor.slot;
                  const targetSet = new Set(targets);
                  updateSlotMemoFields(slot.id, {
                    sources: [...new Set([...(slot.sources ?? []), ...targets])],
                    excludedSourceKeys: (slot.excludedSourceKeys ?? []).filter((k) => !targetSet.has(k)),
                  });
                }}
                onToggleExcludeSource={(key) => {
                  const slot = activeInlineAnchor.slot;
                  const prev = slot.excludedSourceKeys ?? [];
                  const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
                  updateSlotMemoFields(slot.id, { excludedSourceKeys: next });
                }}
                onGenerate={(genMode) => {
                  const slot = activeInlineAnchor.slot;
                  const isRefinement = genMode === "refine" || slot.revisions.length > 0;
                  const { draftText, citation, citationId } = buildSlotDraft(
                    slot.memo || slot.title,
                    slot.sources,
                    isRefinement,
                    genMode === "refine" ? activeInlineAnchor.blockText : undefined,
                  );
                  appendSlotRevision(slot.id, {
                    prompt:
                      slot.memo.split("\n")[0]?.replace(/^\s*[-*•]\s*/, "").trim() ||
                      slot.title,
                    draftText,
                    citation,
                  });
                  setOpenInlineNoteId(null);
                  const previewOpts = {
                    sourceBadge: `포스트잇 1건${slot.sources.length ? ` · 자료 ${slot.sources.length}` : ""}`,
                    sourceBadgeTitle: `${slot.title} (클릭해서 열기)`,
                    sourceSlotId: slot.id,
                    sourcePath: path,
                  };
                  if (genMode === "refine") {
                    previewDraftAsDiff(activeInlineAnchor.lineNo, draftText, citation, citationId, previewOpts);
                  } else {
                    previewDraftAsGhost(activeInlineAnchor.lineNo, draftText, citation, citationId, previewOpts);
                  }
                }}
                onOpenInSidebar={() => zoomNoteInSidebar(activeInlineAnchor.slot)}
                onResolve={() => {
                  resolveSlotMemo(activeInlineAnchor.slot.id, true);
                  setOpenInlineNoteId(null);
                  notice("포스트잇을 완료 처리했습니다. Sticky 완료 히스토리에서 다시 열 수 있어요.");
                }}
                onClose={() => setOpenInlineNoteId(null)}
                onOpenLightbox={(src, name) => setLightbox({ src, name })}
              />
            )}
          </>,
          footnotes.portalHost,
        )
      : null;

  const lightboxPortal = lightbox
    ? createPortal(
        <div
          className="nlm-lightbox-backdrop"
          onClick={() => setLightbox(null)}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="nlm-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="nlm-lightbox-head">
              <span>{lightbox.name}</span>
              <button
                type="button"
                className="nlm-lightbox-close"
                aria-label="닫기"
                onClick={() => setLightbox(null)}
              >
                <X size={16} />
              </button>
            </div>
            <img src={lightbox.src} alt={lightbox.name} className="nlm-lightbox-img" />
          </div>
        </div>,
        document.body,
      )
    : null;

  // Standalone inline "이어쓰기 / →" cursor hint removed for v1 (Ghost Tab UI is recycled for Sticky "초안 작성").
  const emptyHintPortal = null;

  if (!card) {
    return (
      <>
        {emptyHintPortal}
        {footnotePortal}
        {lightboxPortal}
      </>
    );
  }

  const currentMemo = activeSlot ? activeSlot.memo : text;
  const currentRefs = activeSlot ? (activeSlot.inlineRefs ?? {}) : draftRefs;
  const currentSources = activeSlot
    ? activeSlot.sources
    : Object.values(draftRefs).map((r) => r.label);
  const slotNum = activeSlot
    ? Math.max(1, pageSlots.findIndex((sl) => sl.id === activeSlot.id) + 1)
    : pageSlots.length + 1;
  const slotTitle = activeSlot?.title ?? `L${card.lineNo} 빈칸 메모`;

  const handleOpenInOutline = () => {
    if (!card) return;
    const view = activeEditor.api?.getEditorView();
    const lineText =
      view && card.lineNo >= 1 && card.lineNo <= view.state.doc.lines
        ? view.state.doc.line(card.lineNo).text.trim()
        : "";
    const record =
      activeSlot ??
      saveSlotMemo({
        pagePath: path,
        lineNo: card.lineNo,
        anchorSnippet: lineText || `L${card.lineNo}`,
        memo: currentMemo.trim(),
        sources: currentSources,
        prompt: currentMemo.trim() || "메모 생성",
        draftText: "",
      });
    if (!activeSlot && Object.keys(draftRefs).length > 0) {
      updateSlotMemoFields(record.id, { inlineRefs: draftRefs });
    }
    closeCard();
    slotMemoStore.set({ activeSlotId: record.id });
    window.dispatchEvent(
      new CustomEvent("jenni:open-note-detail", { detail: { slotId: record.id, path, zoom: true } }),
    );
  };

  const handleSubmitFill = (genMode: NoteGenerateMode = "continue") => {
    if (!card) return;
    const cleanMemo = stripInlineRefTokens(currentMemo)
      .split("\n")
      .filter((l) => !/^\s*[-*•]\s*\[[xX]\]/.test(l))
      .map((l) => l.replace(/^\s*[-*•]\s*(?:\[\s\]\s*)?/, "").trim())
      .filter(Boolean)
      .join(" ");
    if (!cleanMemo && currentSources.length === 0 && !activeSlot) {
      closeCard();
      triggerGhostAtCursor();
      return;
    }

    const view = activeEditor.api?.getEditorView();
    const lineText =
      view && card.lineNo >= 1 && card.lineNo <= view.state.doc.lines
        ? view.state.doc.line(card.lineNo).text.trim()
        : "";
    const includedSlots = (card.includedSlotIds ?? [])
      .map((id) => pageSlots.find((sl) => sl.id === id))
      .filter((sl): sl is SlotMemoRecord => Boolean(sl));
    const combinedMemo = [
      ...includedSlots.map((sl) => stripInlineRefTokens(sl.memo).trim()).filter(Boolean),
      currentMemo.trim(),
    ]
      .filter(Boolean)
      .join(" / ");
    const combinedSources = [
      ...new Set([...includedSlots.flatMap((sl) => sl.sources), ...currentSources]),
    ];

    const isRefinement = genMode === "refine" || Boolean(activeSlot && activeSlot.revisions.length > 0);
    const { draftText, citation, citationId } = buildSlotDraft(
      combinedMemo || slotTitle,
      combinedSources,
      isRefinement,
      genMode === "refine" ? (card.selection?.text || lineText) : undefined,
    );

    const promptSeed =
      currentMemo.split("\n")[0]?.replace(/^\s*[-*•]\s*/, "").trim() ||
      (currentSources[0] ? `${currentSources[0]} 기반 생성` : slotTitle);

    let savedSlotId = activeSlot?.id;
    if (activeSlot) {
      appendSlotRevision(activeSlot.id, {
        prompt: promptSeed,
        draftText,
        citation,
      });
      slotMemoStore.set({ activeSlotId: activeSlot.id });
    } else {
      const saved = saveSlotMemo({
        pagePath: path,
        lineNo: card.lineNo,
        anchorSnippet: lineText || draftText.slice(0, 32),
        memo: currentMemo,
        sources: currentSources,
        prompt: promptSeed,
        draftText,
        citation,
      });
      savedSlotId = saved.id;
      if (Object.keys(draftRefs).length > 0) {
        updateSlotMemoFields(saved.id, { inlineRefs: draftRefs });
      }
      slotMemoStore.set({ activeSlotId: saved.id });
    }

    const targetLine = card.lineNo;
    const rewriteSelection = card.mode === "rewrite" ? card.selection : undefined;
    const previewOpts = {
      sourceBadge: `포스트잇 1건${currentSources.length ? ` · 자료 ${currentSources.length}` : ""}`,
      sourceBadgeTitle: cleanMemo ? `포스트잇: ${cleanMemo} (클릭해서 열기)` : `${slotTitle} (클릭해서 열기)`,
      sourceSlotId: savedSlotId,
      sourcePath: path,
    };
    closeCard();

    // 1) V2 드래그 "메모로 고치기" (선택 범위 정밀 Diff)
    if (rewriteSelection && view && genMode === "refine") {
      const docLen = view.state.doc.length;
      const from = Math.max(0, Math.min(rewriteSelection.from, docLen));
      const to = Math.max(from, Math.min(rewriteSelection.to, docLen));
      const original = view.state.sliceDoc(from, to) || rewriteSelection.text;
      const replacement = citation ? `${draftText} ${citation}` : draftText;
      view.dispatch({
        effects: [
          setGhostSuggestion.of(null),
          setInlineDiff.of({
            from,
            to,
            original,
            replacement,
            onAccept: () => notice("메모 근거로 수정한 내용을 본문에 반영했습니다"),
            onSwitchToContinue: () => previewDraftAsGhost(targetLine, draftText, citation, citationId, previewOpts),
          }),
          EditorView.scrollIntoView(from, { y: "center" }),
        ],
      });
      view.focus();
      const totalNotes = includedSlots.length + 1;
      notice(
        totalNotes > 1
          ? `선택 블록의 기존 노트 ${includedSlots.length}건 + 새 메모를 함께 반영해 인라인 Diff를 띄웠습니다`
          : "메모를 저장하고 선택 문장에 인라인 Diff를 띄웠습니다",
      );
      return;
    }

    // 2) 쓰여진 블록 + '다듬기' 모드 → 해당 블록 인라인 Diff (원클릭 이어쓰기 전환 포함)
    if (genMode === "refine" && lineText) {
      previewDraftAsDiff(targetLine, draftText, citation, citationId, previewOpts);
      return;
    }

    // 3) 빈 블록 또는 '이어쓰기' 모드 → 회색 Ghost Text 제안
    previewDraftAsGhost(targetLine, draftText, citation, citationId, previewOpts);
  };

  return (
    <>
      {footnotePortal}
      {lightboxPortal}
      {createPortal(
        <div
          className="fg-slot-target-highlight"
          style={{ top: card.lineTop - 2, height: card.lineHeight + 4 }}
          aria-hidden="true"
        />,
        card.portalHost,
      )}
      <InlineNotePopover
        ref={cardRef}
        num={slotNum}
        title={slotTitle}
        memo={currentMemo}
        inlineRefs={currentRefs}
        sources={currentSources}
        excludedSourceKeys={activeSlot?.excludedSourceKeys}
        pagePath={path}
        blockText={(() => {
          const v = activeEditor.api?.getEditorView();
          return v && card.lineNo >= 1 && card.lineNo <= v.state.doc.lines
            ? v.state.doc.line(card.lineNo).text
            : "";
        })()}
        top={card.screenTop}
        left={card.screenLeft}
        width={card.screenWidth}
        portalHost={card.portalHost}
        canResolve={Boolean(activeSlot)}
        onChange={(nextMemo, nextRefs) => {
          if (activeSlot) {
            updateSlotMemoFields(activeSlot.id, {
              memo: nextMemo,
              inlineRefs: nextRefs,
            });
          } else {
            setText(nextMemo);
            setDraftRefs(nextRefs);
          }
        }}
        onAddSources={
          activeSlot
            ? (targets) => {
                const targetSet = new Set(targets);
                updateSlotMemoFields(activeSlot.id, {
                  sources: [...new Set([...(activeSlot.sources ?? []), ...targets])],
                  excludedSourceKeys: (activeSlot.excludedSourceKeys ?? []).filter((k) => !targetSet.has(k)),
                });
              }
            : undefined
        }
        onToggleExcludeSource={
          activeSlot
            ? (key) => {
                const prev = activeSlot.excludedSourceKeys ?? [];
                const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
                updateSlotMemoFields(activeSlot.id, { excludedSourceKeys: next });
              }
            : undefined
        }
        onGenerate={handleSubmitFill}
        onOpenInSidebar={handleOpenInOutline}
        onResolve={
          activeSlot
            ? () => {
                resolveSlotMemo(activeSlot.id, true);
                closeCard();
                notice("근거를 완료 처리했습니다. Context 완료 히스토리에서 다시 열 수 있어요.");
              }
            : undefined
        }
        onClose={closeCard}
        onOpenLightbox={(src, name) => setLightbox({ src, name })}
      />
    </>
  );
}
