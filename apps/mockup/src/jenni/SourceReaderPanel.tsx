import { useEffect, useRef, useState } from "react";
import { CornerUpLeft, X } from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, openFile, useStore } from "../app/store";
import { closeSourceReader, jenniUi, type SourceOrigin } from "./store";
import { commentsStore, selectCommentThread } from "./comments-store";
import { ReaderFindBar } from "./ReaderFindBar";
import { ReaderToolbar, SourceTopbar, type ReaderDisplay } from "./ReaderBars";
import { PdfAiOverlay } from "./PdfAiOverlay";
import { renderPageToCanvas } from "./render-page";
import type { CitationItem } from "./types";

/** The mock paper always has these three pages. */
const PAGES = [1, 2, 3];

/** Letter size at 100%, and page width in letters (`.jn-paper-page` is this many em wide). */
const BASE_FONT = 12.5;
const PAGE_EM = 44;

/**
 * Source / PDF reader tab. It shows only the document: the summary and Q&A live in the right AI
 * column, which swaps between them, and clicking a line there moves the yellow highlight here (via `tabPassageId`).
 */
export function SourceReaderPanel({
  mode = "side",
  tabItem,
  tabPage,
  tabNonce,
  tabPassageId,
  tabOrigin,
  onCloseTab,
}: {
  mode?: "side" | "tab";
  tabItem?: CitationItem;
  tabPage?: number;
  tabNonce?: number;
  /** Passage to highlight, set when a summary line or answer in the AI chat is clicked. */
  tabPassageId?: string;
  /** Where this source was opened from (e.g. a comment evidence card). */
  tabOrigin?: SourceOrigin | null;
  onCloseTab?: () => void;
} = {}) {
  const j = useStore(jenniUi);
  const pagesOpen = j.sourcePagesOpen;
  const reader =
    mode === "tab" && tabItem
      ? { item: tabItem, page: tabPage ?? tabItem.citedPage ?? 2, scrollNonce: tabNonce ?? 0 }
      : j.sourceReader;

  const [page, setPage] = useState(2);
  const [zoom, setZoom] = useState(100);
  const [display, setDisplay] = useState<ReaderDisplay>({ fit: "width", spread: false, adapt: false });
  const [searching, setSearching] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** While a jump scrolls, the page that was asked for stays the current one. */
  const jumpingUntil = useRef(0);
  const docRef = useRef<HTMLDivElement>(null);
  const [activePassageId, setActivePassageId] = useState<string>("p2-cited");
  const [pulseHighlight, setPulseHighlight] = useState(false);
  const passageRefs = useRef<Record<string, HTMLElement | null>>({});
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const item = reader?.item;
  const totalPages = PAGES.length;
  const citedPage = item?.citedPage ?? 2;

  /** False until the tab has been on screen: a tab opened behind another one has no size to scroll or draw. */
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || shown) return;
    const observer = new ResizeObserver(() => box.clientHeight > 0 && setShown(true));
    observer.observe(box);
    return () => observer.disconnect();
  }, [shown, item?.id]);
  const settled = useRef(false);

  // Fit the page to the pane, again whenever the pane changes size.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || !display.fit) return;
    const fit = () => {
      if (!box.clientHeight) return; // behind another tab
      if (display.fit === "width") {
        const width = display.spread ? (box.clientWidth - 40 - 18) / 2 : box.clientWidth - 40;
        setZoom(Math.max(40, Math.floor((width / (PAGE_EM * BASE_FONT)) * 100)));
      } else {
        const height = pageRefs.current[1]?.offsetHeight;
        if (height) setZoom((z) => Math.max(40, Math.min(300, Math.floor((z * (box.clientHeight - 36)) / height))));
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [display.fit, display.spread, item?.id]);

  const handleClose = () => {
    if (mode === "tab") {
      onCloseTab?.();
    } else {
      closeSourceReader();
    }
  };

  const focusPassage = (passageId: string, targetPage: number) => {
    jumpingUntil.current = Date.now() + 800;
    setPage(Math.max(1, Math.min(totalPages, targetPage)));
    setActivePassageId(passageId);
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
    if (!shown) return setPage(reader.page);
    jumpingUntil.current = Date.now() + 800;
    setPage(reader.page);
    const passageId = tabPassageId ?? "p2-cited";
    setActivePassageId(passageId);
    setPulseHighlight(true);
    const t1 = window.setTimeout(() => {
      // The first time, go straight there: the layout is still settling and would cut a smooth scroll short.
      const behavior = settled.current ? "smooth" : "auto";
      settled.current = true;
      const targetEl = passageRefs.current[passageId];
      if (targetEl) targetEl.scrollIntoView({ behavior, block: "center" });
      else pageRefs.current[reader.page]?.scrollIntoView({ behavior, block: "start" });
    }, 60);
    const t2 = window.setTimeout(() => setPulseHighlight(false), 1200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [reader?.item.id, reader?.page, reader?.scrollNonce, shown]);

  if (!reader || !item) return null;

  const jumpToPage = (targetPage: number) => {
    const clamped = Math.max(1, Math.min(totalPages, targetPage));
    jumpingUntil.current = Date.now() + 800;
    setPage(clamped);
    pageRefs.current[clamped]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const renderFigure = (id: string, label: string, body: React.ReactNode) => (
    <figure
      ref={(el) => {
        passageRefs.current[id] = el;
      }}
      className={cx("jn-paper-figure", activePassageId === id && "is-active")}
    >
      {body}
      <figcaption>{label}</figcaption>
    </figure>
  );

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
      className={cx(
        "jn-reader-shell",
        mode === "tab" && "mod-tab",
      )}
      aria-label="출처 원문"
      tabIndex={-1}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
          e.preventDefault();
          e.stopPropagation();
          setSearching(true);
        }
      }}
    >
      <SourceTopbar
        item={item}
        page={page}
        trailing={
          mode === "side" && (
            <button type="button" className="jn-reader-icon-btn" title="닫기" onClick={handleClose}>
              <X size={15} />
            </button>
          )
        }
      />

      <div className="jn-reader-body">
        <div className="jn-reader-doc-pane" ref={docRef}>
          <ReaderToolbar
            page={page}
            total={totalPages}
            onPage={jumpToPage}
            pagesOpen={pagesOpen}
            onTogglePages={() => jenniUi.set({ sourcePagesOpen: !pagesOpen })}
            zoom={zoom}
            onZoom={(dir) => {
              setDisplay((d) => ({ ...d, fit: null }));
              setZoom((z) => Math.max(40, Math.min(300, z + dir * 10)));
            }}
            display={display}
            onDisplay={(patch) => setDisplay((d) => ({ ...d, ...patch }))}
            extraMenu={[{ title: "인용문 위치로 이동", onClick: () => focusPassage("p2-cited", citedPage) }]}
            searching={searching}
            onSearch={() => setSearching(!searching)}
          />
          {searching && (
            <div className="jn-reader-find-anchor">
              <ReaderFindBar rootRef={scrollRef} onClose={() => setSearching(false)} />
            </div>
          )}

          {tabOrigin && (
            <div className="jn-reader-origin-bar">
              <button
                type="button"
                className="jn-reader-origin-btn"
                title="이 원문을 연 본문 위치로 이동"
                onClick={() => {
                  if (tabOrigin.threadId) {
                    selectCommentThread(tabOrigin.threadId);
                    const thread = commentsStore.get().threads.find((t) => t.id === tabOrigin.threadId);
                    if (thread?.pagePath) openFile(thread.pagePath, "current");
                    window.setTimeout(() => {
                      const view = activeEditor.api?.getEditorView();
                      if (!view || !thread) return;
                      const full = view.state.doc.toString();
                      const idx = thread.quote ? full.indexOf(thread.quote) : -1;
                      const pos =
                        idx >= 0
                          ? idx
                          : typeof thread.lineFrom === "number"
                            ? view.state.doc.line(Math.max(1, Math.min(thread.lineFrom, view.state.doc.lines))).from
                            : 0;
                      view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
                      view.focus();
                      notice("원문을 연 본문 위치로 이동했습니다");
                    }, 60);
                  } else if (tabOrigin.pagePath) {
                    openFile(tabOrigin.pagePath, "current");
                  }
                }}
              >
                <CornerUpLeft size={12} />
                <span className="jn-reader-origin-kind">{tabOrigin.label}에서 열림</span>
                {tabOrigin.quote && (
                  <span className="jn-reader-origin-quote">
                    “{tabOrigin.quote.length > 42 ? `${tabOrigin.quote.slice(0, 40)}…` : tabOrigin.quote}”
                  </span>
                )}
              </button>
            </div>
          )}

          {/* Scrollable Paper Pages with movable yellow highlight targets */}
          <div className="jn-reader-view">
          {pagesOpen && <PageThumbnails key={`${item.id}-${shown}`} docRef={docRef} current={page} onOpen={jumpToPage} />}
          <div className="jn-reader-pages">
          <PdfAiOverlay hostRef={docRef} path={item.vaultPath} title={item.narrativeLabel || item.title} />
          <div
            className={cx("jn-reader-pages-scroll", display.adapt && "mod-adapt")}
            ref={scrollRef}
            onScroll={(e) => {
              if (Date.now() < jumpingUntil.current) return;
              const box = e.currentTarget;
              if (!box.clientHeight) return;
              if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) return setPage(totalPages);
              const middle = box.getBoundingClientRect().top + box.clientHeight / 2;
              const top = (n: number) => pageRefs.current[n]?.getBoundingClientRect().top ?? Infinity;
              const last = PAGES.filter((n) => top(n) <= middle).at(-1) ?? 1;
              setPage(PAGES.find((n) => Math.abs(top(n) - top(last)) < 2) ?? last); // left page of a pair
            }}
          >
            <div
              className={cx("jn-reader-pages-inner", display.spread && "mod-spread")}
              style={{ fontSize: `${(zoom / 100) * BASE_FONT}px` }}
            >
                {/* Page 1: Article Title & Abstract */}
                <div
                  ref={(el) => {
                    pageRefs.current[1] = el;
                  }}
                  data-page={1}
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
                        이후 장에서는 핵심 방법론(2쪽), 실증 분석 결과(3쪽), 그리고 논의 및 한계(3쪽)를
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
                  data-page={2}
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
                      {renderFigure(
                        "p2-fig1",
                        "그림 1. 3단계 검증 절차",
                        <div className="jn-paper-steps">
                          <span>자료 스코핑</span>→<span>핵심 문장 발췌</span>→<span>대안 가설 비교</span>
                        </div>,
                      )}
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
                  data-page={3}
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
                      {renderFigure(
                        "p3-table1",
                        "표 1. 가설별 분석 결과",
                        <table>
                          <thead>
                            <tr>
                              <th>구분</th>
                              <th>상관관계</th>
                              <th>설명력</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <td>주 가설</td>
                              <td>일관됨</td>
                              <td>높음</td>
                            </tr>
                            <tr>
                              <td>대안 가설</td>
                              <td>일부</td>
                              <td>낮음</td>
                            </tr>
                          </tbody>
                        </table>,
                      )}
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
          </div>
        </div>
      </div>
    </aside>
  );
}

