import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowUpDown,
  BookOpen,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Library,
  ListFilter,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Undo2,
  X,
  Zap,
} from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, getWritingTab, layout, settings, useStore, vault } from "../app/store";
import { AI_EDIT_QUICK_ACTIONS, DUMMY_CITATIONS, REFINE_PRESETS } from "./dummy-data";
import { CitationCardView } from "./CitationCardView";
import {
  addChatContextChip,
  closeAiEdit,
  closeCitationPopover,
  jenniUi,
  openCitationPopover,
  toggleSaveCitation,
} from "./store";
import { refineActiveGhost } from "./useInlineGhost";

/**
 * Renders all Jenni-style modals & popovers (Prompt drawer, Inline AI Edit,
 * Citation Search, Citation Detail, Share, Upgrade).
 * Designed with clean boundaries so real backend handlers can be plugged in later.
 */
export function JenniModalHost() {
  const j = useStore(jenniUi);
  const [refineAnchor, setRefineAnchor] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    const onBlockAction = (e: Event) => {
      const detail = (e as CustomEvent<{ action: string; label?: string; text?: string }>).detail;
      if (!detail) return;
      if (detail.action === "ai-edit" || detail.action === "ai-chat") {
        const path = getWritingTab()?.view.path ?? "";
        const file = path ? vault.getFileByPath(path) : null;
        const snippet = detail.text?.trim() ?? "";
        addChatContextChip({
          kind: "selection",
          label: file ? file.name : "선택 블록",
          path: path || undefined,
          detail: snippet || path,
        });
      } else if (detail.action === "cite") {
        jenniUi.set({ citationSearchOpen: true });
      } else if (detail.action === "review") {
        settings.set({ rightOpen: true });
        jenniUi.set({ rightPanelMode: "review" });
        if (detail.label) notice(`검토 패널을 열었습니다 (${detail.label})`);
      }
    };
    const onOpenRefine = (e: Event) => {
      const detail = (e as CustomEvent<{ rect?: { top: number; left: number } }>).detail;
      setRefineAnchor(detail?.rect ?? { top: 260, left: 420 });
    };
    const onEditorCitationClick = (e: Event) => {
      const detail = (e as CustomEvent<{ label: string; rect: { top: number; left: number; bottom: number } }>).detail;
      if (!detail?.label) return;
      const norm = detail.label.toLowerCase();
      const found = Object.values(DUMMY_CITATIONS).find(
        (c) =>
          c.inlineLabel.toLowerCase() === norm ||
          norm.includes(c.authors.split(",")[0].trim().toLowerCase()),
      );
      const item =
        found ??
        ({
          id: `custom-${detail.label}`,
          inlineLabel: detail.label,
          narrativeLabel: detail.label.replace(/[()]/g, ""),
          title: `${detail.label.replace(/[()]/g, "")} 관련 참고문헌`,
          authors: detail.label.replace(/[()]/g, "").split(",")[0]?.trim() ?? "저자 미상",
          venue: "라이브러리 연결 자료",
          year: Number(detail.label.match(/(19|20)\d{2}/)?.[0] ?? 2025),
          type: "논문",
          impactFactor: "IF 0.00",
          abstract: "이 인용은 본문과 라이브러리에 연결된 근거 자료입니다.",
        } as const);
      openCitationPopover(item, { top: detail.rect.bottom + 8, left: detail.rect.left });
    };
    window.addEventListener("jenni:block-action", onBlockAction);
    window.addEventListener("jenni:open-ghost-refine", onOpenRefine);
    window.addEventListener("jenni:editor-citation-click", onEditorCitationClick);
    return () => {
      window.removeEventListener("jenni:block-action", onBlockAction);
      window.removeEventListener("jenni:open-ghost-refine", onOpenRefine);
      window.removeEventListener("jenni:editor-citation-click", onEditorCitationClick);
    };
  }, []);

  return (
    <>
      {refineAnchor && <GhostRefinePopover anchor={refineAnchor} onClose={() => setRefineAnchor(null)} />}
      {j.aiEditRequest && <AiEditModal />}
      {j.citationSearchOpen && <CitationSearchModal />}
      {j.activeCitation && <CitationDetailPopover />}
      {j.shareModalOpen && <ShareModal />}
      {j.upgradeModalOpen && <UpgradeModal />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 1. Inline Ghost Refine Popover (제안 다듬기)                         */
/* ------------------------------------------------------------------ */

function GhostRefinePopover({ anchor, onClose }: { anchor: { top: number; left: number }; onClose: () => void }) {
  const [input, setInput] = useState("");
  const style: React.CSSProperties = {
    top: Math.min(window.innerHeight - 310, Math.max(56, anchor.top)),
    left: Math.min(window.innerWidth - 290, Math.max(24, anchor.left)),
  };

  const apply = (label: string) => {
    refineActiveGhost(label);
    onClose();
  };

  return (
    <div className="jenni-popover-backdrop" onClick={onClose}>
      <div className="jenni-refine-popover-fixed" style={style} onClick={(e) => e.stopPropagation()}>
        <form
          className="jenni-refine-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) apply(input.trim());
          }}
        >
          <input
            type="text"
            placeholder="제안을 어떻게 다듬을까요?..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            autoFocus
          />
        </form>
        <div className="jenni-refine-groups">
          {REFINE_PRESETS.map((g) => (
            <div key={g.group} className="jenni-refine-group">
              <div className="jenni-refine-group-label">{g.group}</div>
              {g.items.map((item) => (
                <button key={item} type="button" className="jenni-refine-item" onClick={() => apply(item)}>
                  {item}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2. Inline AI Edit Modal (AI 편집)                                    */
/* ------------------------------------------------------------------ */

function AiEditModal() {
  const j = useStore(jenniUi);
  const req = j.aiEditRequest!;
  const [prompt, setPrompt] = useState("");
  const [phase, setPhase] = useState<"compose" | "running" | "result" | "undone">("compose");
  const [showDiff, setShowDiff] = useState(false);
  const [showWhy, setShowWhy] = useState(true);
  const [webOn, setWebOn] = useState(false);
  const [libOn, setLibOn] = useState(true);
  const [actionName, setActionName] = useState("");

  const editedPreview = `${req.selectedText} — 이러한 양식적 변화는 당대의 제도적 후원과 시각 문화의 전환을 반영한다 (배재한, 2015).`;

  const runEdit = (label: string) => {
    setActionName(label);
    setPhase("running");
    setTimeout(() => setPhase("result"), 600);
  };

  return (
    <div className="jenni-modal-backdrop" onClick={closeAiEdit}>
      <div className="jenni-aiedit-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jenni-modal-header">
          <div className="jenni-modal-title-row">
            <Sparkles size={15} className="jenni-accent-icon" />
            <span>AI 편집</span>
          </div>
          <button type="button" className="jenni-panel-icon-btn" onClick={closeAiEdit}>
            <X size={15} />
          </button>
        </div>

        <div className="jenni-aiedit-target">
          <span className="jenni-aiedit-target-label">대상 텍스트</span>
          <div className="jenni-aiedit-target-text">{req.selectedText}</div>
        </div>

        {phase === "compose" && (
          <div className="jenni-aiedit-compose">
            <div className="jenni-aiedit-input-box">
              <input
                type="text"
                placeholder="AI에게 편집 지시, @로 특정 PDF 언급..."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && prompt.trim()) runEdit(prompt.trim());
                }}
                autoFocus
              />
              <div className="jenni-aiedit-input-bar">
                <div className="jenni-aiedit-toggles">
                  <button
                    type="button"
                    className={cx("jenni-chip-toggle", webOn && "is-on")}
                    onClick={() => setWebOn((v) => !v)}
                  >
                    <Globe size={12} /> 웹
                  </button>
                  <button
                    type="button"
                    className={cx("jenni-chip-toggle", libOn && "is-on")}
                    onClick={() => setLibOn((v) => !v)}
                  >
                    <Library size={12} /> 라이브러리
                  </button>
                </div>
                <button
                  type="button"
                  className="jenni-mini-primary-btn"
                  disabled={!prompt.trim()}
                  onClick={() => runEdit(prompt.trim())}
                >
                  실행
                </button>
              </div>
            </div>

            <div className="jenni-aiedit-actions">
              {AI_EDIT_QUICK_ACTIONS.map((group) => (
                <div key={group.group} className="jenni-aiedit-group">
                  <div className="jenni-aiedit-group-title">{group.group}</div>
                  <div className="jenni-aiedit-pills">
                    {group.items.map((item) => (
                      <button
                        key={item}
                        type="button"
                        className="jenni-aiedit-pill"
                        onClick={() => runEdit(item)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {phase === "running" && (
          <div className="jenni-aiedit-running">
            <Loader2 size={16} className="jenni-spin jenni-accent-icon" />
            <span>Referencing research focus — "{actionName}" 적용 중...</span>
            <button type="button" className="jenni-mini-ghost-btn" onClick={() => setPhase("compose")}>
              중지
            </button>
          </div>
        )}

        {(phase === "result" || phase === "undone") && (
          <div className="jenni-aiedit-result">
            <div className="jenni-aiedit-result-top">
              <div className="jenni-aiedit-status">
                <Check size={14} />
                <span>{phase === "undone" ? "실행 취소됨 — 원본 복원" : "선택 항목이 대체됨"}</span>
              </div>
              <div className="jenni-aiedit-result-controls">
                <button
                  type="button"
                  className={cx("jenni-mini-ghost-btn", showDiff && "is-active")}
                  onClick={() => setShowDiff((v) => !v)}
                >
                  See edits
                </button>
                <button type="button" className="jenni-panel-icon-btn" aria-label="도움이 됨">
                  <ThumbsUp size={13} />
                </button>
                <button type="button" className="jenni-panel-icon-btn" aria-label="아쉬움">
                  <ThumbsDown size={13} />
                </button>
              </div>
            </div>

            <div className="jenni-aiedit-preview">
              {showDiff ? (
                <div className="jenni-diff-preview">
                  <del>{req.selectedText}</del>
                  <ins>{editedPreview}</ins>
                </div>
              ) : (
                <p>{editedPreview}</p>
              )}
            </div>

            <div className="jenni-aiedit-why">
              <button type="button" className="jenni-why-toggle" onClick={() => setShowWhy((v) => !v)}>
                {showWhy ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span>무엇이 변경되었고 이유는</span>
              </button>
              {showWhy && (
                <ul className="jenni-why-list">
                  <li>요청하신 "{actionName}" 기준으로 학술적 논지를 명확하게 보강했습니다.</li>
                  <li>볼트 라이브러리에서 일치하는 근거 문헌 `(배재한, 2015)`를 자동 연결했습니다.</li>
                </ul>
              )}
            </div>

            <div className="jenni-aiedit-footer">
              {phase === "result" ? (
                <>
                  <button
                    type="button"
                    className="jenni-mini-ghost-btn"
                    onClick={() => {
                      setPhase("undone");
                      notice("실행 취소되었습니다. 원본 텍스트가 복원되었습니다.");
                    }}
                  >
                    <Undo2 size={13} /> 실행 취소
                  </button>
                  <button
                    type="button"
                    className="jenni-mini-primary-btn"
                    onClick={() => {
                      notice("AI 편집 결과가 적용되었습니다 (더미)");
                      closeAiEdit();
                    }}
                  >
                    완료
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="jenni-mini-ghost-btn" onClick={() => setPhase("result")}>
                    다시 적용
                  </button>
                  <button type="button" className="jenni-mini-ghost-btn" onClick={() => setPhase("compose")}>
                    <RotateCcw size={12} /> 다시 시도
                  </button>
                  <button type="button" className="jenni-mini-ghost-btn" onClick={closeAiEdit}>
                    취소
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Citation Search Modal (@인용 — Jenni AI 1:1 design)               */
/* ------------------------------------------------------------------ */

function CitationSearchModal() {
  const j = useStore(jenniUi);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"all" | "discover" | "library">("all");
  const [sortBy, setSortBy] = useState<"relevance" | "year" | "cited">("relevance");
  const [openAccessOnly, setOpenAccessOnly] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customTitle, setCustomTitle] = useState("");
  const [customAuthor, setCustomAuthor] = useState("");
  const [customYear, setCustomYear] = useState("2026");

  const items = useMemo(() => {
    const all = Object.values(DUMMY_CITATIONS);
    const filtered = all.filter((item) => {
      if (tab === "library" && !j.savedCitationIds.includes(item.id)) return false;
      if (openAccessOnly && !item.openAccess) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        item.authors.toLowerCase().includes(q) ||
        item.venue.toLowerCase().includes(q) ||
        item.abstract.toLowerCase().includes(q)
      );
    });
    if (sortBy === "year") {
      return [...filtered].sort((a, b) => b.year - a.year);
    }
    if (sortBy === "cited") {
      return [...filtered].sort((a, b) => (b.citedBy ?? 0) - (a.citedBy ?? 0));
    }
    return filtered;
  }, [query, tab, sortBy, openAccessOnly, j.savedCitationIds]);

  const cycleSort = () => {
    const next = sortBy === "relevance" ? "year" : sortBy === "year" ? "cited" : "relevance";
    setSortBy(next);
    notice(
      next === "relevance" ? "정렬: 관련도순" : next === "year" ? "정렬: 최신 연도순" : "정렬: 인용 수순",
    );
  };

  const handleAddCustom = () => {
    const title = customTitle.trim();
    const author = customAuthor.trim() || "사용자";
    const year = Number(customYear) || 2026;
    if (!title) return;
    const id = `custom-${Date.now()}`;
    const label = `(${author}, ${year})`;
    DUMMY_CITATIONS[id] = {
      id,
      inlineLabel: label,
      narrativeLabel: `${author} (${year})`,
      title,
      authors: author,
      venue: "사용자 정의 자료",
      year,
      type: "볼트 자료",
      openAccess: true,
      abstract: `${title} — 사용자가 직접 등록한 인용 자료입니다.`,
    };
    toggleSaveCitation(id);
    setCustomTitle("");
    setCustomAuthor("");
    setCustomOpen(false);
    notice(`"${title}" 사용자 정의 인용이 추가되었습니다`);
  };

  return (
    <div
      className="jenni-popover-backdrop mod-cit-search"
      onClick={() => jenniUi.set({ citationSearchOpen: false })}
    >
      <div className="jn-cit-search-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jn-cit-search-bar">
          <Search size={15} className="jn-cit-search-ico" />
          <input
            type="text"
            placeholder="인용 검색..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {query && (
            <button type="button" className="jenni-panel-icon-btn" onClick={() => setQuery("")}>
              <X size={13} />
            </button>
          )}
        </div>

        <div className="jn-cit-toolbar">
          <div className="jn-cit-tabs">
            <button
              type="button"
              className={cx("jn-cit-tab", tab === "all" && "is-active")}
              onClick={() => setTab("all")}
            >
              전체
            </button>
            <button
              type="button"
              className={cx("jn-cit-tab", tab === "discover" && "is-active")}
              onClick={() => setTab("discover")}
            >
              발견
            </button>
            <button
              type="button"
              className={cx("jn-cit-tab", tab === "library" && "is-active")}
              onClick={() => setTab("library")}
            >
              라이브러리
            </button>
          </div>
          <div className="jn-cit-controls">
            <button
              type="button"
              className={cx("jn-cit-ctrl-btn", sortBy !== "relevance" && "is-active")}
              onClick={cycleSort}
              title="정렬 기준 변경"
            >
              <ArrowUpDown size={12} />
              <span>정렬</span>
            </button>
            <button
              type="button"
              className={cx("jn-cit-ctrl-btn", openAccessOnly && "is-active")}
              onClick={() => {
                setOpenAccessOnly((v) => !v);
                notice(openAccessOnly ? "필터 해제: 전체 자료" : "필터 적용: OPEN ACCESS만 보기");
              }}
              title="Open Access 필터"
            >
              <ListFilter size={12} />
              <span>필터</span>
            </button>
          </div>
        </div>

        <div className="jn-cit-results">
          {items.length === 0 ? (
            <div className="jn-cit-empty">일치하는 인용 자료가 없습니다.</div>
          ) : (
            items.map((item) => (
              <div key={item.id} className="jn-cit-result-item">
                <CitationCardView
                  item={item}
                  variant="list"
                  onAfterInsert={() => jenniUi.set({ citationSearchOpen: false })}
                />
              </div>
            ))
          )}
        </div>

        {customOpen ? (
          <div className="jn-cit-custom-form">
            <input
              type="text"
              placeholder="자료 제목"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
            />
            <div className="jn-cit-custom-row">
              <input
                type="text"
                placeholder="저자 (예: 홍길동)"
                value={customAuthor}
                onChange={(e) => setCustomAuthor(e.target.value)}
              />
              <input
                type="text"
                placeholder="연도"
                value={customYear}
                onChange={(e) => setCustomYear(e.target.value)}
                style={{ width: 72 }}
              />
            </div>
            <div className="jn-cit-custom-actions">
              <button type="button" className="jenni-mini-ghost-btn" onClick={() => setCustomOpen(false)}>
                취소
              </button>
              <button type="button" className="jenni-mini-primary-btn" onClick={handleAddCustom}>
                추가
              </button>
            </div>
          </div>
        ) : (
          <div className="jn-cit-footer">
            <button
              type="button"
              className="jn-cit-footer-btn"
              onClick={() => setCustomOpen(true)}
            >
              <Plus size={13} />
              <span>사용자 정의 인용 추가</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Citation Detail Popover (인용 칩 클릭 카드 — Image 3 top-left)     */
/* ------------------------------------------------------------------ */

function CitationDetailPopover() {
  const j = useStore(jenniUi);
  const { item, rect } = j.activeCitation!;
  const popRef = useRef<HTMLDivElement>(null);

  // No backdrop: pressing another citation must close this card and open that one in a single click.
  useEffect(() => {
    const onOutside = (e: Event) => {
      if (!popRef.current?.contains(e.target as Node)) closeCitationPopover();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeCitationPopover();
    };
    document.addEventListener("mousedown", onOutside, true);
    document.addEventListener("wheel", onOutside, { capture: true, passive: true });
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside, true);
      document.removeEventListener("wheel", onOutside, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const style: React.CSSProperties = rect
    ? {
        top: Math.min(window.innerHeight - 340, Math.max(56, rect.top)),
        left: Math.min(window.innerWidth - 390, Math.max(24, rect.left)),
      }
    : { top: "24%", left: "50%", transform: "translateX(-50%)" };

  return (
    <div ref={popRef} className="jn-cit-detail-popover" style={style}>
      <CitationCardView key={item.id} item={item} variant="inline" onClose={closeCitationPopover} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Share Modal & Upgrade Modal (더미 모달)                           */
/* ------------------------------------------------------------------ */

function ShareModal() {
  const [copied, setCopied] = useState(false);
  return (
    <div className="jenni-modal-backdrop" onClick={() => jenniUi.set({ shareModalOpen: false })}>
      <div className="jenni-simple-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jenni-modal-header">
          <div className="jenni-modal-title-row">
            <FileText size={16} />
            <span>문서 공유 및 내보내기</span>
          </div>
          <button
            type="button"
            className="jenni-panel-icon-btn"
            onClick={() => jenniUi.set({ shareModalOpen: false })}
          >
            <X size={15} />
          </button>
        </div>
        <div className="jenni-simple-modal-body">
          <p className="jenni-simple-modal-desc">
            현재 마크다운 문서를 링크로 공유하거나 내보냅니다. (퍼블리싱 더미 모달)
          </p>
          <div className="jenni-share-link-row">
            <input type="text" readOnly value="https://vibedoc.studio/share/draft-2026-12-17" />
            <button
              type="button"
              className="jenni-mini-primary-btn"
              onClick={() => {
                void navigator.clipboard?.writeText("https://vibedoc.studio/share/draft-2026-12-17");
                setCopied(true);
                notice("공유 링크가 복사되었습니다");
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              <span>{copied ? "복사됨" : "복사"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function UpgradeModal() {
  return (
    <div className="jenni-modal-backdrop" onClick={() => jenniUi.set({ upgradeModalOpen: false })}>
      <div className="jenni-simple-modal" onClick={(e) => e.stopPropagation()}>
        <div className="jenni-modal-header">
          <div className="jenni-modal-title-row">
            <Zap size={16} className="jenni-accent-icon" />
            <span>요금제 안내 (더미)</span>
          </div>
          <button
            type="button"
            className="jenni-panel-icon-btn"
            onClick={() => jenniUi.set({ upgradeModalOpen: false })}
          >
            <X size={15} />
          </button>
        </div>
        <div className="jenni-simple-modal-body">
          <p className="jenni-simple-modal-desc">
            무제한 AI 자동 완성, 학술 출처 자동 검증, 볼트 전체 리서치 인덱싱을 지원합니다.
          </p>
          <div className="jenni-plan-grid">
            <div className="jenni-plan-card">
              <div className="jenni-plan-name">Free</div>
              <div className="jenni-plan-price">₩0 / 월</div>
              <ul>
                <li>옵시디언 볼트 &amp; 라이브 프리뷰</li>
                <li>일일 AI 제안 및 채팅 체험</li>
              </ul>
            </div>
            <div className="jenni-plan-card is-featured">
              <div className="jenni-plan-name">Pro</div>
              <div className="jenni-plan-price">₩24,000 / 월</div>
              <ul>
                <li>무제한 AI 자동 완성 &amp; 인용 검색</li>
                <li>참고문헌 APA/MLA/IEEE 내보내기</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
