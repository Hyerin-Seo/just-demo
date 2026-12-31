import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  BookmarkPlus,
  BookOpen,
  Check,
  ChefHat,
  ChevronDown,
  ChevronRight,
  ChevronsRight,
  Copy,
  CornerDownRight,
  FileText,
  Folder,
  GitCompare,
  Globe,
  GripVertical,
  History,
  Image as ImageIcon,
  Layers,
  Library,
  ListTree,
  Loader2,
  Paperclip,
  Plus,
  Quote,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  SquarePen,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { setGhostSuggestion, setInlineDiff } from "@just-demo/editor";
import { DRAG_MIME, cx, dragManager, notice } from "@just-demo/ui";
import {
  SendToTargetPopover,
  sendTextToSmartDefault,
  type SendTargetRequest,
} from "./SendToTargetMenu";
import { OUTLINE_DRAG_MIME, outlineNodesToMarkdown, type ExternalOutlineDragPayload } from "@vibe/outliner/editor";
import { activeEditor, getWritingTab, layout, openFile, settings, useStore, vault, useLayoutState } from "../app/store";
import { slotMemoStore } from "./slot-memo-store";
import { DUMMY_CHAT_HISTORY, DUMMY_CITATIONS } from "./dummy-data";
import { CommentsPaneBody } from "./CommentOverlay";
import {
  clearActiveHarvestDrag,
  docLibraryStore,
  ensureHighlightClassified,
  harvestSessionStore,
  harvestToLibrary,
  hasHarvestDrag,
  pdfHighlightStore,
  readHarvestDragPayload,
  resolveHarvestTargetDocPath,
  smartSearchHighlights,
} from "./doc-library-store";
import { TargetDocPicker } from "./TargetDocPicker";
import {
  MascotCustomizerModal,
  MascotSvg,
  addCustomRecipe,
  mascotStore,
  openMascotCustomizer,
  recipesStore,
  removeCustomRecipe,
} from "./MascotStudio";
import {
  aiTabContextStore,
  getOpenTabsSnapshot,
  resolveSelectedAiTabPaths,
  setAiTabContextMode,
  toggleAiTabPath,
  toggleAiTabPaths,
} from "./tab-groups-store";
import {
  addChatContextChip,
  addChatImageAttachment,
  consumePendingInlineChips,
  focusSourcePassage,
  getRightPanelView,
  getVisibleSource,
  jenniUi,
  openCitationPopover,
  removeChatImageAttachment,
  restoreDemoChat,
  runDummyReview,
  sendDummyChatMessage,
  startNewChat,
} from "./store";
import { isPdfSource } from "./pdf-summary";
import { SourceSummaryPane } from "./SourceSummaryPane";
import type { ChatMessage, ChatSegment, CitationItem, ContextChip } from "./types";

const PANEL_TITLE = {
  chat: "AI 채팅",
  summary: "AI 요약",
  figures: "그림 및 표",
  review: "검토",
  comments: "Comments",
} as const;

/** In-text citation of an answer: "(짧은 이름, 2026, p. 2)". */
function sourceCite(item: CitationItem, page: number) {
  if (isPdfSource(item)) return `(${item.title}, p. ${page})`;
  const name = item.inlineLabel.replace(/^[[(]+|[\])]+$/g, "");
  return `(${name.includes(String(item.year)) ? name : `${name}, ${item.year}`}, p. ${page})`;
}

function SummaryFeedback() {
  const [vote, setVote] = useState<"up" | "down" | null>(null);
  return (
    <>
      {(["up", "down"] as const).map((v) => (
        <button
          key={v}
          type="button"
          className={cx("jenni-panel-icon-btn", vote === v && "is-active")}
          aria-label={v === "up" ? "요약이 도움이 됨" : "요약이 아쉬움"}
          aria-pressed={vote === v}
          onClick={() => setVote(vote === v ? null : v)}
        >
          {v === "up" ? <ThumbsUp size={15} /> : <ThumbsDown size={15} />}
        </button>
      ))}
    </>
  );
}

function sendTextToInlineDiff(text: string) {
  const view = activeEditor.api?.getEditorView();
  if (!view) {
    notice("열려 있는 문서가 없어 인라인 Diff를 띄울 수 없습니다");
    return;
  }
  const sel = view.state.selection.main;
  let from = sel.from;
  let to = sel.to;
  if (from === to) {
    const line = view.state.doc.lineAt(sel.head);
    from = line.from;
    to = line.to;
  }
  const original = view.state.sliceDoc(from, to);
  view.dispatch({
    effects: [
      setInlineDiff.of({
        from,
        to,
        original,
        replacement: text.trim(),
        onAccept: () => notice("인라인 Diff를 수락해 본문에 반영했습니다"),
        onReject: () => notice("인라인 Diff 제안을 거절했습니다"),
      }),
      EditorView.scrollIntoView(from, { y: "center" }),
    ],
  });
  notice("본문에 인라인 Diff를 표시했습니다 — [✓] 수락 / [✕] 거절");
}

/** Clicking a citation leaves the caret inside "(저자, 2015)": insert after its paragraph, not in the middle of it. */
function cursorInsertPos(view: EditorView): number {
  const head = view.state.selection.main.to;
  const line = view.state.doc.lineAt(head);
  const col = head - line.from;
  for (const m of line.text.matchAll(/\([^()]*\d{4}[^()]*\)/g)) {
    if (col > m.index && col < m.index + m[0].length) return line.to;
  }
  return head;
}

/**
 * Preview any AI Chat insertion as Jenni AI-style gray inline Ghost Text
 * at the target location (cursor or end of document) so the user can see
 * exactly where it will land and explicitly click [수락 →] / Tab / → to commit.
 */
function insertTextIntoActiveEditor(text: string, where: "cursor" | "end" = "end") {
  const view = activeEditor.api?.getEditorView();
  if (!view) {
    notice("열려 있는 마크다운 편집기가 없어 클립보드에 복사했습니다");
    void navigator.clipboard?.writeText(text);
    return;
  }
  const cleanText = text.trim();
  if (!cleanText) return;

  const pos = where === "cursor" ? cursorInsertPos(view) : view.state.doc.length;
  const charBefore = pos > 0 ? view.state.sliceDoc(pos - 1, pos) : "";
  const prefix =
    where === "end"
      ? pos > 0 && charBefore !== "\n"
        ? "\n\n"
        : ""
      : charBefore && charBefore !== "\n" && charBefore !== " "
        ? " "
        : "";

  view.dispatch({
    selection: EditorSelection.cursor(pos),
    effects: [
      setGhostSuggestion.of({
        pos,
        text: prefix + cleanText,
        authorLabel: "AI 제안",
      }),
      EditorView.scrollIntoView(pos, { y: "center" }),
    ],
  });
  view.focus();
  notice(
    where === "cursor"
      ? "커서 위치에 회색 미리보기를 띄웠습니다 — Tab/→ 또는 [수락]으로 반영"
      : "문서 끝에 회색 미리보기를 띄웠습니다 — Tab/→ 또는 [수락]으로 반영",
  );
}

function sectionToMarkdown(sec: NonNullable<ChatMessage["sections"]>[number]): string {
  const parts: string[] = [];
  if (sec.heading) parts.push(`### ${sec.heading}`);
  if (sec.bullets?.length) {
    parts.push(
      sec.bullets
        .map((b) => {
          const cit = b.sourceRef?.item.inlineLabel ?? (b.citationId ? DUMMY_CITATIONS[b.citationId]?.inlineLabel : "");
          return `- ${b.lead ? `**${b.lead}** ` : ""}${b.text}${cit ? ` ${cit}` : ""}`;
        })
        .join("\n"),
    );
  }
  for (const p of sec.paragraphs ?? []) parts.push(p);
  return parts.join("\n\n");
}

/** Extract clean Markdown from a DOM selection inside the AI chat (preserving `- ` for selected `<li>` items). */
function selectionToMarkdown(sel: Selection): string {
  if (!sel.rangeCount) return "";
  const frag = sel.getRangeAt(0).cloneContents();
  const lis = frag.querySelectorAll("li");
  if (lis.length > 0) {
    const lines: string[] = [];
    for (const li of Array.from(lis)) {
      const t = (li.textContent ?? "").replace(/\s+/g, " ").trim();
      if (t) lines.push(`- ${t}`);
    }
    if (lines.length > 0) return lines.join("\n");
  }
  return sel.toString().trim();
}

