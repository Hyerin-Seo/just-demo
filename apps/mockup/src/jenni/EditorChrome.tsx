import { useEffect, useMemo, useRef, useState } from "react";
import {
  AtSign,
  ChevronDown,
  ChevronRight,
  Highlighter,
  Layers,
  ListFilter,
  MessageCircle,
  MessageSquarePlus,
  Plus,
  ShieldCheck,
  StickyNote,
  X,
} from "lucide-react";
import { setChatQuoteRanges } from "@just-demo/editor";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, getWritingTab, layout, openFile, settings, ui, useStore, vault, useLayoutState } from "../app/store";
import { captureHighlightAndOpenPopover } from "./ReadwiseHighlightPopover";
import { docLibraryStore } from "./doc-library-store";
import { DUMMY_CITATIONS } from "./dummy-data";
import { addChatContextChip, jenniUi, openCitationPopover } from "./store";
import { openNewCommentPopover } from "./comments-store";
import { findSlotsInRange, slotMemoStore } from "./slot-memo-store";
import { triggerGhostAtCursor } from "./useInlineGhost";

/**
 * Floating top-left Prompt trigger button (exact placement from Image 4)
 * + subtle "AI 이어쓰기" trigger to summon inline ghost text at any cursor line.
 */
export function EditorPromptTrigger() {
  const j = useStore(jenniUi);
  return (
    <div className="jenni-editor-top-float">
      <button
        type="button"
        className={cx("jenni-prompt-trigger-btn", j.promptDrawerOpen && "is-active")}
        title="문서 및 섹션 프롬프트"
        aria-label="문서 및 섹션 프롬프트"
        onClick={() => jenniUi.set({ promptDrawerOpen: !j.promptDrawerOpen })}
      >
        <ListFilter size={15} />
      </button>

      <button
        type="button"
        className="jenni-inline-suggest-btn"
        title="인용 검색 및 삽입 (@인용)"
        onClick={() => jenniUi.set({ citationSearchOpen: true })}
      >
        <AtSign size={13} />
        <span>인용</span>
      </button>
    </div>
  );
}

/**
 * Opaque Prompt Drawer docked cleanly inside the left edge of the center editor
 * (never overlaps or ghosts over the left Obsidian File Explorer).
 */
