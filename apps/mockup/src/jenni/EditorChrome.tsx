import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  AtSign,
  ChevronDown,
  ChevronRight,
  ListFilter,
  MessageSquare,
  MessageSquarePlus,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { layout, openFile, settings, ui, useStore, vault } from "../app/store";
import { DUMMY_CITATIONS } from "./dummy-data";
import { jenniUi, openAiEdit, openCitationPopover, sendDummyChatMessage } from "./store";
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
        title="현재 커서 위치에서 AI 이어쓰기 제안 (Alt+\)"
        onClick={() => triggerGhostAtCursor()}
      >
        <Sparkles size={13} />
        <span>AI 이어쓰기</span>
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
  const layoutState = useSyncExternalStore(layout.subscribe, layout.getState);
  void layoutState;

  const activePath = layout.getActiveTab()?.view.path ?? "";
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
          <Sparkles size={15} className="jenni-accent-icon" />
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
                        <Sparkles size={12} /> 생성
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
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMouseUp = () => {
      setTimeout(() => {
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
        const container = containerRef.current;
        if (!container || !anchorNode || !container.contains(anchorNode)) {
          return;
        }
        const el = anchorNode instanceof HTMLElement ? anchorNode : anchorNode.parentElement;
        if (!el || !el.closest(".cm-content, .markdown-rendered")) return;
        if (el.closest(".cm-ghost-inline")) return;

        const rect = sel.getRangeAt(0).getBoundingClientRect();
        const words = text.split(/\s+/).filter(Boolean).length;
        jenniUi.set({
          selectionBar: {
            text,
            words,
            top: Math.max(56, rect.top - 48),
            left: Math.min(window.innerWidth - 420, Math.max(320, rect.left)),
          },
        });
      }, 15);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && jenniUi.get().selectionBar) {
        jenniUi.set({ selectionBar: null });
      }
    };

    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [containerRef]);

  const bar = j.selectionBar;
  if (!bar) return null;

  return (
    <div
      ref={barRef}
      className="jenni-selection-bar"
      style={{ top: bar.top, left: bar.left }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <button
        type="button"
        className="jenni-sel-btn"
        onClick={() => jenniUi.set({ selectionBar: null, citationSearchOpen: true })}
      >
        <AtSign size={13} />
        <span>인용 찾기</span>
      </button>
      <button
        type="button"
        className="jenni-sel-btn"
        onClick={() => {
          settings.set({ rightOpen: true });
          jenniUi.set({ rightPanelMode: "chat", selectionBar: null });
          sendDummyChatMessage(`선택한 문장 검토해줘: "${bar.text.slice(0, 80)}"`);
        }}
      >
        <MessageSquare size={13} />
        <span>AI 채팅</span>
      </button>
      <button
        type="button"
        className="jenni-sel-btn is-accent"
        onClick={() => openAiEdit(bar.text, { top: bar.top + 48, left: bar.left })}
      >
        <Sparkles size={13} />
        <span>AI 편집</span>
      </button>
      <button
        type="button"
        className="jenni-sel-btn"
        onClick={() => {
          jenniUi.set({ selectionBar: null });
          notice("댓글 기능은 추후 연결됩니다 (더미)");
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
          jenniUi.set({ rightPanelMode: "review", selectionBar: null });
        }}
      >
        <ShieldCheck size={13} />
        <span>검토</span>
      </button>
      <span className="jenni-sel-count">{bar.words}단어</span>
    </div>
  );
}

/**
 * In-document References section (scrolls naturally at the bottom of the Markdown document,
 * matching Image 2 & Image 4 without pinning over editor content).
 */
export function EditorReferencesSection() {
  const j = useStore(jenniUi);
  const layoutState = useSyncExternalStore(layout.subscribe, layout.getState);
  void layoutState;

  const activePath = layout.getActiveTab()?.view.path ?? "";
  const activeFile = activePath ? vault.getFileByPath(activePath) : null;
  const backlinks = activeFile ? vault.getBacklinks(activeFile) : [];

  const savedCitations = j.savedCitationIds
    .map((id) => DUMMY_CITATIONS[id])
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  return (
    <>
      {backlinks.length > 0 && (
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
      )}

      <section className="jenni-references-doc" aria-label="References">
      <div className="jenni-references-head">
        <h3 className="jenni-references-title">References</h3>
        <div className="jenni-references-controls">
          <label className="jenni-ref-select-wrap">
            <select
              className="jenni-ref-select"
              value={j.citationStyle}
              onChange={(e) => jenniUi.set({ citationStyle: e.target.value })}
              aria-label="인용 스타일 선택"
            >
              <option value="APA (7th ed.) (ko-KR)">APA (7t... (ko-KR)</option>
              <option value="MLA (9th ed.)">MLA (9th ed.)</option>
              <option value="Chicago (17th ed.)">Chicago (17th ed.)</option>
              <option value="IEEE">IEEE</option>
            </select>
            <ChevronDown size={13} className="jenni-ref-select-icon" />
          </label>

          <button
            type="button"
            className={cx("jenni-ref-count-btn", j.referencesExpanded && "is-active")}
            onClick={() => jenniUi.set({ referencesExpanded: !j.referencesExpanded })}
          >
            출처 {savedCitations.length}
          </button>
        </div>
      </div>

      {j.referencesExpanded ? (
        <div className="jenni-ref-list-card">
          {savedCitations.map((c) => (
            <button
              key={c.id}
              type="button"
              className="jenni-ref-list-item"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                openCitationPopover(c, { top: r.top - 180, left: r.left });
              }}
            >
              <span className="jenni-ref-item-authors">
                {c.authors} ({c.year}).
              </span>{" "}
              <span>{c.title}.</span> <em>{c.venue}.</em>
            </button>
          ))}
          <button
            type="button"
            className="jenni-ref-add-btn"
            onClick={() => jenniUi.set({ citationSearchOpen: true })}
          >
            + 인용 검색 및 추가
          </button>
        </div>
      ) : (
        <div
          className="jenni-ref-banner"
          role="button"
          tabIndex={0}
          onClick={() => jenniUi.set({ referencesExpanded: true })}
          onKeyDown={(e) => e.key === "Enter" && jenniUi.set({ referencesExpanded: true })}
        >
          <Zap size={14} className="jenni-ref-banner-icon" />
          <div className="jenni-ref-banner-copy">
            <div className="jenni-ref-banner-title">
              참고문헌 자동 관리 (클릭하여 출처 {savedCitations.length}건 보기)
            </div>
            <div className="jenni-ref-banner-sub">
              본문 인용과 볼트 자료를 APA 형식으로 자동 정리하고 복사·내보내기합니다.
            </div>
          </div>
        </div>
      )}
    </section>
    </>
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
