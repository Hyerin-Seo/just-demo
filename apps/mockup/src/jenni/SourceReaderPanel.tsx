import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  FileText,
  MessageSquare,
  Minus,
  Plus,
  Search,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { layout, settings, useStore } from "../app/store";
import { addDocLibraryItem, docLibraryStore } from "./doc-library-store";
import { addChatContextChip, closeSourceReader, jenniUi, sendDummyChatMessage, toggleSaveCitation } from "./store";
import type { CitationItem } from "./types";

interface ReaderQaMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  passageId?: string;
  pageRef?: number;
}

interface SummaryBullet {
  id: string;
  passageId: string;
  text: string;
  page: number;
}

interface SummarySection {
  title: string;
  items: SummaryBullet[];
}

function buildPaperSummary(item: CitationItem): {
  headline: SummaryBullet;
  topBullets: SummaryBullet[];
  sections: SummarySection[];
} {
  const citedPage = item.citedPage ?? 2;
  return {
    headline: {
      id: "sum-headline",
      passageId: "p1-abstract",
      text: `${item.title}의 핵심 주장과 실증적 근거를 ${item.year}년 기준으로 요약했습니다.`,
      page: 1,
    },
    topBullets: [
      {
        id: "sum-top-1",
        passageId: "p1-scope",
        text: `${item.authors}의 연구는 ${item.venue}에 게재되었으며, 핵심 개념과 분석 틀을 체계적으로 정리합니다.`,
        page: 1,
      },
      {
        id: "sum-top-2",
        passageId: "p2-cited",
        text: item.abstract,
        page: citedPage,
      },
      {
        id: "sum-top-3",
        passageId: "p2-method",
        text: `본문 인용 표기 ${item.inlineLabel}는 해당 연구의 핵심 검증 결과 및 방법론적 근거와 직접 연결됩니다.`,
        page: 2,
      },
    ],
    sections: [
      {
        title: "연구 질문",
        items: [
          {
            id: "sum-rq-1",
            passageId: "p1-abstract",
            text: `이 자료는 "${item.title}"에서 제기된 핵심 문제의식과 구조적 변동을 규명하는 데 초점을 둡니다.`,
            page: 1,
          },
          {
            id: "sum-rq-2",
            passageId: "p1-rq",
            text: "기존 접근의 한계를 보완하고 실무·학술 현장에서 재현 가능한 검증 기준을 도출합니다.",
            page: 1,
          },
        ],
      },
      {
        title: "방법",
        items: [
          {
            id: "sum-m-1",
            passageId: "p2-method",
            text: "1차 원문 사료와 비교 대조군을 교차 분석하여 편향을 최소화하는 다층 검증 절차를 적용했습니다.",
            page: 2,
          },
          {
            id: "sum-m-2",
            passageId: "p2-meta",
            text: "정성적 맥락 해석과 구조화된 평가 지표를 결합해 해석의 객관성을 확보했습니다.",
            page: 2,
          },
        ],
      },
      {
        title: "결과",
        items: [
          {
            id: "sum-r-1",
            passageId: "p2-cited",
            text: item.citedQuote ?? item.abstract,
            page: citedPage,
          },
          {
            id: "sum-r-2",
            passageId: "p3-findings",
            text: "핵심 변수 간 상관관계가 일관되게 관측되었으며, 대안 가설 대비 높은 설명력을 보였습니다.",
            page: 3,
          },
        ],
      },
      {
        title: "중요한 이유",
        items: [
          {
            id: "sum-w-1",
            passageId: "p2-cited",
            text: `현재 작성 중인 문서의 논지를 뒷받침하는 직접 인용 근거(${item.inlineLabel})로 즉시 활용할 수 있습니다.`,
            page: citedPage,
          },
          {
            id: "sum-w-2",
            passageId: "p3-implications",
            text: "후속 섹션의 방법론 설계 및 비교 논의에서 기준 프레임워크로 확장 가능합니다.",
            page: 3,
          },
        ],
      },
      {
        title: "한계",
        items: [
          {
            id: "sum-l-1",
            passageId: "p3-limits",
            text: "표본 범위와 시기적 맥락에 따른 일반화 한계가 존재하므로, 후속 연구와의 교차 대조가 권장됩니다.",
            page: 3,
          },
        ],
      },
    ],
  };
}