function messageToPlainText(msg: ChatMessage): string {
  if (msg.plainText) return msg.plainText;
  const parts: string[] = [];
  for (const sec of msg.sections ?? []) {
    if (sec.heading) parts.push(`### ${sec.heading}`);
    for (const b of sec.bullets ?? []) {
      const cit = b.sourceRef?.item.inlineLabel ?? (b.citationId ? DUMMY_CITATIONS[b.citationId]?.inlineLabel : "");
      parts.push(`- ${b.lead ? `**${b.lead}** ` : ""}${b.text}${cit ? ` ${cit}` : ""}`);
    }
    for (const p of sec.paragraphs ?? []) parts.push(p);
  }
  return parts.join("\n\n");
}

export const RightAiPanel = memo(function RightAiPanel() {
  const j = useStore(jenniUi);
  const mascot = useStore(mascotStore);
  useLayoutState();
  const source = getVisibleSource();
  const view = getRightPanelView();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const dragDepth = useRef(0);

  useEffect(() => {
    if (!historyOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (t.closest(".jenni-history-popover, .jenni-popover-anchor")) return;
      setHistoryOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHistoryOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [historyOpen]);

  const canAcceptDrop = (dt: DataTransfer) =>
    hasHarvestDrag(dt) ||
    dt.types.includes(DRAG_MIME) ||
    dt.types.includes(OUTLINE_DRAG_MIME) ||
    dt.types.includes("text/plain") ||
    Boolean(dragManager.draggable);

  const onPanelDragEnter = (e: React.DragEvent) => {
    if (!canAcceptDrop(e.dataTransfer)) return;
    e.preventDefault();
    dragDepth.current++;
    setDragActive(true);
  };

  const onPanelDragOver = (e: React.DragEvent) => {
    if (!canAcceptDrop(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const onPanelDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  };

  const onPanelDrop = (e: React.DragEvent) => {
    dragDepth.current = 0;
    setDragActive(false);
    const dt = e.dataTransfer;
    if (!canAcceptDrop(dt)) return;
    e.preventDefault();
    e.stopPropagation();

    // 0. Harvest clip dragged directly from PDF / Image / Video / Web → insert inline chip right inside chat composer!
    const clip = readHarvestDragPayload(dt);
    if (clip) {
      clearActiveHarvestDrag();
      addChatContextChip({
        kind: clip.path?.endsWith(".pdf") ? "pdf" : "quote",
        label: clip.sourceRef || clip.title,
        path: clip.path,
        detail: `${clip.sourceRef ? `${clip.sourceRef}\n` : ""}${clip.excerpt}`,
      });
      if (clip.thumbnailDataUrl) {
        addChatImageAttachment({
          dataUrl: clip.thumbnailDataUrl,
          label: clip.sourceRef || clip.title,
          path: clip.path,
          page: clip.page,
          extractedText: clip.excerpt,
        });
      }
      notice("발췌 칩을 AI 채팅 입력창에 인라인으로 추가했습니다.");
      return;
    }

    // 1. Outliner bullet(s) from `.outline` or `Scaffold`
    const outlineRaw = dt.getData(OUTLINE_DRAG_MIME);
    if (outlineRaw) {
      try {
        const payload = JSON.parse(outlineRaw) as ExternalOutlineDragPayload;
        if (payload.nodes?.length) {
          const firstTitle = (payload.nodes[0].text || "빈 불릿").trim();
          const shortFirst = firstTitle.length > 22 ? firstTitle.slice(0, 20) + "…" : firstTitle;
          const count = payload.nodes.length;
          addChatContextChip({
            kind: "bullet",
            label: count > 1 ? `${shortFirst} 외 ${count - 1}개` : shortFirst,
            path: payload.sourcePath || undefined,
            detail: outlineNodesToMarkdown(payload.nodes),
          });
          notice(
            count > 1
              ? `아웃라인 ${count}개 항목을 AI 채팅 컨텍스트에 추가했습니다`
              : "불릿을 AI 채팅 컨텍스트에 추가했습니다",
          );
          return;
        }
      } catch {
        /* fallback */
      }
    }

    // 2. Vault files or folders dragged from File Explorer
    const rawPaths = dt.getData(DRAG_MIME);
    let paths: string[] = [];
    if (rawPaths) {
      try {
        paths = JSON.parse(rawPaths) as string[];
      } catch {
        paths = [];
      }
    } else if (dragManager.draggable) {
      const d = dragManager.draggable;
      if (d.type === "file") paths = [d.path];
      else if (d.type === "files") paths = d.paths;
    }

    if (paths.length > 0) {
      let added = 0;
      for (const p of paths) {
        const abs = vault.getAbstractFileByPath(p);
        if (!abs) continue;
        const isFolder = "children" in abs;
        addChatContextChip({
          kind: isFolder ? "folder" : p.endsWith(".pdf") ? "pdf" : "vault-file",
          label: isFolder ? `${abs.name}/` : abs.name,
          path: p,
          detail: p,
        });
        added++;
      }
      if (added > 0) {
        notice(`${added}개 항목을 AI 채팅 컨텍스트에 추가했습니다`);
        return;
      }
    }

    // 3. Plain selected text dragged from editor or chat
    const plain = dt.getData("text/plain")?.trim();
    if (plain) {
      addChatContextChip({
        kind: "quote",
        label: plain.length > 28 ? `"${plain.slice(0, 26)}…"` : `"${plain}"`,
        detail: plain,
      });
      notice("선택한 텍스트를 AI 채팅에 인용 첨부했습니다");
    }
  };

  return (
    <aside
      className={cx("jenni-right-panel", dragActive && "is-drop-active")}
      aria-label="AI 어시스턴트 패널"
      onDragEnter={onPanelDragEnter}
      onDragOver={onPanelDragOver}
      onDragLeave={onPanelDragLeave}
      onDrop={onPanelDrop}
    >
      {dragActive && (
        <div className="jenni-drop-overlay" aria-hidden="true">
          <div className="jenni-drop-overlay-pill">
            <Plus size={15} />
            <span>여기에 놓아 AI 채팅 컨텍스트에 추가</span>
          </div>
        </div>
      )}
      <div className="jenni-right-header">
        <div className="jenni-right-header-left">
          <button
            type="button"
            className="jenni-panel-icon-btn"
            aria-label="패널 접기"
            title="패널 접기"
            onClick={() => settings.set({ rightOpen: false })}
          >
            <ChevronsRight size={16} />
          </button>
          {view === "chat" ? (
            <button
              type="button"
              className="fb-mascot-header-btn"
              title="내 AI 캐릭터(보라돌이) 꾸미기"
              onClick={openMascotCustomizer}
            >
              <MascotSvg size={20} />
              <span className="jenni-right-title">{mascot.name}</span>
              <ChevronDown size={12} className="fb-mascot-chev" />
            </button>
          ) : (
            <span className="jenni-right-title">{PANEL_TITLE[view]}</span>
          )}
        </div>

        <div className="jenni-right-header-right">
          {view === "summary" && source ? (
            <SummaryFeedback key={source.item.id} />
          ) : view === "figures" || view === "review" || view === "comments" ? null : (
            <>
              <div className="jenni-popover-anchor">
                <button
                  type="button"
                  className={cx("jenni-panel-icon-btn", historyOpen && "is-active")}
                  aria-label="대화 기록"
                  title="대화 기록"
                  onClick={() => setHistoryOpen((v) => !v)}
                >
                  <History size={16} />
                </button>
                {historyOpen && (
                  <div className="jenni-history-popover">
                    <div className="jenni-popover-head">
                      <span>대화 기록</span>
                      <button type="button" className="jenni-panel-icon-btn" onClick={() => setHistoryOpen(false)}>
                        <X size={13} />
                      </button>
                    </div>
                    <div className="jenni-history-list">
                      {DUMMY_CHAT_HISTORY.map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          className="jenni-history-item"
                          onClick={() => {
                            restoreDemoChat();
                            setHistoryOpen(false);
                            notice(`"${h.title}" 대화를 불러왔습니다 (더미)`);
                          }}
                        >
                          <div className="jenni-history-item-title">{h.title}</div>
                          <div className="jenni-history-item-sub">
                            <span>{h.preview}</span>
                            <span>{h.updatedAt}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="jenni-new-chat-btn"
                aria-label="새 대화"
                title="새 대화"
                onClick={() => {
                  if (j.messages.length === 0) {
                    restoreDemoChat();
                    notice("데모 대화를 복원했습니다");
                  } else {
                    startNewChat();
                  }
                }}
              >
                <SquarePen size={15} />
              </button>
            </>
          )}
        </div>
      </div>

      {view === "review" ? (
        <ReviewPaneBody />
      ) : view === "comments" ? (
        <CommentsPaneBody />
      ) : (
        <>
          {(view === "summary" || view === "figures") && source && (
            <SourceSummaryPane
              key={`${view}-${source.item.id}`}
              view={view}
              item={source.item}
              activeSummaryId={source.summaryId}
              onInsert={insertTextIntoActiveEditor}
            />
          )}
          {/* Stays mounted under the summary so a half-written question and the scroll position survive the swap. */}
          <ChatPaneBody hidden={view !== "chat"} />
        </>
      )}
      <MascotCustomizerModal />
    </aside>
  );
});

/* ------------------------------------------------------------------ */
/* Chat Body + Composer                                                */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Inline-chip helpers for contenteditable composer                    */
/* ------------------------------------------------------------------ */

function chipSvgMarkup(kind: ContextChip["kind"]): string {
  if (kind === "folder") {
    return `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>`;
  }
  if (kind === "bullet") {
    return `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12h-8"/><path d="M21 6H8"/><path d="M21 18h-8"/><path d="M3 6v4c0 1.1.9 2 2 2h3"/><path d="M3 10v6c0 1.1.9 2 2 2h3"/></svg>`;
  }
  if (kind === "quote") {
    return `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>`;
}

function flashElementHighlight(el: HTMLElement) {
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("jenni-chip-jump-flash");
  void el.offsetWidth;
  el.classList.add("jenni-chip-jump-flash");
  window.setTimeout(() => el.classList.remove("jenni-chip-jump-flash"), 2100);
}

/**
 * Click any inline context chip (Sticky note, bullet, quote, file) in the AI chat composer
 * or message history to open its source tab, scroll it to the center, and visually flash it.
 */
function jumpToChipLocation(chip: ContextChip) {
  const allSlots = slotMemoStore.get().slots;
  const matchedSlot =
    allSlots.find((s) => {
      if (chip.path && s.pagePath !== chip.path) return false;
      const lbl = chip.label.trim();
      if (lbl && (s.title === lbl || s.title.includes(lbl) || lbl.includes(s.title))) return true;
      if (chip.detail && s.memo && chip.detail.includes(s.memo.slice(0, 18))) return true;
      return false;
    }) ??
    allSlots.find((s) => chip.label.trim().length >= 3 && s.title.includes(chip.label.trim()));

  const targetPath = chip.path || matchedSlot?.pagePath || layout.getActiveTab()?.view.path || "";
  if (targetPath && vault.getFileByPath(targetPath)) {
    const curPath = layout.getActiveTab()?.view.path;
    if (curPath !== targetPath) {
      openFile(targetPath, "tab");
    }
  } else if (!matchedSlot && !chip.nodeIds?.length) {
    notice("연결된 원본 위치를 찾을 수 없습니다.");
    return;
  }

  const locateAndFlash = () => {
    // 1) Outliner bullet target (`.outline` file)
    const targetNodeId = chip.nodeIds?.[0] ?? matchedSlot?.outlineNodeId;
    if (targetNodeId) {
      const candidates = Array.from(
        document.querySelectorAll<HTMLElement>(`[data-node-id="${CSS.escape(targetNodeId)}"]`),
      );
      const visibleRow = candidates.find((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (visibleRow) {
        flashElementHighlight(visibleRow);
        if (matchedSlot) {
          slotMemoStore.set({ activeSlotId: matchedSlot.id });
        }
        return;
      }
    }

    // 2) Markdown editor target (CodeMirror)
    const view = activeEditor.api?.getEditorView();
    if (view) {
      let targetLine = matchedSlot?.lineNo ?? 0;

      if (!targetLine && chip.lineRange) {
        const m = chip.lineRange.match(/(\d+)/);
        if (m) targetLine = Number(m[1]);
      }

      if (!targetLine && chip.detail) {
        const needle = chip.detail
          .split("\n")
          .map((l) => l.replace(/^\s*[-*+>]\s*/, "").replace(/\*\*/g, "").trim())
          .find((l) => l.length >= 6)
          ?.slice(0, 22);
        if (needle) {
          const full = view.state.doc.toString();
          const idx = full.indexOf(needle);
          if (idx >= 0) targetLine = view.state.doc.lineAt(idx).number;
        }
      }

      const clamped = Math.max(1, Math.min(targetLine || 1, view.state.doc.lines));
      const line = view.state.doc.line(clamped);
      view.dispatch({
        selection: { anchor: line.from, head: line.to },
        effects: EditorView.scrollIntoView(line.from, { y: "center" }),
      });
      view.focus();
      window.dispatchEvent(
        new CustomEvent("jenni:highlight-slot-line", {
          detail: { path: targetPath, lineNo: clamped, slotId: matchedSlot?.id },
        }),
      );
      if (matchedSlot) {
        slotMemoStore.set({ activeSlotId: matchedSlot.id });
      }
    }
  };

  window.setTimeout(locateAndFlash, 90);
}

function createInlineChipElement(chip: ContextChip, onRemove: () => void): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = `jenni-inline-chip mod-${chip.kind} is-jumpable`;
  span.contentEditable = "false";
  span.dataset.chipJson = JSON.stringify(chip);
  span.title = `${chip.detail ?? chip.path ?? chip.label}\n(클릭하면 원본 위치로 이동)`;
  span.addEventListener("mousedown", (e) => {
    if ((e.target as HTMLElement | null)?.closest(".jenni-inline-chip-x")) return;
    e.preventDefault();
    e.stopPropagation();
  });
  span.addEventListener("click", (e) => {
    if ((e.target as HTMLElement | null)?.closest(".jenni-inline-chip-x")) return;
    e.preventDefault();
    e.stopPropagation();
    jumpToChipLocation(chip);
  });

  const icon = document.createElement("span");
  icon.className = "jenni-inline-chip-icon";
  icon.innerHTML = chipSvgMarkup(chip.kind);
  span.appendChild(icon);

  const label = document.createElement("span");
  label.className = "jenni-inline-chip-label";
  label.textContent = chip.label;
  span.appendChild(label);

  if (chip.lineRange) {
    const line = document.createElement("span");
    line.className = "jenni-inline-chip-line";
    line.textContent = chip.lineRange;
    span.appendChild(line);
  }

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "jenni-inline-chip-x";
  btn.setAttribute("aria-label", "컨텍스트 제거");
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
  btn.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    span.remove();
    onRemove();
  });
  span.appendChild(btn);

  return span;
}

function extractComposerPayload(root: HTMLElement): { plainText: string; segments: ChatSegment[] } {
  const raw: ChatSegment[] = [];

  const pushText = (t: string) => {
    const cleaned = t.replace(/\u00A0/g, " ");
    if (!cleaned) return;
    const prev = raw[raw.length - 1];
    if (prev && prev.type === "text") {
      prev.text += cleaned;
    } else {
      raw.push({ type: "text", text: cleaned });
    }
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      pushText(node.textContent ?? "");
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.classList.contains("jenni-inline-chip") && el.dataset.chipJson) {
      try {
        const chip = JSON.parse(el.dataset.chipJson) as ContextChip;
        raw.push({ type: "chip", chip });
      } catch {
        /* ignore malformed chip */
      }
      return;
    }
    if (el.tagName === "BR") {
      pushText("\n");
      return;
    }
    const isBlock = el.tagName === "DIV" || el.tagName === "P";
    if (isBlock && raw.length > 0) {
      pushText("\n");
    }
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
  };

  for (const child of Array.from(root.childNodes)) {
    walk(child);
  }

  // Trim leading/trailing whitespace on boundary text segments
  const first = raw[0];
  if (first && first.type === "text") {
    first.text = first.text.replace(/^\s+/, "");
    if (!first.text) raw.shift();
  }
  const last = raw[raw.length - 1];
  if (last && last.type === "text") {
    last.text = last.text.replace(/\s+$/, "");
    if (!last.text) raw.pop();
  }

  const plainText = raw
    .map((s) =>
      s.type === "text"
        ? s.text
        : `@${s.chip.label}${s.chip.lineRange ? ` ${s.chip.lineRange}` : ""}`,
    )
    .join("")
    .trim();

  return { plainText, segments: raw };
}

function ChatPaneBody({ hidden }: { hidden: boolean }) {
  const j = useStore(jenniUi);
  const layoutState = useLayoutState();
  void layoutState;

  const source = getVisibleSource();
  const activePath = getWritingTab()?.view.path ?? null;
  const activeFile = activePath ? vault.getFileByPath(activePath) : null;

  const [hasContent, setHasContent] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [attachOpen, setAttachOpen] = useState(false);
  const [recipesOpen, setRecipesOpen] = useState(false);
  const [addingRecipe, setAddingRecipe] = useState(false);
  const [newRecipeTitle, setNewRecipeTitle] = useState("");
  const [newRecipePrompt, setNewRecipePrompt] = useState("");
  const recipesMenuRef = useRef<HTMLDivElement>(null);
  const recipes = useStore(recipesStore);
  const [tabsMenuOpen, setTabsMenuOpen] = useState(false);
  const tabsMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!recipesOpen) return;
    const onDown = (e: MouseEvent) => {
      if (recipesMenuRef.current && !recipesMenuRef.current.contains(e.target as Node)) {
        setRecipesOpen(false);
        setAddingRecipe(false);
      }
    };
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [recipesOpen]);
  const tabCtx = useStore(aiTabContextStore);
  const tabSnapshot = useMemo(() => getOpenTabsSnapshot(layout), [layoutState]);
  const selectedTabPaths = useMemo(
    () => resolveSelectedAiTabPaths(tabSnapshot, tabCtx),
    [tabSnapshot, tabCtx],
  );
  const activeTabGroup = useMemo(
    () => tabSnapshot.groups.find((g) => g.active) ?? null,
    [tabSnapshot],
  );
  useEffect(() => {
    if (!tabsMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (tabsMenuRef.current && !tabsMenuRef.current.contains(e.target as Node)) {
        setTabsMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown, true);
    return () => window.removeEventListener("mousedown", onDown, true);
  }, [tabsMenuOpen]);
  const [chatSelection, setChatSelection] = useState<{ text: string; top: number; left: number } | null>(null);
  const [sendMenu, setSendMenu] = useState<SendTargetRequest | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);

  useEffect(() => {
    if (!mentionOpen && !attachOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (attachOpen && !t.closest(".jenni-attach-popover, .jenni-popover-anchor")) {
        setAttachOpen(false);
      }
      if (mentionOpen && !t.closest(".jenni-mention-popover, .jenni-composer-wrap")) {
        setMentionOpen(false);
        setMentionQuery("");
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAttachOpen(false);
        setMentionOpen(false);
        setMentionQuery("");
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [mentionOpen, attachOpen]);

  const hlStore = useStore(pdfHighlightStore);
  const mentionHighlights = useMemo(() => {
    const matched = smartSearchHighlights(hlStore.marks, mentionQuery);
    return matched.slice(0, 6).map(ensureHighlightClassified);
  }, [hlStore.marks, mentionQuery]);

  const vaultItems = useMemo(() => {
    const folders = vault
      .getAllFolders()
      .filter((f) => f.path !== "")
      .map((f) => ({ path: f.path, name: `${f.name}/`, ext: "FOLDER", isFolder: true }));
    const files = vault.getFiles().map((f) => ({
      path: f.path,
      name: f.extension === "md" ? f.basename : f.name,
      ext: f.extension.toUpperCase(),
      isFolder: false,
    }));
    const all = [...folders, ...files];
    const q = mentionQuery.trim().toLowerCase();
    const filtered = q ? all.filter((it) => it.name.toLowerCase().includes(q) || it.path.toLowerCase().includes(q)) : all;
    return filtered.slice(0, 14);
  }, [layoutState, mentionQuery]);

  const syncComposerState = () => {
    const el = composerRef.current;
    if (!el) return;
    const hasChip = Boolean(el.querySelector(".jenni-inline-chip"));
    const rawText = (el.textContent ?? "").replace(/\u00A0/g, " ").trim();
    if (!hasChip && !rawText) {
      // Clear stray <br> so :empty::before placeholder displays cleanly
      if (el.innerHTML !== "") el.innerHTML = "";
      setHasContent(false);
    } else {
      setHasContent(true);
    }

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
      if (sel.anchorNode?.nodeType === Node.TEXT_NODE) {
        const before = (sel.anchorNode.textContent ?? "").slice(0, sel.anchorOffset);
        const m = before.match(/(?:^|\s)@([^\s]*)$/);
        if (m) {
          setMentionOpen(true);
          setMentionQuery(m[1] ?? "");
          return;
        }
      }
    }
    setMentionOpen(false);
    setMentionQuery("");
  };

  const insertChipAtCaret = (chip: ContextChip) => {
    const el = composerRef.current;
    if (!el) return;

    const chipEl = createInlineChipElement(chip, () => {
      syncComposerState();
      composerRef.current?.focus();
    });
    const trailingSpace = document.createTextNode("\u00A0");

    const sel = window.getSelection();
    let range: Range | null = null;
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      range = sel.getRangeAt(0);
    } else if (savedRangeRef.current && el.contains(savedRangeRef.current.startContainer)) {
      range = savedRangeRef.current.cloneRange();
    }

    if (!range) {
      range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
    }

    range.deleteContents();
    range.insertNode(trailingSpace);
    range.insertNode(chipEl);

    const after = document.createRange();
    after.setStartAfter(trailingSpace);
    after.collapse(true);
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(after);
    }
    savedRangeRef.current = after.cloneRange();

    el.focus();
    setHasContent(true);
  };

  // Drain any chips pushed from external sources (drag-drop, Ctrl+L, context menus, Quote)
  useEffect(() => {
    if (j.pendingInlineChips.length === 0) return;
    const chips = consumePendingInlineChips();
    for (const chip of chips) {
      insertChipAtCaret(chip);
    }
  }, [j.pendingInlineChips]);

  useEffect(() => {
    if (j.chatFocusNonce > 0) {
      composerRef.current?.focus();
    }
  }, [j.chatFocusNonce]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [j.messages.length]);

  // ① Selection Popover inside AI chat responses
  useEffect(() => {
    const onMouseUp = () => {
      setTimeout(() => {
        const sel = window.getSelection();
        const container = scrollRef.current;
        if (!sel || sel.isCollapsed || !sel.rangeCount || !container) {
          setChatSelection(null);
          return;
        }
        const anchor = sel.anchorNode;
        const el = anchor instanceof HTMLElement ? anchor : anchor?.parentElement;
        if (!el || !container.contains(el) || !el.closest(".jenni-msg-assistant")) {
          setChatSelection(null);
          return;
        }
        const text = selectionToMarkdown(sel);
        if (!text || text.length < 2) {
          setChatSelection(null);
          return;
        }
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        setChatSelection({
          text,
          top: Math.max(52, rect.top - 42),
          left: Math.min(window.innerWidth - 280, Math.max(16, rect.left)),
        });
      }, 15);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setChatSelection(null);
    };
    const onMouseDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest(".jenni-chat-sel-bar")) return;
      setChatSelection(null);
    };
    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const handleSend = () => {
    const el = composerRef.current;
    if (!el) return;
    const { plainText, segments } = extractComposerPayload(el);
    if (!plainText && segments.length === 0 && jenniUi.get().pendingImages.length === 0) return;
    sendDummyChatMessage(plainText, segments);
    el.innerHTML = "";
    savedRangeRef.current = null;
    setHasContent(false);
    setMentionOpen(false);
    setMentionQuery("");
  };

  const insertMention = (name: string, path: string, isFolder: boolean) => {
    const el = composerRef.current;
    if (el) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode) && sel.anchorNode?.nodeType === Node.TEXT_NODE) {
        const textNode = sel.anchorNode as Text;
        const before = (textNode.textContent ?? "").slice(0, sel.anchorOffset);
        const m = before.match(/@([^\s]*)$/);
        if (m) {
          const delRange = document.createRange();
          delRange.setStart(textNode, sel.anchorOffset - m[0].length);
          delRange.setEnd(textNode, sel.anchorOffset);
          delRange.deleteContents();
          sel.removeAllRanges();
          sel.addRange(delRange);
          savedRangeRef.current = delRange.cloneRange();
        }
      }
    }
    setMentionOpen(false);
    setMentionQuery("");
    insertChipAtCaret({
      id: `chip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: name,
      kind: isFolder ? "folder" : path.endsWith(".pdf") ? "pdf" : "vault-file",
      path,
      detail: path,
    });
  };

  return (
    <div className="jenni-chat-body" style={hidden ? { display: "none" } : undefined}>
      <div className="jenni-chat-scroll" ref={scrollRef}>
        {j.messages.length === 0 ? (
          <div className="vds-chat-empty">
            <div className="vds-chat-empty-head">
              <div className="vds-chat-empty-title">무엇을 함께 다듬어 볼까요?</div>
              <div className="vds-chat-empty-sub">
                현재 문서와 @로 연결한 볼트 자료를 근거로 답변해요
              </div>
            </div>

            <div className="vds-chat-quick-list">
              <button
                type="button"
                className="vds-chat-quick-item"
                onClick={() => sendDummyChatMessage("현재 문서의 핵심 논지를 3줄로 요약해 줘")}
              >
                <Sparkles size={13} className="vds-chat-quick-ico" />
                <span>현재 문서 핵심 논지 요약하기</span>
                <ChevronRight size={13} className="vds-chat-quick-arr" />
              </button>
              <button
                type="button"
                className="vds-chat-quick-item"
                onClick={() => sendDummyChatMessage("연결된 라이브러리 자료를 바탕으로 근거가 약한 문단을 보강해 줘")}
              >
                <BookOpen size={13} className="vds-chat-quick-ico" />
                <span>라이브러리 자료로 근거 보강하기</span>
                <ChevronRight size={13} className="vds-chat-quick-arr" />
              </button>
              <button
                type="button"
                className="vds-chat-quick-item"
                onClick={() => sendDummyChatMessage("문서 전체에서 논리 비약이나 출처가 빠진 부분을 점검해 줘")}
              >
                <ShieldCheck size={13} className="vds-chat-quick-ico" />
                <span>논리 비약 · 빠진 출처 점검하기</span>
                <ChevronRight size={13} className="vds-chat-quick-arr" />
              </button>
            </div>

            <div className="vds-chat-examples">
              <div className="vds-chat-examples-label">이렇게 물어보세요</div>
              <button
                type="button"
                className="vds-chat-example-pill"
                onClick={() => sendDummyChatMessage("이 문서에서 근거가 약한 문단을 찾아서 보강해 줘")}
              >
                “이 문서에서 근거가 약한 문단을 찾아서 보강해 줘”
              </button>
              <button
                type="button"
                className="vds-chat-example-pill"
                onClick={() => sendDummyChatMessage("참고 자료를 바탕으로 결론 초안을 3줄로 정리해 줘")}
              >
                “참고 자료를 바탕으로 결론 초안을 3줄로 정리해 줘”
              </button>
            </div>

            <button type="button" className="vds-chat-demo-link" onClick={restoreDemoChat}>
              <RotateCcw size={12} />
              <span>데모 대화 다시 보기</span>
            </button>
          </div>
        ) : (
          j.messages.map((msg) => (
            <ChatMessageCard
              key={msg.id}
              msg={msg}
              onOpenSendMenu={setSendMenu}
            />
          ))
        )}
      </div>

      {/* ① Floating Selection Bar for partial insert & Quote inside AI Chat */}
      {chatSelection && (
        <div
          className="jenni-chat-sel-bar"
          style={{ top: chatSelection.top, left: chatSelection.left }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="jenni-chat-sel-split">
            <button
              type="button"
              className="jenni-chat-sel-primary"
              title="현재 활성 문서에 바로 삽입"
              onClick={() => {
                sendTextToSmartDefault(chatSelection.text, "cursor");
                window.getSelection()?.removeAllRanges();
                setChatSelection(null);
              }}
            >
              <Plus size={12} />
              <span>삽입</span>
            </button>
            <button
              type="button"
              className="jenni-chat-sel-caret"
              title="보낼 위치 선택 (문서 · 아웃라인 · 스캐폴드 · Notes · AI 채팅)"
              aria-label="보낼 위치 선택"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const text = chatSelection.text;
                setSendMenu({
                  text,
                  top: r.bottom + 6,
                  left: r.left - 80,
                  onDone: () => {
                    window.getSelection()?.removeAllRanges();
                    setChatSelection(null);
                  },
                });
              }}
            >
              <ChevronDown size={12} />
            </button>
          </div>
          <button
            type="button"
            className="jenni-chat-sel-btn"
            onClick={() => {
              const t = chatSelection.text;
              addChatContextChip({
                kind: "quote",
                label: t.length > 26 ? `"${t.slice(0, 24)}…"` : `"${t}"`,
                detail: t,
              });
              window.getSelection()?.removeAllRanges();
              setChatSelection(null);
            }}
          >
            <Quote size={12} />
            <span>인용 질문</span>
          </button>
          <button
            type="button"
            className="jenni-chat-sel-btn"
            aria-label="선택 복사"
            title="복사"
            onClick={() => {
              void navigator.clipboard?.writeText(chatSelection.text);
              notice("선택한 내용이 복사되었습니다");
              window.getSelection()?.removeAllRanges();
              setChatSelection(null);
            }}
          >
            <Copy size={12} />
          </button>
        </div>
      )}

      <SendToTargetPopover request={sendMenu} onClose={() => setSendMenu(null)} />

      {/* Bottom Composer — pixel-matched to Jenni AI */}
      <div className="jenni-composer-wrap">
        {mentionOpen && (
          <div className="jenni-mention-popover">
            {mentionHighlights.length > 0 && (
              <>
                <div className="jenni-mention-head">Fabric 하이라이트 · 클립 (@)</div>
                {mentionHighlights.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="jenni-mention-item"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const el = composerRef.current;
                      const sel = window.getSelection();
                      if (el && sel && sel.rangeCount > 0 && el.contains(sel.anchorNode) && sel.anchorNode?.nodeType === Node.TEXT_NODE) {
                        const textNode = sel.anchorNode as Text;
                        const before = textNode.data.slice(0, sel.anchorOffset);
                        const match = before.match(/(?:^|\s)(@[^\s]*)$/);
                        if (match) {
                          const start = sel.anchorOffset - match[1].length;
                          const r = document.createRange();
                          r.setStart(textNode, start);
                          r.setEnd(textNode, sel.anchorOffset);
                          sel.removeAllRanges();
                          sel.addRange(r);
                        }
                      }
                      insertChipAtCaret({
                        id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                        kind: "quote",
                        label: (m.title || m.excerpt).slice(0, 28),
                        path: m.pdfPath.startsWith("http") ? undefined : m.pdfPath,
                        detail: `${m.excerpt}${m.note ? `\n메모: ${m.note}` : ""}`,
                      });
                      setMentionOpen(false);
                      setMentionQuery("");
                    }}
                  >
                    <Quote size={13} />
                    <span className="jenni-mention-name">{m.title || m.excerpt.slice(0, 36)}</span>
                    <span className="jenni-mention-ext">{m.aiSpace ?? "클립"}</span>
                  </button>
                ))}
              </>
            )}
            <div className="jenni-mention-head">볼트 파일 · 폴더 언급 (@)</div>
            {vaultItems.map((item) => (
              <button
                key={item.path}
                type="button"
                className="jenni-mention-item"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertMention(item.name, item.path, item.isFolder)}
              >
                {item.isFolder ? <Folder size={13} /> : <FileText size={13} />}
                <span className="jenni-mention-name">{item.name}</span>
                <span className="jenni-mention-ext">{item.ext}</span>
              </button>
            ))}
          </div>
        )}

        {/* Top context/toggle chip bar */}
        <div className="jenni-composer-chips">
          <div className="jenni-popover-anchor">
            <button
              type="button"
              className="jenni-chip-plus"
              aria-label="컨텍스트 추가"
              title="컨텍스트 추가"
              onClick={() => setAttachOpen((v) => !v)}
            >
              <Plus size={14} />
            </button>
            {attachOpen && (
              <div className="jenni-attach-popover">
                <button
                  type="button"
                  onClick={() => {
                    jenniUi.set({ includeCurrentDoc: true });
                    setAttachOpen(false);
                  }}
                >
                  <FileText size={13} /> 현재 문서 포함
                </button>
                {source && (
                  <button
                    type="button"
                    onClick={() => {
                      jenniUi.set({ includeSource: true });
                      setAttachOpen(false);
                    }}
                  >
                    <Quote size={13} /> 보고 있는 출처 포함
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMentionOpen(true);
                    setAttachOpen(false);
                  }}
                >
                  <Library size={13} /> 볼트 파일에서 선택 (@)
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className={cx("jenni-chip-toggle", j.webSearchEnabled && "is-on")}
            onClick={() => jenniUi.set({ webSearchEnabled: !j.webSearchEnabled })}
          >
            <Globe size={13} />
            <span>웹 묻기</span>
          </button>

          <button
            type="button"
            className={cx("jenni-chip-toggle", j.libraryEnabled && "is-on")}
            onClick={() => jenniUi.set({ libraryEnabled: !j.libraryEnabled })}
          >
            <Library size={13} />
            <span>라이브러리 묻기</span>
          </button>

          {tabSnapshot.allTabs.length > 0 && (
            <div className="jenni-popover-anchor" ref={tabsMenuRef}>
              <button
                type="button"
                className={cx(
                  "jenni-chip-toggle",
                  selectedTabPaths.length > 0 && "is-on",
                )}
                title={
                  tabCtx.mode === "active-group" && activeTabGroup
                    ? `활성 탭 그룹 "${activeTabGroup.title}" 자동 추적 (${selectedTabPaths.length}개 탭)`
                    : selectedTabPaths.length > 0
                      ? `열린 탭 ${selectedTabPaths.length}/${tabSnapshot.allTabs.length}개 컨텍스트 포함`
                      : "열린 탭 / 탭 그룹 컨텍스트 선택"
                }
                onClick={() => setTabsMenuOpen((v) => !v)}
              >
                {tabCtx.mode === "active-group" && activeTabGroup ? (
                  <span
                    className="jenni-tabs-dot"
                    style={{ background: activeTabGroup.hex }}
                  />
                ) : (
                  <Layers size={13} />
                )}
                <span>
                  {tabCtx.mode === "active-group" && activeTabGroup
                    ? `${activeTabGroup.title} (${selectedTabPaths.length})`
                    : tabCtx.mode === "off"
                      ? "열린 탭 끔"
                      : `열린 탭 ${selectedTabPaths.length}/${tabSnapshot.allTabs.length}`}
                </span>
                <ChevronDown size={11} />
              </button>

              {tabsMenuOpen && (
                <div className="jenni-tabs-pop">
                  <div className="jenni-tabs-pop-head">
                    <span className="jenni-tabs-pop-title">열린 탭 · 그룹 컨텍스트</span>
                    <div className="jenni-tabs-pop-actions">
                      <button
                        type="button"
                        onClick={() => {
                          aiTabContextStore.set({
                            mode: "manual",
                            selectedPaths: tabSnapshot.allTabs.map((t) => t.path),
                          });
                        }}
                      >
                        모두 선택
                      </button>
                      <button
                        type="button"
                        onClick={() => setAiTabContextMode("off")}
                      >
                        끄기
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={cx(
                      "jenni-tabs-auto-row",
                      tabCtx.mode === "active-group" && "is-on",
                    )}
                    onClick={() =>
                      setAiTabContextMode(
                        tabCtx.mode === "active-group" ? "off" : "active-group",
                      )
                    }
                  >
                    <span className="jenni-tabs-check">
                      {tabCtx.mode === "active-group" && <Check size={10} />}
                    </span>
                    <span className="jenni-tabs-auto-label">
                      활성 탭 그룹 자동 추적
                      <small>
                        {activeTabGroup
                          ? `현재: ${activeTabGroup.title} (${activeTabGroup.tabs.length})`
                          : "활성 탭이 그룹에 속하면 자동 전환"}
                      </small>
                    </span>
                  </button>

                  <div className="jenni-tabs-pop-list">
                    {tabSnapshot.groups.map((g) => {
                      const groupPaths = g.tabs.map((t) => t.path);
                      const checkedCount = groupPaths.filter((p) =>
                        selectedTabPaths.includes(p),
                      ).length;
                      const allChecked =
                        groupPaths.length > 0 && checkedCount === groupPaths.length;
                      return (
                        <div key={g.id} className="jenni-tabs-group-sec">
                          <button
                            type="button"
                            className="jenni-tabs-group-head"
                            onClick={() =>
                              toggleAiTabPaths(groupPaths, !allChecked, selectedTabPaths)
                            }
                          >
                            <span
                              className={cx(
                                "jenni-tabs-check",
                                allChecked && "is-checked",
                                !allChecked && checkedCount > 0 && "is-partial",
                              )}
                            >
                              {allChecked && <Check size={10} />}
                            </span>
                            <span
                              className="jenni-tabs-dot"
                              style={{ background: g.hex }}
                            />
                            <span className="jenni-tabs-group-name">{g.title}</span>
                            {g.active && (
                              <span className="jenni-tabs-active-badge">활성</span>
                            )}
                            <span className="jenni-tabs-count">
                              {checkedCount}/{g.tabs.length}
                            </span>
                          </button>

                          {g.tabs.map((t) => {
                            const checked = selectedTabPaths.includes(t.path);
                            return (
                              <button
                                key={t.tabId}
                                type="button"
                                className={cx(
                                  "jenni-tabs-item-row",
                                  checked && "is-checked",
                                )}
                                onClick={() =>
                                  toggleAiTabPath(t.path, !checked, selectedTabPaths)
                                }
                              >
                                <span
                                  className={cx(
                                    "jenni-tabs-check",
                                    checked && "is-checked",
                                  )}
                                >
                                  {checked && <Check size={10} />}
                                </span>
                                <FileText size={11} />
                                <span className="jenni-tabs-item-name">
                                  {t.title}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}

                    {tabSnapshot.ungrouped.length > 0 && (
                      <div className="jenni-tabs-group-sec">
                        <div className="jenni-tabs-ungrouped-label">
                          그룹 외 탭 ({tabSnapshot.ungrouped.length})
                        </div>
                        {tabSnapshot.ungrouped.map((t) => {
                          const checked = selectedTabPaths.includes(t.path);
                          return (
                            <button
                              key={t.tabId}
                              type="button"
                              className={cx(
                                "jenni-tabs-item-row",
                                checked && "is-checked",
                              )}
                              onClick={() =>
                                toggleAiTabPath(t.path, !checked, selectedTabPaths)
                              }
                            >
                              <span
                                className={cx(
                                  "jenni-tabs-check",
                                  checked && "is-checked",
                                )}
                              >
                                {checked && <Check size={10} />}
                              </span>
                              <FileText size={11} />
                              <span className="jenni-tabs-item-name">
                                {t.title}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {j.includeCurrentDoc && (
            <span className="jenni-chip-context" title={activeFile?.path ?? "현재 문서"}>
              <FileText size={12} />
              <span>현재 문서</span>
              <button
                type="button"
                aria-label="현재 문서 컨텍스트 제거"
                onClick={() => jenniUi.set({ includeCurrentDoc: false })}
              >
                <X size={11} />
              </button>
            </span>
          )}

          {source && j.includeSource && (
            <span className="jenni-chip-context mod-source" title={source.item.title}>
              <Quote size={12} />
              <span>{source.item.narrativeLabel || source.item.title}</span>
              <button
                type="button"
                aria-label="출처 컨텍스트 제거"
                onClick={() => jenniUi.set({ includeSource: false })}
              >
                <X size={11} />
              </button>
            </span>
          )}
        </div>

        {/* Cropped PDF / image thumbnail strip (Jenni AI style) */}
        {j.pendingImages.length > 0 && (
          <div className="jenni-composer-images">
            {j.pendingImages.map((img) => (
              <div key={img.id} className="jenni-composer-img-thumb" title={img.label}>
                <img src={img.dataUrl} alt={img.label} />
                <button
                  type="button"
                  className="jenni-composer-img-remove"
                  aria-label={`${img.label} 제거`}
                  onClick={() => removeChatImageAttachment(img.id)}
                >
                  <X size={10} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Input box — Antigravity / Notion style inline-chip contenteditable */}
        <div className="jenni-composer-box">
          <div
            ref={composerRef}
            className="jenni-composer-editable"
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label="AI에게 질문"
            data-placeholder="AI에게 질문, @로 파일·폴더 언급 또는 파일·불릿 끌어다 놓기..."
            onInput={syncComposerState}
            onKeyUp={syncComposerState}
            onMouseUp={() => {
              const el = composerRef.current;
              const sel = window.getSelection();
              if (el && sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
                savedRangeRef.current = sel.getRangeAt(0).cloneRange();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSend();
              } else if (e.key === "Escape") {
                setMentionOpen(false);
                setMentionQuery("");
              }
            }}
            onPaste={(e) => {
              e.preventDefault();
              const plain = e.clipboardData.getData("text/plain");
              document.execCommand("insertText", false, plain);
              syncComposerState();
            }}
          />
          <div className="jenni-composer-footer">
            <div className="jenni-composer-tools">
              <button
                type="button"
                className="jenni-panel-icon-btn"
                title="파일 첨부 (더미)"
                onClick={() => setMentionOpen((v) => !v)}
              >
                <Paperclip size={15} />
              </button>
              <button
                type="button"
                className="jenni-panel-icon-btn"
                title="이미지 첨부 (더미)"
                onClick={() => notice("이미지 첨부 (추후 연결 예정)")}
              >
                <ImageIcon size={15} />
              </button>
              <button
                type="button"
                className="jenni-panel-icon-btn"
                title="문서 프롬프트 열기"
                onClick={() => jenniUi.set({ promptDrawerOpen: true })}
              >
                <BookOpen size={15} />
              </button>
            </div>
            <button
              type="button"
              className={cx("jenni-send-btn", (hasContent || j.pendingImages.length > 0) && "is-ready")}
              aria-label="전송"
              title="전송"
              onClick={handleSend}
            >
              <ArrowUp size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ChipIcon({ kind }: { kind: ContextChip["kind"] }) {
  if (kind === "folder") return <Folder size={12} />;
  if (kind === "bullet") return <ListTree size={12} />;
  if (kind === "quote") return <Quote size={12} />;
  return <FileText size={12} />;
}

const ChatMessageCard = memo(function ChatMessageCard({
  msg,
  onOpenSendMenu,
}: {
  msg: ChatMessage;
  onOpenSendMenu: (req: SendTargetRequest) => void;
}) {
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [sourceTab, setSourceTab] = useState<"refs" | "sources">("sources");
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(msg.feedback ?? null);
  useStore(docLibraryStore);
  useStore(harvestSessionStore);

  if (msg.role === "user") {
    return (
      <div className="jenni-msg-user">
        <div className="jenni-msg-user-col">
          {msg.images && msg.images.length > 0 && (
            <div className="jenni-msg-images">
              {msg.images.map((img) => (
                <div key={img.id} className="jenni-msg-img-card" title={img.label}>
                  <img src={img.dataUrl} alt={img.label} />
                  <span className="jenni-msg-img-label">{img.label}</span>
                </div>
              ))}
            </div>
          )}
          {msg.segments && msg.segments.length > 0 ? (
            <div className="jenni-msg-user-bubble">
              {msg.segments.map((seg, i) =>
                seg.type === "text" ? (
                  <span key={i}>{seg.text}</span>
                ) : (
                  <span
                    key={seg.chip.id + "-" + i}
                    className={cx("jenni-inline-chip", `mod-${seg.chip.kind}`, "is-readonly is-jumpable")}
                    title={`${seg.chip.detail ?? seg.chip.path ?? seg.chip.label}\n(클릭하면 원본 위치로 이동)`}
                    onClick={() => jumpToChipLocation(seg.chip)}
                  >
                    <span className="jenni-inline-chip-icon">
                      <ChipIcon kind={seg.chip.kind} />
                    </span>
                    <span className="jenni-inline-chip-label">{seg.chip.label}</span>
                    {seg.chip.lineRange && <span className="jenni-inline-chip-line">{seg.chip.lineRange}</span>}
                  </span>
                ),
              )}
            </div>
          ) : (
            <>
              {msg.chips && msg.chips.length > 0 && (
                <div className="jenni-msg-user-chips">
                  {msg.chips.map((c) => (
                    <span
                      key={c.id}
                      className="jenni-chip-context is-readonly is-jumpable"
                      title={`${c.detail ?? c.path ?? c.label}\n(클릭하면 원본 위치로 이동)`}
                      onClick={() => jumpToChipLocation(c)}
                    >
                      <ChipIcon kind={c.kind} />
                      <span>{c.label}</span>
                      {c.lineRange && <span className="jenni-chip-line">{c.lineRange}</span>}
                    </span>
                  ))}
                </div>
              )}
              <div className="jenni-msg-user-bubble">{msg.plainText}</div>
            </>
          )}
        </div>
      </div>
    );
  }

  const handleCopy = () => {
    void navigator.clipboard?.writeText(messageToPlainText(msg));
    setCopied(true);
    notice("답변이 복사되었습니다");
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="jenni-msg-assistant">
      {msg.sections?.map((sec, idx) => (
        <div key={idx} className="jenni-msg-section">
          {sec.heading && (
            <div className="jenni-chat-block mod-heading">
              <h3 className="jenni-msg-heading">{sec.heading}</h3>
              <button
                type="button"
                className="jenni-block-insert-btn"
                title="보낼 위치 선택 (Shift+클릭: 현재 문서에 바로 삽입)"
                aria-label="이 섹션 보내기"
                onClick={(e) => {
                  const text = sectionToMarkdown(sec);
                  if (e.shiftKey) {
                    sendTextToSmartDefault(text, "cursor");
                  } else {
                    const r = e.currentTarget.getBoundingClientRect();
                    onOpenSendMenu({ text, top: r.bottom + 6, left: r.left - 210 });
                  }
                }}
              >
                <Plus size={12} />
              </button>
            </div>
          )}

          {sec.bullets && (
            <ul className="jenni-msg-bullets">
              {sec.bullets.map((b, bi) => {
                const cit = b.citationId ? DUMMY_CITATIONS[b.citationId] : null;
                const ref = b.sourceRef;
                const bulletMd = `- ${b.lead ? `**${b.lead}** ` : ""}${b.text}${cit ? ` ${cit.inlineLabel}` : ref ? ` ${ref.item.inlineLabel}` : ""}`;
                return (
                  <li key={bi} className="jenni-chat-block mod-bullet">
                    <span className="jenni-chat-block-content">
                      {b.lead && <strong>{b.lead} </strong>}
                      <span>{b.text}</span>
                      {cit && (
                        <>
                          {" "}
                          <button
                            type="button"
                            className="jenni-inline-citation"
                            onClick={(e) => {
                              const r = e.currentTarget.getBoundingClientRect();
                              openCitationPopover(cit, { top: r.bottom + 6, left: r.left });
                            }}
                          >
                            {cit.inlineLabel}
                          </button>
                        </>
                      )}
                      {ref && (
                        <>
                          {" "}
                          <button
                            type="button"
                            className="jenni-inline-citation"
                            title="원문에서 이 부분 보기"
                            onClick={() => focusSourcePassage(ref.item, ref.passageId, ref.page, ref.summaryId)}
                          >
                            <Quote size={11} aria-hidden="true" /> {sourceCite(ref.item, ref.page)}
                          </button>
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      className="jenni-block-insert-btn"
                      title="보낼 위치 선택 (Shift+클릭: 현재 문서에 바로 삽입)"
                      aria-label="이 항목 보내기"
                      onClick={(e) => {
                        if (e.shiftKey) {
                          sendTextToSmartDefault(bulletMd, "cursor");
                        } else {
                          const r = e.currentTarget.getBoundingClientRect();
                          onOpenSendMenu({ text: bulletMd, top: r.bottom + 6, left: r.left - 210 });
                        }
                      }}
                    >
                      <Plus size={12} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {sec.paragraphs?.map((p, pi) => (
            <div key={pi} className="jenni-chat-block mod-para">
              <p className="jenni-msg-para">{p}</p>
              <button
                type="button"
                className="jenni-block-insert-btn"
                title="보낼 위치 선택 (Shift+클릭: 현재 문서에 바로 삽입)"
                aria-label="이 문단 보내기"
                onClick={(e) => {
                  if (e.shiftKey) {
                    sendTextToSmartDefault(p, "cursor");
                  } else {
                    const r = e.currentTarget.getBoundingClientRect();
                    onOpenSendMenu({ text: p, top: r.bottom + 6, left: r.left - 210 });
                  }
                }}
              >
                <Plus size={12} />
              </button>
            </div>
          ))}
        </div>
      ))}

      {/* Type.ai-style Draggable Draft Card Action Bar: ⋮⋮ | Diff로 보내기 | 문서에 추가 | 복사 */}
      <div className="jenni-msg-actions">
        <div className="jenni-msg-actions-left">
          <span
            className="tp-drag-handle"
            draggable
            title="드래그해서 본문 원하는 위치에 삽입"
            onDragStart={(e) => {
              e.dataTransfer.setData("text/plain", messageToPlainText(msg));
              e.dataTransfer.effectAllowed = "copy";
            }}
          >
            <GripVertical size={13} />
          </span>
          <button
            type="button"
            className="jenni-msg-action-btn"
            title="현재 커서/선택 구간에 인라인 Diff([✓|✕|👁])로 미리보기"
            onClick={() => sendTextToInlineDiff(messageToPlainText(msg))}
          >
            <GitCompare size={13} />
            <span>Diff 적용</span>
          </button>
          <div className="jenni-split-add">
            <button
              type="button"
              className="jenni-msg-action-btn is-split-main"
              title="현재 활성 문서에 바로 추가"
              onClick={() => sendTextToSmartDefault(messageToPlainText(msg), "end")}
            >
              <Plus size={13} />
              <span>추가</span>
            </button>
            <button
              type="button"
              className="jenni-msg-action-btn is-split-caret"
              title="보낼 위치 선택 (문서 · 아웃라인 · 스캐폴드 · Notes · AI 채팅)"
              aria-label="보낼 위치 선택"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                onOpenSendMenu({
                  text: messageToPlainText(msg),
                  top: r.bottom + 6,
                  left: r.left - 160,
                });
              }}
            >
              <ChevronDown size={12} />
            </button>
          </div>
          <button
            type="button"
            className="jenni-msg-action-btn"
            title="AI 추천 내용을 대상 문서 라이브러리의 AI 발췌로 수집"
            onClick={() => {
              const plain = messageToPlainText(msg).trim();
              if (!plain) return;
              const firstLine = plain.split("\n")[0]?.replace(/^#{1,6}\s+/, "").trim() || "AI 추천 발췌";
              harvestToLibrary({
                kind: "highlight",
                origin: "ai",
                title: firstLine.slice(0, 56) + (firstLine.length > 56 ? "…" : ""),
                insertText: plain,
                meta: "AI 총괄 매니저 추천 발췌",
                sourceRef: "AI 총괄 매니저",
                excerpt: plain,
              });
            }}
          >
            <BookmarkPlus size={13} />
            <span>라이브러리</span>
          </button>
          <button type="button" className="jenni-msg-action-btn" onClick={handleCopy}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? "복사됨" : "복사"}</span>
          </button>
        </div>
        <div className="jenni-msg-actions-right">
          <button
            type="button"
            className={cx("jenni-panel-icon-btn", feedback === "up" && "is-active")}
            aria-label="도움이 됨"
            onClick={() => setFeedback(feedback === "up" ? null : "up")}
          >
            <ThumbsUp size={13} />
          </button>
          <button
            type="button"
            className={cx("jenni-panel-icon-btn", feedback === "down" && "is-active")}
            aria-label="아쉬움"
            onClick={() => setFeedback(feedback === "down" ? null : "down")}
          >
            <ThumbsDown size={13} />
          </button>
        </div>
      </div>

      {/* Collapsible sources bundle ("18개의 출처 / APA (7th ed.)") */}
      {msg.sources && (
        <div className="jenni-sources-card">
          <button
            type="button"
            className="jenni-sources-header"
            onClick={() => setSourcesExpanded((v) => !v)}
          >
            <div className="jenni-sources-avatars" aria-hidden="true">
              {msg.sources.count === 1 ? (
                <FileText size={16} />
              ) : (
                <>
                  <span className="jenni-src-dot mod-a">C</span>
                  <span className="jenni-src-dot mod-b">d</span>
                  <span className="jenni-src-dot mod-c">h</span>
                </>
              )}
            </div>
            <div className="jenni-sources-meta">
              <div className="jenni-sources-count">{msg.sources.count}개의 출처</div>
              <div className="jenni-sources-style">{msg.sources.styleLabel}</div>
            </div>
            <ChevronDown size={15} className={cx("jenni-sources-chevron", sourcesExpanded && "is-open")} />
          </button>

          {sourcesExpanded && (
            <div className="jenni-sources-drawer">
              <div className="jenni-sources-tabs">
                <button
                  type="button"
                  className={cx(sourceTab === "sources" && "is-active")}
                  onClick={() => setSourceTab("sources")}
                >
                  출처 ({msg.sources.items.length})
                </button>
                <button
                  type="button"
                  className={cx(sourceTab === "refs" && "is-active")}
                  onClick={() => setSourceTab("refs")}
                >
                  참고문헌
                </button>
                <div className="jenni-sources-target-slot">
                  <TargetDocPicker compact />
                </div>
              </div>
              <div className="jenni-sources-list">
                {(() => {
                  const targetDoc = resolveHarvestTargetDocPath() ?? "";
                  const stored = targetDoc ? (docLibraryStore.get().byDoc[targetDoc] ?? []) : [];
                  return msg.sources.items.map((item) => {
                    const saved = stored.some(
                      (x) =>
                        x.citationId === item.id ||
                        x.insertText === item.inlineLabel ||
                        x.title === item.narrativeLabel ||
                        x.title === item.title,
                    );
                    return (
                      <div key={item.id} className="jenni-source-row-wrap">
                        <button
                          type="button"
                          className="jenni-source-row"
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            openCitationPopover(item, { top: r.bottom + 6, left: r.left - 40 });
                          }}
                        >
                          <div className="jenni-source-row-title">{item.title}</div>
                          <div className="jenni-source-row-sub">
                            {item.authors} · {item.venue} {item.year ? `(${item.year})` : ""}
                          </div>
                        </button>
                        <button
                          type="button"
                          className={cx("jenni-source-harvest-btn", saved && "is-saved")}
                          title={saved ? "이미 대상 라이브러리에 수집됨" : "대상 문서 라이브러리에 수집"}
                          onClick={(e) => {
                            e.stopPropagation();
                            harvestToLibrary({
                              kind: "citation",
                              origin: "ai",
                              title: item.narrativeLabel || item.title,
                              insertText: item.inlineLabel || item.title,
                              meta: `${item.venue} · ${item.year}`,
                              excerpt: `${item.title} — ${item.abstract}`,
                              citationId: item.id,
                              path: item.vaultPath,
                              page: item.citedPage,
                            });
                          }}
                        >
                          {saved ? <Check size={11} /> : <BookmarkPlus size={11} />}
                          <span>{saved ? "수집됨" : "수집"}</span>
                        </button>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Follow-up question chips */}
      {msg.followUps && msg.followUps.length > 0 && (
        <div className="jenni-followups">
          {msg.followUps.map((q, qi) => (
            <button
              key={qi}
              type="button"
              className="jenni-followup-btn"
              onClick={() => sendDummyChatMessage(q)}
            >
              <CornerDownRight size={13} />
              <span>{q}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* Review Panel Body (검토)                                            */
/* ------------------------------------------------------------------ */

function ReviewPaneBody() {
  const j = useStore(jenniUi);

  return (
    <div className="jenni-review-body">
      <div className="jenni-review-intro">
        <div className="jenni-review-intro-title">문서 검토</div>
        <div className="jenni-review-intro-sub">
          현재 열려 있는 문서의 근거·논리·문체를 항목별로 점검합니다. (더미 인터랙션)
        </div>
      </div>

      <div className="jenni-review-list">
        {j.reviews.map((rev) => (
          <div key={rev.id} className="jenni-review-card">
            <div className="jenni-review-card-top">
              <div className="jenni-review-card-title">
                <ShieldCheck size={15} />
                <span>{rev.title}</span>
              </div>
              <button
                type="button"
                className="jenni-review-run-btn"
                disabled={rev.status === "scanning"}
                onClick={() => runDummyReview(rev.id)}
              >
                {rev.status === "scanning" ? (
                  <>
                    <Loader2 size={12} className="jenni-spin" /> 스캔 중
                  </>
                ) : rev.status === "ok" ? (
                  "다시 스캔"
                ) : (
                  "검토 실행"
                )}
              </button>
            </div>
            <p className="jenni-review-card-desc">{rev.description}</p>
            {rev.status === "ok" && (
              <div className="jenni-review-ok">
                <Check size={13} />
                <span>{rev.summary}</span>
                {rev.lastRun && <span className="jenni-review-time">{rev.lastRun}</span>}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="jenni-review-next">
        <span>다음으로 시도하기</span>
        <button
          type="button"
          className="jenni-review-next-btn"
          onClick={() => jenniUi.set({ rightPanelMode: "chat" })}
        >
          <span>AI 채팅에서 문헌 검토 이어가기</span>
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