export function PromptDrawerPanel() {
  const j = useStore(jenniUi);
  const layoutState = useLayoutState();
  void layoutState;

  const activePath = getWritingTab()?.view.path ?? "";
  const activeFile = activePath ? vault.getFileByPath(activePath) : null;
  const headings = useMemo(() => {
    if (!activeFile || activeFile.extension !== "md") {
      return ["서론", "문헌 검토", "연구 방법론", "결과", "논의", "결론"];
    }
    const hs = vault.getHeadings(activeFile).map((h) => h.text);
    return hs.length ? hs : ["서론", "문헌 검토", "연구 방법론", "결과", "논의", "결론"];
  }, [activeFile]);

  const [openIdx, setOpenIdx] = useState(0);
  const [sourceDisabled, setSourceDisabled] = useState(false);

  if (!j.promptDrawerOpen) return null;

  return (
    <aside className="jenni-prompt-dock" aria-label="문서 프롬프트 패널">
      <div className="jenni-modal-header">
        <div className="jenni-modal-title-row">
          <span>문서 프롬프트</span>
        </div>
        <button
          type="button"
          className="jenni-panel-icon-btn"
          aria-label="닫기"
          onClick={() => jenniUi.set({ promptDrawerOpen: false })}
        >
          <X size={15} />
        </button>
      </div>

      <div className="jenni-prompt-drawer-body">
        <div className="jenni-prompt-tip">
          프롬프트로 자동 완성 및 AI 편집의 방향을 안내할 수 있습니다.
        </div>

        <label className="jenni-field-label">문서 전체 주제 및 목적</label>
        <textarea
          className="jenni-prompt-textarea"
          rows={3}
          placeholder="문서의 주제와 목적을 설명하세요..."
          value={j.docPromptText}
          onChange={(e) => jenniUi.set({ docPromptText: e.target.value })}
        />

        <div className="jenni-section-list-head">
          <span>섹션별 디렉팅 ({headings.length})</span>
          <label className="jenni-inline-toggle">
            <input
              type="checkbox"
              checked={!sourceDisabled}
              onChange={(e) => setSourceDisabled(!e.target.checked)}
            />
            <span>볼트 소스 참조</span>
          </label>
        </div>

        <div className="jenni-section-accordion">
          {headings.map((h, i) => {
            const isOpen = openIdx === i;
            return (
              <div key={`${h}-${i}`} className={cx("jenni-section-item", isOpen && "is-open")}>
                <button
                  type="button"
                  className="jenni-section-item-head"
                  onClick={() => setOpenIdx(isOpen ? -1 : i)}
                >
                  {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  <span>{h}</span>
                </button>
                {isOpen && (
                  <div className="jenni-section-item-body">
                    <textarea
                      rows={2}
                      className="jenni-section-memo"
                      defaultValue={`• ${h} 섹션의 핵심 논지와 근거 자료를 정리합니다.`}
                    />
                    <div className="jenni-section-item-actions">
                      <button
                        type="button"
                        className="jenni-mini-ghost-btn"
                        onClick={() => notice("섹션별 볼트 소스 바인딩 (추후 연결 예정)")}
                      >
                        <Plus size={12} /> 소스 선택
                      </button>
                      <button
                        type="button"
                        className="jenni-mini-primary-btn"
                        onClick={() => {
                          jenniUi.set({ promptDrawerOpen: false });
                          triggerGhostAtCursor();
                          notice(`"${h}" 섹션 인라인 제안을 띄웠습니다`);
                        }}
                      >
                        생성
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

/**
 * Floating text-selection menu inside MarkdownView
 * (인용 찾기 / AI 채팅 / AI 편집 / 댓글 / 검토 / 선택한 단어 수).
 */
export function EditorSelectionBar({ containerRef }: { containerRef: React.RefObject<HTMLDivElement | null> }) {
  const j = useStore(jenniUi);
  useStore(slotMemoStore);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const syncSelectionBar = () => {
      const container = containerRef.current;
      if (!container) return;
      if (jenniUi.get().ghostRefineOpen || document.querySelector(".jenni-refine-inline-wrap")) {
        if (jenniUi.get().selectionBar) jenniUi.set({ selectionBar: null });
        return;
      }

      // 1) Prefer CodeMirror 6's authoritative selection (handles Live Preview DOM re-renders on mouseup)
      const view = activeEditor.api?.getEditorView();
      if (view && container.contains(view.dom)) {
        const cmSel = view.state.selection.main;
        if (!cmSel.empty) {
          const text = view.state.sliceDoc(cmSel.from, cmSel.to).trim();
          if (text.length >= 2) {
            const fromCoords = view.coordsAtPos(cmSel.from);
            const toCoords = view.coordsAtPos(cmSel.to);
            const anchorCoords = fromCoords ?? toCoords;
            if (anchorCoords) {
              const words = text.split(/\s+/).filter(Boolean).length;
              jenniUi.set({
                selectionBar: {
                  text,
                  words,
                  top: Math.max(56, Math.min(window.innerHeight - 80, anchorCoords.top - 48)),
                  left: Math.max(16, Math.min(window.innerWidth - 540, anchorCoords.left)),
                },
              });
              return;
            }
          }
        }
      }

      // 2) Fallback to DOM Selection (for Reading View `.markdown-rendered`)
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        if (jenniUi.get().selectionBar) jenniUi.set({ selectionBar: null });
        return;
      }
      const text = sel.toString().trim();
      if (!text || text.length < 2) {
        if (jenniUi.get().selectionBar) jenniUi.set({ selectionBar: null });
        return;
      }
      const anchorNode = sel.anchorNode;
      if (!anchorNode || !container.contains(anchorNode)) {
        return;
      }
      const el = anchorNode instanceof HTMLElement ? anchorNode : anchorNode.parentElement;
      if (!el || !el.closest(".cm-content, .markdown-rendered")) return;
      if (el.closest(".cm-ghost-inline")) return;

      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const words = text.split(/\s+/).filter(Boolean).length;
      jenniUi.set({
        selectionBar: {
          text,
          words,
          top: Math.max(56, Math.min(window.innerHeight - 80, rect.top - 48)),
          left: Math.max(16, Math.min(window.innerWidth - 540, rect.left)),
        },
      });
    };

    const onMouseUp = () => {
      setTimeout(syncSelectionBar, 30);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.shiftKey && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
        setTimeout(syncSelectionBar, 15);
      }
    };

    const attachActiveSelectionToChat = (fallbackText?: string) => {
      const path = getWritingTab()?.view.path ?? "";
      const file = path ? vault.getFileByPath(path) : null;
      const view = activeEditor.api?.getEditorView();
      let lineRange: string | undefined;
      let snippet = fallbackText ?? "";
      let selFrom: number | undefined;
      let selTo: number | undefined;
      if (view) {
        const sel = view.state.selection.main;
        if (!sel.empty) {
          selFrom = sel.from;
          selTo = sel.to;
        }
        const fromLine = view.state.doc.lineAt(sel.from).number;
        const toLine = view.state.doc.lineAt(sel.to).number;
        lineRange = fromLine === toLine ? `#L${fromLine}` : `#L${fromLine}-${toLine}`;
        if (!snippet && !sel.empty) snippet = view.state.sliceDoc(sel.from, sel.to).trim();
      }
      addChatContextChip({
        kind: "selection",
        label: file ? file.name : "현재 문서",
        path: path || undefined,
        lineRange,
        detail: `${path ? `${path}${lineRange ? ` ${lineRange}` : ""}\n` : ""}${snippet}`,
        from: selFrom,
        to: selTo,
      });
      jenniUi.set({ selectionBar: null });
    };

    const openSelectionComment = (fallbackText?: string, anchor?: { top: number; left: number }) => {
      const path = getWritingTab()?.view.path ?? "";
      const view = activeEditor.api?.getEditorView();
      let from: number | undefined;
      let to: number | undefined;
      let lineFrom: number | undefined;
      let lineTo: number | undefined;
      let quote = fallbackText ?? "";
      let rect = anchor
        ? { top: anchor.top + 36, left: anchor.left, right: anchor.left + 120, bottom: anchor.top + 60 }
        : { top: 160, left: 480, right: 560, bottom: 184 };

      if (view) {
        const sel = view.state.selection.main;
        if (!sel.empty) {
          from = sel.from;
          to = sel.to;
          lineFrom = view.state.doc.lineAt(sel.from).number;
          lineTo = view.state.doc.lineAt(sel.to).number;
          if (!quote) quote = view.state.sliceDoc(sel.from, sel.to).trim();
          const c = view.coordsAtPos(sel.to);
          if (c) rect = { top: c.top, left: c.left, right: c.right, bottom: c.bottom };
        }
      }
      jenniUi.set({ selectionBar: null });
      openNewCommentPopover({
        pagePath: path,
        targetKind: "selection",
        from,
        to,
        lineFrom,
        lineTo,
        quote,
        rect,
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && jenniUi.get().selectionBar) {
        jenniUi.set({ selectionBar: null });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l" && !e.shiftKey) {
        const container = containerRef.current;
        const active = document.activeElement;
        if (container && active && container.contains(active)) {
          e.preventDefault();
          attachActiveSelectionToChat(jenniUi.get().selectionBar?.text);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "m") {
        const container = containerRef.current;
        const active = document.activeElement;
        if (container && active && container.contains(active)) {
          e.preventDefault();
          openSelectionComment(jenniUi.get().selectionBar?.text);
        }
      }
    };

    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    return () => {
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
    };
  }, [containerRef]);

  const bar = j.selectionBar;
  // Sync persistent highlight ranges in CodeMirror for every active AI Chat context chip belonging to this doc
  useEffect(() => {
    const view = activeEditor.api?.getEditorView();
    const container = containerRef.current;
    if (!view || !container || !container.contains(view.dom)) return;
    const activePath = getWritingTab()?.view.path ?? "";
    const chips = [...j.contextChips, ...j.pendingInlineChips];
    const ranges = chips
      .filter((ch) => (!ch.path || ch.path === activePath) && typeof ch.from === "number" && typeof ch.to === "number" && ch.to > ch.from)
      .map((ch) => ({ from: ch.from!, to: ch.to! }));
    view.dispatch({ effects: setChatQuoteRanges.of(ranges) });
  }, [j.contextChips, j.pendingInlineChips, containerRef]);

  if (!bar || j.ghostRefineOpen) return null;

  const quoteSelectionToChat = (fallbackText?: string) => {
    const path = getWritingTab()?.view.path ?? "";
    const file = path ? vault.getFileByPath(path) : null;
    const view = activeEditor.api?.getEditorView();
    let lineRange: string | undefined;
    let snippet = fallbackText ?? "";
    let selFrom: number | undefined;
    let selTo: number | undefined;
    if (view) {
      const sel = view.state.selection.main;
      if (!sel.empty) {
        selFrom = sel.from;
        selTo = sel.to;
      }
      const fromLine = view.state.doc.lineAt(sel.from).number;
      const toLine = view.state.doc.lineAt(sel.to).number;
      lineRange = fromLine === toLine ? `#L${fromLine}` : `#L${fromLine}-${toLine}`;
      if (!snippet && !sel.empty) snippet = view.state.sliceDoc(sel.from, sel.to).trim();
    }
    addChatContextChip({
      kind: "selection",
      label: file ? file.name : "현재 문서",
      path: path || undefined,
      lineRange,
      detail: `${path ? `${path}${lineRange ? ` ${lineRange}` : ""}\n` : ""}${snippet}`,
      from: selFrom,
      to: selTo,
    });
    jenniUi.set({ selectionBar: null });
  };

  return (
    <>
    <div
      ref={barRef}
      className="jenni-selection-bar"
      style={{ top: bar.top, left: bar.left }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        className="jenni-sel-btn is-accent"
        title="포스트잇 없이 선택한 문장을 바로 AI 편집·다듬기"
        onClick={() => {
          const view = activeEditor.api?.getEditorView();
          const sel = view?.state.selection.main;
          jenniUi.set({ selectionBar: null });
          window.dispatchEvent(
            new CustomEvent("jenni:block-action", {
              detail: {
                action: "ai-edit",
                text: bar.text,
                from: sel?.from,
                to: sel?.to,
                rect: { top: bar.top + 44, left: bar.left, width: 520 },
              },
            }),
          );
        }}
      >
        <span>AI 편집</span>
      </button>
      {(() => {
        const activePath = getWritingTab()?.view.path ?? "";
        const view = activeEditor.api?.getEditorView();
        const sel = view?.state.selection.main;
        const startLine = view && sel ? view.state.doc.lineAt(sel.from).number : 0;
        const endLine = view && sel ? view.state.doc.lineAt(sel.to).number : startLine;
        const matchedSlots = activePath
          ? findSlotsInRange(activePath, startLine, endLine, bar.text)
          : [];
        return (
          <button
            type="button"
            className="jenni-sel-btn"
            title={
              matchedSlots.length > 0
                ? `이 블록의 포스트잇 ${matchedSlots.length}건 열기`
                : "이 블록에 포스트잇 붙이기 (선택 사항)"
            }
            onClick={() => {
              const first = matchedSlots[0];
              jenniUi.set({ selectionBar: null });
              window.dispatchEvent(
                new CustomEvent("jenni:open-slot-fill", {
                  detail: {
                    lineNo: first?.lineNo ?? (endLine || startLine || undefined),
                    mode: sel && !sel.empty ? "rewrite" : "note",
                    selection: sel && !sel.empty ? { from: sel.from, to: sel.to, text: bar.text } : undefined,
                    includedSlotIds: matchedSlots.map((sl) => sl.id),
                  },
                }),
              );
            }}
          >
            <StickyNote size={13} />
            <span>포스트잇</span>
            {matchedSlots.length > 0 && (
              <span className="jenni-sel-note-chip">{matchedSlots.length}</span>
            )}
          </button>
        );
      })()}
      <button
        type="button"
        className="jenni-sel-btn"
        title="선택 영역에 코멘트 남기기 (Ctrl+Shift+M)"
        onClick={() => {
          const path = getWritingTab()?.view.path ?? "";
          const view = activeEditor.api?.getEditorView();
          let from: number | undefined;
          let to: number | undefined;
          let lineFrom: number | undefined;
          let lineTo: number | undefined;
          let rect = { top: bar.top + 44, left: bar.left, right: bar.left + 120, bottom: bar.top + 68 };
          if (view) {
            const sel = view.state.selection.main;
            if (!sel.empty) {
              from = sel.from;
              to = sel.to;
              lineFrom = view.state.doc.lineAt(sel.from).number;
              lineTo = view.state.doc.lineAt(sel.to).number;
              const c = view.coordsAtPos(sel.to);
              if (c) rect = { top: c.top, left: c.left, right: c.right, bottom: c.bottom };
            }
          }
          jenniUi.set({ selectionBar: null });
          openNewCommentPopover({
            pagePath: path,
            targetKind: "selection",
            from,
            to,
            lineFrom,
            lineTo,
            quote: bar.text,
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
        title="선택 영역을 AI 채팅창에 인용 첨부 (Ctrl+L)"
        onClick={() => quoteSelectionToChat(bar.text)}
      >
        <MessageCircle size={13} />
        <span>채팅에서 인용</span>
      </button>
      <button
        type="button"
        className="jenni-sel-btn"
        onClick={() => {
          settings.set({ rightOpen: true });
          jenniUi.set({ rightPanelMode: "review", selectionBar: null });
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
          const activePath = getWritingTab()?.view.path ?? "";
          const view = activeEditor.api?.getEditorView();
          const sel = view?.state.selection.main;
          const lineNo = view && sel ? view.state.doc.lineAt(sel.from).number : 1;
          const popRect = barRef.current?.getBoundingClientRect();
          const text = bar.text;
          if (view && sel) {
            view.dispatch({ selection: { anchor: sel.to } });
          }
          window.getSelection()?.removeAllRanges();
          jenniUi.set({ selectionBar: null });
          captureHighlightAndOpenPopover({
            pdfPath: activePath || "현재 문서.md",
            page: lineNo,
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
      <span className="jenni-sel-count">{bar.words}단어</span>
    </div>
    </>
  );
}

/**
 * In-document References section (scrolls naturally at the bottom of the Markdown document,
 * matching Image 2 & Image 4 without pinning over editor content).
 */
export function EditorReferencesSection() {
  const layoutState = useLayoutState();
  void layoutState;

  const activePath = getWritingTab()?.view.path ?? "";
  const activeFile = activePath ? vault.getFileByPath(activePath) : null;
  const backlinks = activeFile ? vault.getBacklinks(activeFile) : [];

  if (backlinks.length === 0) return null;

  return (
    <section className="ob-links-to-page" aria-label="Links to this page">
      <div className="ob-rail-heading">LINKS TO THIS PAGE</div>
      <div className="ob-links-list">
        {backlinks.map(({ source }) => (
          <button
            key={source.path}
            type="button"
            className="ob-backlink-item"
            data-hover-link={source.path}
            data-hover-source={activePath}
            data-hover-mod="false"
            onClick={(e) => openFile(source.path, e.ctrlKey || e.metaKey ? "tab" : "current")}
          >
            {source.basename}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Clean Obsidian Docs-style References footer for `.outline` documents (matching LINKS TO THIS PAGE). */
export function OutlineReferencesSection({ path }: { path?: string }) {
  const libState = useStore(docLibraryStore);
  const docItems = path ? (libState.byDoc[path] ?? []) : [];
  const savedCitations = docItems
    .filter((it) => it.kind === "citation" || Boolean(it.citationId))
    .map((it) => (it.citationId ? DUMMY_CITATIONS[it.citationId] : undefined))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  if (savedCitations.length === 0) return null;

  return (
    <section className="ob-links-to-page" aria-label="References">
      <div className="ob-rail-heading">REFERENCES</div>
      <div className="ob-links-list">
        {savedCitations.map((c) => (
          <button
            key={c.id}
            type="button"
            className="ob-backlink-item"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              openCitationPopover(c, { top: Math.max(56, r.top - 220), left: r.left });
            }}
          >
            {c.authors} ({c.year}) — {c.title}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Tiny unobtrusive word count badge at the bottom-right corner of the center editor pane. */
export function EditorWordCountBadge() {
  const { stats } = useStore(ui);
  const words = stats?.selection ? stats.selection.words : stats?.words ?? 0;
  return (
    <div className="jenni-editor-wordcount" title="현재 문서 단어 수">
      {words.toLocaleString()} 단어
    </div>
  );
}
