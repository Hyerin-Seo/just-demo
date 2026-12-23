import type { ReactNode } from "react";
import { Bookmark, ChevronLeft, ChevronRight, Images, MessageCircle, PanelLeft, Rows3, Search, TextAlignStart, ZoomIn, ZoomOut } from "lucide-react";
import { cx, notice, openMenu, type MenuItem } from "@just-demo/ui";
import { getWritingTab, settings, useStore, visibleTabs } from "../app/store";
import { addDocLibraryItem, docLibraryStore } from "./doc-library-store";
import { isPdfSource } from "./pdf-summary";
import { addChatContextChip, getRightPanelView, getVisibleSource, jenniUi, openSourceChat, showSourceView, toggleSaveCitation } from "./store";
import type { CitationItem } from "./types";

/* The two bars above every source, shared by the source reader and the PDF tab so they look and work alike. */

/** Title, "라이브러리에 추가", and buttons for the views that are not already in the right panel. */
export function SourceTopbar({ item, page, leading, trailing }: { item: CitationItem; page: number; leading?: ReactNode; trailing?: ReactNode }) {
  const { savedCitationIds } = useStore(jenniUi);
  const { byDoc } = useStore(docLibraryStore);
  const { rightOpen } = useStore(settings);
  const isPdf = isPdfSource(item);
  const shown = rightOpen && getVisibleSource()?.item.id === item.id ? getRightPanelView() : null;

  const doc = visibleTabs().find((t) => t.view.type === "markdown") ?? getWritingTab();
  const docPath = doc?.view.type === "markdown" ? (doc.view.path ?? "") : "";
  const inDocLibrary = (byDoc[docPath] ?? []).some((x) =>
    isPdf ? x.path === item.vaultPath : x.citationId === item.id || x.title === item.narrativeLabel,
  );
  // A PDF is saved to the library of a document, so it needs one that is open.
  const canAdd = isPdf ? Boolean(docPath) && !inDocLibrary : !inDocLibrary && !savedCitationIds.includes(item.id);

  const addToLibrary = () => {
    if (!isPdf && !savedCitationIds.includes(item.id)) toggleSaveCitation(item.id);
    if (docPath) {
      addDocLibraryItem(docPath, {
        kind: isPdf ? "pdf" : "citation",
        title: item.narrativeLabel,
        insertText: item.inlineLabel,
        meta: isPdf ? `볼트 PDF · ${item.vaultPath}` : `${item.venue} · ${item.year}`,
        excerpt: isPdf ? item.abstract || `${item.title} PDF 자료입니다.` : `${item.title} — ${item.abstract}`,
        ...(isPdf ? { path: item.vaultPath } : { citationId: item.id }),
        selectedForAi: true,
        isCandidate: false,
      });
    }
    notice(`"${item.narrativeLabel}"을(를) 라이브러리에 추가했습니다`);
  };

  const openChat = () => {
    const selected = window.getSelection()?.toString().trim() ?? "";
    if (selected.length < 2) return openSourceChat();
    addChatContextChip({
      kind: "pdf",
      label: item.narrativeLabel || item.title,
      lineRange: `p.${page}`,
      detail: `${item.title} · ${page}쪽\n${selected}`,
    });
  };

  return (
    <header className="jn-reader-topbar">
      <div className="jn-reader-topbar-left">
        {leading}
        <span className="jn-reader-title" title={item.title}>
          {item.title}
        </span>
      </div>
      <div className="jn-reader-topbar-right">
        {canAdd && (
          <button type="button" className="jn-reader-primary-btn" onClick={addToLibrary}>
            <Bookmark size={13} />
            <span>라이브러리에 추가</span>
          </button>
        )}
        {shown !== "summary" && (
          <button type="button" className="jn-reader-top-btn" onClick={() => showSourceView("summary")}>
            <TextAlignStart size={14} />
            <span>AI 요약</span>
          </button>
        )}
        {shown !== "figures" && (
          <button type="button" className="jn-reader-top-btn" onClick={() => showSourceView("figures")}>
            <Images size={14} />
            <span>그림 및 표</span>
          </button>
        )}
        {shown !== "chat" && (
          <button type="button" className="jn-reader-top-btn" title="이 출처로 질문하기 (글을 선택하면 그 부분을 첨부)" onClick={openChat}>
            <MessageCircle size={14} />
            <span>AI 채팅</span>
          </button>
        )}
        {trailing}
      </div>
    </header>
  );
}