/**
 * Jenni AI-style Split Source / PDF Reader mounted on the right side of the workspace:
 * - Opens cleanly to the document/PDF first with the cited passage highlighted in warm yellow.
 * - Clicking the sleek `AI 요약` button expands the right summary/Q&A column.
 * - Clicking ANY block (or `N쪽 >` pill) in `AI 요약` moves the yellow highlight directly to
 *   that exact passage inside the PDF/document and scrolls it into view!
 */
export function SourceReaderPanel({
  mode = "side",
  tabItem,
  tabPage,
  tabNonce,
  onCloseTab,
}: {
  mode?: "side" | "tab";
  tabItem?: CitationItem;
  tabPage?: number;
  tabNonce?: number;
  onCloseTab?: () => void;
} = {}) {
  const j = useStore(jenniUi);
  const libState = useStore(docLibraryStore);
  const reader =
    mode === "tab" && tabItem
      ? { item: tabItem, page: tabPage ?? tabItem.citedPage ?? 2, scrollNonce: tabNonce ?? 0 }
      : j.sourceReader;

  const [page, setPage] = useState(2);
  const [zoom, setZoom] = useState(105);
  const [showAiPane, setShowAiPane] = useState(false);
  const [isCompact, setIsCompact] = useState(false);
  const [aiPaneWidth, setAiPaneWidth] = useState<number>(300);
  const [activePassageId, setActivePassageId] = useState<string>("p2-cited");
  const [activeSummaryId, setActiveSummaryId] = useState<string | null>("sum-r-1");
  const [pulseHighlight, setPulseHighlight] = useState(false);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null);
  const [qaInput, setQaInput] = useState("");
  const shellRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = shellRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 800;
      setIsCompact(w < 720);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const startAiPaneResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = aiPaneWidth;
    document.body.classList.add("is-resizing");
    const onMove = (ev: PointerEvent) => {
      const dx = startX - ev.clientX;
      setAiPaneWidth(Math.max(240, Math.min(460, Math.round(startW + dx))));
    };
    const onUp = () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      document.body.classList.remove("is-resizing");
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
  };

  const passageRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const item = reader?.item;
  const totalPages = item?.totalPages ?? 5;
  const citedPage = item?.citedPage ?? 2;

  const handleClose = () => {
    if (mode === "tab") {
      onCloseTab?.();
    } else {
      closeSourceReader();
    }
  };

  const focusPassage = (passageId: string, targetPage: number, summaryId?: string) => {
    setPage(Math.max(1, Math.min(totalPages, targetPage)));
    setActivePassageId(passageId);
    if (summaryId !== undefined) setActiveSummaryId(summaryId);
    setPulseHighlight(true);
    window.setTimeout(() => {
      const el = passageRefs.current[passageId];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        pageRefs.current[targetPage]?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 50);
    window.setTimeout(() => setPulseHighlight(false), 1100);
  };

  useEffect(() => {
    if (!reader) return;
    setPage(reader.page);
    setActivePassageId("p2-cited");
    setActiveSummaryId("sum-r-1");
    setPulseHighlight(true);
    const t1 = window.setTimeout(() => {
      const targetEl = passageRefs.current["p2-cited"];
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        pageRefs.current[reader.page]?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 60);
    const t2 = window.setTimeout(() => setPulseHighlight(false), 1200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [reader?.item.id, reader?.page, reader?.scrollNonce]);

  useEffect(() => {
    setFeedback(null);
  }, [item?.id]);

  const summary = useMemo(() => (item ? buildPaperSummary(item) : null), [item]);

  if (!reader || !item || !summary) return null;

  const activeDocPath = layout.getActiveTab()?.view.path ?? "";
  const storedItems = activeDocPath ? (libState.byDoc[activeDocPath] ?? []) : [];
  const isInLibrary =
    j.savedCitationIds.includes(item.id) ||
    storedItems.some((x) => x.citationId === item.id || x.title === item.narrativeLabel);

  const jumpToPage = (targetPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, targetPage));
    setPage(clamped);
    pageRefs.current[clamped]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleAddToLibrary = () => {
    if (!j.savedCitationIds.includes(item.id)) toggleSaveCitation(item.id);
    if (activeDocPath) {
      addDocLibraryItem(activeDocPath, {
        kind: "citation",
        title: item.narrativeLabel,
        insertText: item.inlineLabel,
        meta: `${item.venue} · ${item.year}`,
        excerpt: `${item.title} — ${item.abstract}`,
        citationId: item.id,
        selectedForAi: true,
        isCandidate: false,
      });
    }
    notice(`"${item.narrativeLabel}"을(를) 라이브러리에 추가했습니다`);
  };

  /** Single AI Chat handoff: sends the PDF chip + question directly to the main Right AI Chat */
  const handleAskPdf = (customPrompt?: string) => {
    const q = (customPrompt ?? qaInput).trim();
    if (!q) return;
    const chip = {
      id: `chip-pdf-${Date.now()}`,
      kind: "pdf" as const,
      label: item.narrativeLabel || item.title,
      lineRange: `p.${page}`,
      detail: `${item.title} (${item.authors}, ${item.year}) · ${page}쪽\n${highlightText}`,
    };
    settings.set({ rightOpen: true });
    jenniUi.set({
      rightPanelMode: "chat",
      chatFocusNonce: jenniUi.get().chatFocusNonce + 1,
    });
    sendDummyChatMessage(q, [
      { type: "chip", chip },
      { type: "text", text: ` ${q}` },
    ]);
    if (!customPrompt) setQaInput("");
    notice(`"${item.narrativeLabel} p.${page}" 컨텍스트로 우측 AI 채팅에 질문했습니다`);
  };

  const renderPassage = (id: string, text: string) => {
    const isActive = activePassageId === id;
    return (
      <span
        ref={(el) => {
          passageRefs.current[id] = el;
        }}
        className={cx(
          "jn-paper-passage",
          isActive && "jn-paper-highlight",
          isActive && pulseHighlight && "is-pulsing",
        )}
      >
        {text}
      </span>
    );
  };

  const highlightText = item.citedQuote ?? item.abstract;

  return (
    <aside
      ref={shellRef}
      className={cx(
        "jn-reader-shell",
        mode === "tab" && "mod-tab",
        showAiPane && "has-ai-pane",
        isCompact && "is-compact",
      )}
      aria-label="인용 원문 뷰어 및 AI 요약"
    >
      {/* Top Reader Header Bar */}
      <header className="jn-reader-topbar">
        <div className="jn-reader-topbar-left">
          {mode === "side" && (
            <button
              type="button"
              className="jn-reader-icon-btn"
              title="원문 뷰어 닫기"
              onClick={handleClose}
            >
              <ChevronsRight size={16} />
            </button>
          )}
          <span className="jn-reader-title" title={item.title}>
            {item.title}
          </span>
        </div>

        <div className="jn-reader-topbar-right">
          <button
            type="button"
            className={cx("jn-reader-primary-btn", isInLibrary && "is-saved")}
            onClick={handleAddToLibrary}
          >
            {isInLibrary ? <Check size={13} /> : <Bookmark size={13} />}
            <span>{isInLibrary ? "라이브러리에 추가됨" : "라이브러리에 추가"}</span>
          </button>

          {/* Sleek, unobtrusive AI 요약 toggle button */}
          <button
            type="button"
            className={cx("jn-reader-ai-toggle", showAiPane && "is-active")}
            title={showAiPane ? "AI 요약 패널 접기" : "AI 요약 및 질문하기 열기"}
            onClick={() => {
              const next = !showAiPane;
              if (next && mode === "side") settings.set({ rightOpen: false });
              setShowAiPane(next);
            }}
          >
            <Sparkles size={13} />
            <span>AI 요약</span>
          </button>

          <button
            type="button"
            className="jn-reader-top-btn"
            title="이 자료(또는 선택한 내용)를 우측 AI 채팅 컴포저에 첨부"
            onClick={() => {
              const selected = window.getSelection()?.toString().trim();
              const snippet = selected && selected.length >= 2 ? selected : highlightText;
              addChatContextChip({
                kind: "pdf",
                label: item.narrativeLabel || item.title,
                lineRange: `p.${page}`,
                detail: `${item.title} (${item.authors}, ${item.year}) · ${page}쪽\n${snippet}`,
              });
              notice(
                selected && selected.length >= 2
                  ? `선택한 내용을 우측 AI 채팅에 첨부했습니다`
                  : `"${item.narrativeLabel}"을(를) AI 채팅 컴포저에 첨부했습니다`,
              );
            }}
          >
            <MessageSquare size={13} />
            <span>AI 채팅</span>
          </button>

          {mode === "side" && (
            <button
              type="button"
              className="jn-reader-icon-btn"
              title="닫기"
              onClick={handleClose}
            >
              <X size={15} />
            </button>
          )}
        </div>
      </header>

      {/* Main Split Body: Left PDF/Source Viewer + Collapsible Right AI Summary & Q&A */}
      <div className="jn-reader-body">
        {/* Left: PDF / Source Document Pane */}
        <div className="jn-reader-doc-pane">
          <div className="jn-reader-subbar">
            <div className="jn-reader-subbar-group">
              <span className="jn-reader-sub-label">
                <FileText size={13} /> 페이지
              </span>
              <button
                type="button"
                className="jn-reader-sub-btn"
                onClick={() => jumpToPage(page - 1)}
                disabled={page <= 1}
              >
                <ChevronLeft size={13} />
              </button>
              <span className="jn-reader-page-box">{page}</span>
              <span className="jn-reader-page-total">/ {totalPages}</span>
              <button
                type="button"
                className="jn-reader-sub-btn"
                onClick={() => jumpToPage(page + 1)}
                disabled={page >= totalPages}
              >
                <ChevronRight size={13} />
              </button>
            </div>

            <div className="jn-reader-subbar-group">
              <button
                type="button"
                className="jn-reader-sub-btn"
                title="축소"
                onClick={() => setZoom((z) => Math.max(80, z - 10))}
              >
                <Minus size={12} />
              </button>
              <span className="jn-reader-zoom">{zoom}%</span>
              <button
                type="button"
                className="jn-reader-sub-btn"
                title="확대"
                onClick={() => setZoom((z) => Math.min(140, z + 10))}
              >
                <Plus size={12} />
              </button>
            </div>

            <div className="jn-reader-subbar-group">
              <button
                type="button"
                className="jn-reader-explain-btn"
                onClick={() =>
                  handleAskPdf(`하이라이트된 인용 구간("${highlightText.slice(0, 32)}...")을 쉽게 설명해줘`)
                }
              >
                <Sparkles size={12} />
                <span>선택 항목 설명</span>
              </button>
              <button
                type="button"
                className="jn-reader-sub-btn"
                title="인용문 위치로 이동"
                onClick={() => focusPassage("p2-cited", citedPage, "sum-r-1")}
              >
                <Search size={13} />
              </button>
            </div>
          </div>

          {/* Scrollable Paper Pages with movable yellow highlight targets */}
          <div className="jn-reader-pages-scroll">
            <div
              className="jn-reader-pages-inner"
              style={{ fontSize: `${Math.round((zoom / 100) * 12.5)}px` }}
            >
                {/* Page 1: Article Title & Abstract */}
                <div
                  ref={(el) => {
                    pageRefs.current[1] = el;
                  }}
                  className={cx("jn-paper-page", page === 1 && "is-current")}
                >
                  <div className="jn-paper-journal-bar">
                    <span>ARTICLE</span>
                    <span>
                      {item.venue.toUpperCase()} | {item.year}
                    </span>
                  </div>
                  <h2 className="jn-paper-h1">{item.title}</h2>
                  <div className="jn-paper-authors">{item.authors}</div>
                  <div className="jn-paper-cols">
                    <div>
                      <h4>Abstract &amp; Introduction</h4>
                      <p>
                        {renderPassage(
                          "p1-abstract",
                          `${item.abstract} 본 연구는 기존 문헌의 분절적 해석을 넘어, 실증적 근거와 구조적 프레임워크를 결합하여 당대의 맥락과 핵심 변동을 다각도로 검증한다.`,
                        )}
                      </p>
                      <p>
                        {renderPassage(
                          "p1-rq",
                          "특히 선행 연구에서 반복적으로 제기된 해석의 불확실성을 줄이기 위해, 원문 사료와 교차 검증 지표를 병렬 배치하여 실무·학술 현장에서 재현 가능한 분석 기준을 도출한다.",
                        )}
                      </p>
                    </div>
                    <div>
                      <h4>Background &amp; Scope</h4>
                      <p>
                        {renderPassage(
                          "p1-scope",
                          `연구 대상의 범위와 인용 기준을 엄격히 한정함으로써, ${item.venue}에 게재된 핵심 개념과 검증된 근거 사이의 경계를 명확하게 유지하였다.`,
                        )}
                      </p>
                      <p>
                        이후 장에서는 핵심 방법론(2쪽), 실증 분석 결과(3쪽), 그리고 논의 및 한계(3~5쪽)를
                        순차적으로 다룬다.
                      </p>
                    </div>
                  </div>
                  <div className="jn-paper-footer">
                    <span>1</span>
                    <span>
                      {item.venue} · ({item.year})
                    </span>
                  </div>
                </div>

                {/* Page 2: Cited Passage + Methodology */}
                <div
                  ref={(el) => {
                    pageRefs.current[2] = el;
                  }}
                  className={cx("jn-paper-page", page === 2 && "is-current")}
                >
                  <div className="jn-paper-journal-bar">
                    <span>ARTICLE</span>
                    <span>
                      {item.venue.toUpperCase()} | PAGE {citedPage}
                    </span>
                  </div>
                  <div className="jn-paper-cols">
                    <div>
                      <h4>Core Analysis &amp; Cited Evidence</h4>
                      <p>
                        다수의 선행 관찰과 실증 자료를 교차 검토한 결과, 대상 영역의 구조적 전환은 단일
                        요인이 아닌 제도·인지·도구적 조건의 상호작용으로 설명된다.
                      </p>
                      <p>{renderPassage("p2-cited", highlightText)}</p>
                      <p>
                        이러한 근거는 본문 작성 과정에서 직접 인용({item.inlineLabel})으로 연결될 때 가장
                        높은 설득력을 발휘하며, 원문 문맥을 벗어나지 않는 범위에서 재해석되어야 한다.
                      </p>
                    </div>
                    <div>
                      <h4>Methodology &amp; Validation</h4>
                      <p>
                        {renderPassage(
                          "p2-method",
                          "1차 원문 사료와 비교 대조군을 교차 분석하여 편향을 최소화하는 3단계 검증 절차(자료 스코핑 → 핵심 문장 발췌 → 대안 가설 비교)를 적용했다.",
                        )}
                      </p>
                      <p>
                        {renderPassage(
                          "p2-meta",
                          `정성적 맥락 해석과 구조화된 평가 지표를 결합해 해석의 객관성을 확보했으며, 각 산출물은 출처 메타데이터(${item.authors}, ${item.year})와 페이지 위치가 함께 보존된다.`,
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="jn-paper-footer">
                    <span>2</span>
                    <span>
                      {item.venue} · ({item.year})
                    </span>
                  </div>
                </div>

                {/* Page 3+: Results, Implications & Limitations */}
                <div
                  ref={(el) => {
                    pageRefs.current[3] = el;
                  }}
                  className={cx("jn-paper-page", page >= 3 && "is-current")}
                >
                  <div className="jn-paper-journal-bar">
                    <span>RESULTS &amp; DISCUSSION</span>
                    <span>{item.venue.toUpperCase()}</span>
                  </div>
                  <div className="jn-paper-cols">
                    <div>
                      <h4>Key Findings</h4>
                      <p>
                        {renderPassage(
                          "p3-findings",
                          "분석 결과, 핵심 변수 간 상관관계가 일관되게 관측되었으며 대안 가설 대비 높은 설명력을 보였다. 이는 문맥 기반 검증과 구조화된 스캐폴딩이 품질 편차를 줄이는 핵심 요인임을 시사한다.",
                        )}
                      </p>
                      <p>
                        {renderPassage(
                          "p3-implications",
                          "따라서 본 연구의 결과는 후속 섹션의 방법론 설계 및 비교 논의에서 표준 기준 프레임워크로 확장 적용될 수 있다.",
                        )}
                      </p>
                    </div>
                    <div>
                      <h4>Limitations &amp; Future Work</h4>
                      <p>
                        {renderPassage(
                          "p3-limits",
                          "다만 표본 범위와 시기적·도메인적 맥락에 따른 일반화 한계가 존재하므로, 후속 연구에서는 확장된 데이터셋과의 지속적인 교차 대조가 권장된다.",
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="jn-paper-footer">
                    <span>3</span>
                    <span>
                      {item.venue} · ({item.year})
                    </span>
                  </div>
                </div>
            </div>
          </div>
        </div>

        {/* Right: Collapsible Jenni AI Summary + Ask this PDF pane */}
        {showAiPane && (
          <div className="jn-reader-ai-pane" style={{ width: aiPaneWidth }}>
            <div
              className="jn-reader-resizer"
              title="드래그해 AI 요약 너비 조절"
              onPointerDown={startAiPaneResize}
            />
            <div className="jn-reader-ai-head">
              <button
                type="button"
                className="jn-reader-ai-title-btn"
                title="AI 요약 패널 접기"
                onClick={() => setShowAiPane(false)}
              >
                <ChevronsRight size={14} className="jn-reader-muted" />
                <span>AI 요약</span>
              </button>
              <div className="jn-reader-ai-feedback">
                <button
                  type="button"
                  className={cx("jn-reader-fb-btn", feedback === "up" && "is-active")}
                  onClick={() => setFeedback(feedback === "up" ? null : "up")}
                  aria-label="좋아요"
                >
                  <ThumbsUp size={13} />
                </button>
                <button
                  type="button"
                  className={cx("jn-reader-fb-btn", feedback === "down" && "is-active")}
                  onClick={() => setFeedback(feedback === "down" ? null : "down")}
                  aria-label="아쉬워요"
                >
                  <ThumbsDown size={13} />
                </button>
              </div>
            </div>

            <div className="jn-reader-ai-scroll">
              <div
                role="button"
                tabIndex={0}
                className={cx(
                  "jn-reader-sum-block mod-headline",
                  activeSummaryId === summary.headline.id && "is-selected",
                )}
                onClick={() =>
                  focusPassage(summary.headline.passageId, summary.headline.page, summary.headline.id)
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    focusPassage(summary.headline.passageId, summary.headline.page, summary.headline.id);
                  }
                }}
              >
                {summary.headline.text}{" "}
                <span className="jn-page-pill">{summary.headline.page}쪽 &rsaquo;</span>
              </div>

              <ul className="jn-reader-sum-list">
                {summary.topBullets.map((b) => (
                  <li
                    key={b.id}
                    className={cx(
                      "jn-reader-sum-block",
                      activeSummaryId === b.id && "is-selected",
                    )}
                    onClick={() => focusPassage(b.passageId, b.page, b.id)}
                  >
                    <span>{b.text}</span>{" "}
                    <span className="jn-page-pill">{b.page}쪽 &rsaquo;</span>
                  </li>
                ))}
              </ul>

              {summary.sections.map((sec) => (
                <div key={sec.title} className="jn-reader-sum-sec">
                  <h4>{sec.title}</h4>
                  <ul className="jn-reader-sum-list">
                    {sec.items.map((it) => (
                      <li
                        key={it.id}
                        className={cx(
                          "jn-reader-sum-block",
                          activeSummaryId === it.id && "is-selected",
                        )}
                        onClick={() => focusPassage(it.passageId, it.page, it.id)}
                      >
                        <span>{it.text}</span>{" "}
                        <span className="jn-page-pill">{it.page}쪽 &rsaquo;</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            {/* Bottom "이 PDF에 대해 질문하기..." → hands off directly to main Right AI Chat */}
            <form
              className="jn-reader-qa-form"
              onSubmit={(e) => {
                e.preventDefault();
                handleAskPdf();
              }}
            >
              <input
                type="text"
                className="jn-reader-qa-input"
                placeholder="우측 AI 채팅에 이 자료로 질문..."
                value={qaInput}
                onChange={(e) => setQaInput(e.target.value)}
              />
              <button
                type="submit"
                className="jn-reader-qa-send"
                disabled={!qaInput.trim()}
                aria-label="질문 전송"
              >
                <ArrowUp size={14} />
              </button>
            </form>
          </div>
        )}
      </div>
    </aside>
  );
}