/** Page previews, drawn from the pages themselves (same look as the thumbnails of the PDF tab). */
function PageThumbnails({
  docRef,
  current,
  onOpen,
}: {
  docRef: React.RefObject<HTMLDivElement | null>;
  current: number;
  onOpen: (page: number) => void;
}) {
  const [images, setImages] = useState<Record<number, string>>({});

  useEffect(() => {
    let stale = false;
    for (const n of PAGES) {
      const page = docRef.current?.querySelector<HTMLElement>(`.jn-paper-page[data-page="${n}"]`);
      if (!page) continue;
      void renderPageToCanvas(page, 240 / page.offsetWidth, { plain: true })
        .then((canvas) => !stale && setImages((prev) => ({ ...prev, [n]: canvas.toDataURL() })))
        .catch(() => undefined); // the page number still works without its picture
    }
    return () => {
      stale = true;
    };
  }, [docRef]);

  return (
    <nav className="jn-reader-thumbs" aria-label="페이지 미리보기">
      {PAGES.map((n) => (
        <button
          key={n}
          type="button"
          className={cx("jn-reader-thumb", n === current && "is-current")}
          aria-label={`${n}쪽`}
          aria-current={n === current ? "page" : undefined}
          onClick={() => onOpen(n)}
        >
          {images[n] ? <img src={images[n]} alt="" /> : <span className="jn-reader-thumb-blank" />}
          <span>{n}</span>
        </button>
      ))}
    </nav>
  );
}