export interface ReaderDisplay {
  fit: "width" | "height" | null;
  spread: boolean;
  adapt: boolean;
}

export function ReaderToolbar({
  page,
  total,
  onPage,
  pagesOpen,
  onTogglePages,
  zoom,
  onZoom,
  display,
  onDisplay,
  extraMenu = [],
  searching,
  onSearch,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
  pagesOpen: boolean;
  onTogglePages: () => void;
  /** Percent. */
  zoom: number;
  onZoom: (dir: 1 | -1) => void;
  display: ReaderDisplay;
  onDisplay: (patch: Partial<ReaderDisplay>) => void;
  extraMenu?: MenuItem[];
  searching: boolean;
  onSearch: () => void;
}) {
  const openDisplayMenu = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    openMenu({ x: r.left, y: r.bottom + 4 }, [
      { title: "너비에 맞춤", checked: display.fit === "width", onClick: () => onDisplay({ fit: "width" }) },
      { title: "높이에 맞춤", checked: display.fit === "height", onClick: () => onDisplay({ fit: "height" }) },
      { separator: true },
      { title: "한 쪽 보기", checked: !display.spread, onClick: () => onDisplay({ spread: false }) },
      { title: "두 쪽 보기", checked: display.spread, onClick: () => onDisplay({ spread: true }) },
      { separator: true },
      { title: "어두운 배경으로 보기", checked: display.adapt, onClick: () => onDisplay({ adapt: !display.adapt }) },
      ...(extraMenu.length ? [{ separator: true } as const, ...extraMenu] : []),
    ]);
  };

  return (
    <div className="jn-reader-subbar">
      <button
        type="button"
        className={cx("jn-reader-top-btn", pagesOpen && "is-active")}
        aria-pressed={pagesOpen}
        title={pagesOpen ? "페이지 목록 닫기" : "페이지 목록 열기"}
        onClick={onTogglePages}
      >
        <PanelLeft size={14} />
        <span>페이지</span>
      </button>
      <div className="jn-reader-subbar-group">
        <button type="button" className="jn-reader-sub-btn" aria-label="이전 페이지" onClick={() => onPage(page - 1)} disabled={page <= 1}>
          <ChevronLeft size={14} />
        </button>
        <input
          key={page}
          className="jn-reader-page-box"
          inputMode="numeric"
          aria-label="페이지 번호"
          defaultValue={page}
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onBlur={(e) => {
            const n = Number(e.currentTarget.value);
            if (Number.isInteger(n) && n >= 1 && n <= total) {
              if (n !== page) onPage(n);
            } else e.currentTarget.value = String(page);
          }}
        />
        <span className="jn-reader-page-total">/ {total || "–"}</span>
        <button type="button" className="jn-reader-sub-btn" aria-label="다음 페이지" onClick={() => onPage(page + 1)} disabled={page >= total}>
          <ChevronRight size={14} />
        </button>
      </div>
      <div className="jn-reader-subbar-group">
        <button type="button" className="jn-reader-sub-btn" title="축소" aria-label="축소" onClick={() => onZoom(-1)}>
          <ZoomOut size={14} />
        </button>
        <span className="jn-reader-zoom">{zoom}%</span>
        <button type="button" className="jn-reader-sub-btn" title="확대" aria-label="확대" onClick={() => onZoom(1)}>
          <ZoomIn size={14} />
        </button>
        <button type="button" className="jn-reader-sub-btn" title="보기 방식" aria-label="보기 방식" aria-haspopup="menu" onClick={openDisplayMenu}>
          <Rows3 size={14} />
        </button>
      </div>
      {/* PdfAiOverlay puts its "선택 항목 설명" button here. */}
      <div className="jn-reader-subbar-group jn-reader-ai-slot" />
      <div className="jn-reader-subbar-group">
        <button type="button" className={cx("jn-reader-sub-btn", searching && "is-active")} title="문서에서 검색 (Ctrl+F)" aria-label="문서에서 검색" aria-pressed={searching} onClick={onSearch}>
          <Search size={14} />
        </button>
      </div>
    </div>
  );
}
