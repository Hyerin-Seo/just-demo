import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Film,
  ImagePlus,
  Link2,
  LocateFixed,
  Pencil,
  Plus,
  Quote,
  Unlock,
} from "lucide-react";
import { embedFor } from "@just-demo/editor";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, getWritingTab, useStore, vault } from "../app/store";
import { addDocLibraryItem } from "./doc-library-store";
import {
  jenniUi,
  openFileBeside,
  openPdfSource,
  openSourceReader,
  openWebBeside,
  scrollSourceReaderToQuote,
  toggleSaveCitation,
} from "./store";
import type { CitationItem } from "./types";

export interface CitationCardViewProps {
  item: CitationItem;
  /** "inline" = clicked inline citation in editor (NotebookLM carousel popover), "list" = @인용 search & Library hover */
  variant: "inline" | "list";
  carousel?: {
    index: number;
    total: number;
    onPrev: () => void;
    onNext: () => void;
  };
  onAfterInsert?: () => void;
  onClose?: () => void;
}

/**
 * Shared Citation / Source Card across:
 * 1) Inline NotebookLM-style citation popover with `< 1 / N >` source carousel
 * 2) @인용 search modal list
 * 3) Left Library preview card
 */
export function CitationCardView({
  item,
  variant,
  carousel,
  onAfterInsert,
  onClose,
}: CitationCardViewProps) {
  const j = useStore(jenniUi);
  const saved = j.savedCitationIds.includes(item.id);
  const [narrative, setNarrative] = useState(false);
  const [editing, setEditing] = useState(false);
  const [customTitle, setCustomTitle] = useState(item.title);
  const [customAuthors, setCustomAuthors] = useState(item.authors);

  useEffect(() => {
    setCustomTitle(item.title);
    setCustomAuthors(item.authors);
    setEditing(false);
  }, [item.id, item.title, item.authors]);

  const previewMedia = useMemo(() => {
    const isImage =
      item.previewKind === "image" ||
      Boolean(item.vaultPath && /\.(png|jpe?g|gif|webp|svg)$/i.test(item.vaultPath));
    const isVideo =
      item.previewKind === "video" ||
      Boolean(item.vaultPath && /\.(mp4|webm|mov|m4v|ogv)$/i.test(item.vaultPath));
    const isPdf =
      item.previewKind === "pdf" ||
      Boolean(item.vaultPath && /\.pdf$/i.test(item.vaultPath)) ||
      /\.pdf$/i.test(item.title);

    if (isImage && item.vaultPath) {
      const f = vault.getFileByPath(item.vaultPath);
      if (f) {
        const emb = embedFor(vault, f);
        if (emb && emb.kind === "image") {
          return { kind: "image" as const, src: emb.src };
        }
      }
    }
    if (isVideo) {
      return { kind: "video" as const };
    }
    if (isPdf) {
      return { kind: "pdf" as const, page: item.citedPage ?? 2 };
    }
    return null;
  }, [item.previewKind, item.vaultPath, item.title, item.citedPage]);

  const isAcademic = Boolean(
    item.isAcademic ||
      ((item.type === "논문" || item.type === "단행본" || item.type === "보고서") &&
        item.previewKind !== "highlight" &&
        !item.vaultPath),
  );
  const isHighlight = item.previewKind === "highlight" || item.type === "하이라이트";
  const isOpenInReader = j.sourceReader?.item.id === item.id;
  const citedByCount = isAcademic ? (item.citedBy ?? (item.openAccess ? 54 : 18)) : 0;
  const excerptBody = item.citedQuote ?? item.abstract;
  const highlightOriginLabel =
    item.highlightOrigin === "user"
      ? "내 밑줄"
      : item.highlightOrigin === "ai"
        ? "AI 발췌"
        : item.highlightOrigin === "comment"
          ? "코멘트 근거"
          : null;

  const findVaultLinkMatch = () => {
    const view = activeEditor.api?.getEditorView();
    if (!view || !item.vaultPath) return null;
    const doc = view.state.doc.toString();
    const target = item.vaultPath;
    const bare = target.split("/").pop() ?? target;
    const re = /(!?)\[\[([^\]|#\n]+)((?:#[^\]|\n]+)?(?:\|[^\]\n]+)?)\]\]/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(doc)) !== null) {
      const inner = m[2]?.trim() ?? "";
      if (inner === target || inner === bare || inner.endsWith(`/${bare}`)) {
        return {
          view,
          from: m.index,
          to: m.index + m[0].length,
          isEmbed: m[1] === "!",
          rawInner: m[2] + (m[3] ?? ""),
        };
      }
    }
    return { view, from: -1, to: -1, isEmbed: false, rawInner: target };
  };

  const [embedStateRev, setEmbedStateRev] = useState(0);
  const vaultLinkStatus = useMemo(() => {
    void embedStateRev;
    if (!item.vaultPath) return null;
    const match = findVaultLinkMatch();
    if (!match) return { existsInDoc: false, isEmbed: false };
    return { existsInDoc: match.from >= 0, isEmbed: match.isEmbed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.vaultPath, embedStateRev]);

  const handleToggleEmbed = () => {
    if (!item.vaultPath) return;
    const match = findVaultLinkMatch();
    if (!match) {
      notice("열려 있는 마크다운 문서가 없습니다");
      return;
    }
    const { view, from, to, isEmbed, rawInner } = match;
    if (from >= 0) {
      const replacement = isEmbed ? `[[${rawInner}]]` : `![[${rawInner}]]`;
      view.dispatch({
        changes: { from, to, insert: replacement },
      });
      setEmbedStateRev((n) => n + 1);
      notice(isEmbed ? "링크 형태로 전환했습니다" : "임베드로 전환했습니다");
      if (variant === "inline") onClose?.();
    } else {
      const pos = view.state.selection.main.head;
      const insert = `\n![[${item.vaultPath}]]\n`;
      view.dispatch({
        changes: { from: pos, to: pos, insert },
        selection: { anchor: pos + insert.length },
      });
      view.focus();
      setEmbedStateRev((n) => n + 1);
      notice("본문에 임베드로 삽입했습니다");
      onAfterInsert?.();
      if (variant === "inline") onClose?.();
    }
  };

  const handleInsert = () => {
    const label = narrative ? item.narrativeLabel : item.inlineLabel;
    if (!j.savedCitationIds.includes(item.id)) toggleSaveCitation(item.id);
    const view = activeEditor.api?.getEditorView();
    if (view) {
      const pos = view.state.selection.main.head;
      view.dispatch({
        changes: { from: pos, to: pos, insert: ` ${label}` },
        selection: { anchor: pos + label.length + 1 },
      });
      view.focus();
    }
    notice(`${label} 인용이 삽입되었습니다`);
    onAfterInsert?.();
  };

  const handleSave = () => {
    toggleSaveCitation(item.id);
    const docPath = getWritingTab()?.view.path;
    if (!saved && docPath) {
      addDocLibraryItem(docPath, {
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
    notice(saved ? "저장을 해제했습니다" : `"${item.narrativeLabel}"을(를) 라이브러리에 저장했습니다`);
  };

  const handleOpenQuote = () => {
    if (item.url) {
      openWebBeside(item.url, item.title);
      if (variant === "inline") onClose?.();
      return;
    }
    if (item.vaultPath) {
      const f = vault.getFileByPath(item.vaultPath);
      if (f) {
        const ext = f.extension.toLowerCase();
        if (ext === "pdf") {
          openPdfSource(f.path, item.citedPage ?? 1);
          const excerptForJump = item.citedQuote ?? item.abstract;
          window.setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent("jenni:pdf-scroll-highlight", {
                detail: { path: f.path, page: item.citedPage ?? 1, excerpt: excerptForJump },
              }),
            );
          }, 120);
          if (variant === "inline") onClose?.();
          return;
        }
        if (ext !== "md") {
          openFileBeside(f.path, {}, false);
          if (variant === "inline") onClose?.();
          return;
        }
      }
    }
    if (isOpenInReader) {
      scrollSourceReaderToQuote(item.citedPage ?? 2);
      notice("인용문 위치로 스크롤했습니다");
    } else {
      openSourceReader(item, item.citedPage ?? 2);
    }
    if (variant === "inline") onClose?.();
  };

  return (
    <div className={cx("jn-cit-card", `mod-${variant}`)}>
      {/* Top meta row: source type on left; academic pills ONLY for academic citations, origin pill for highlights */}
      <div className="jn-cit-meta-row">
        <span className="jn-cit-type">{item.type}</span>
        <div className="jn-cit-pills">
          {highlightOriginLabel && (
            <span className="jn-cit-pill">{highlightOriginLabel}</span>
          )}
          {isAcademic && variant === "list" && citedByCount > 0 && (
            <span className="jn-cit-pill">CITED BY {citedByCount}</span>
          )}
          {isAcademic && item.impactFactor && <span className="jn-cit-pill">{item.impactFactor}</span>}
          {isAcademic && variant === "list" && item.openAccess && (
            <span className="jn-cit-pill mod-oa">
              <Unlock size={10} className="jn-cit-oa-ico" />
              <span>OPEN ACCESS</span>
            </span>
          )}
        </div>
      </div>

      {/* Title, Meta + Optional Image/Video/PDF Thumbnail on right */}
      {editing ? (
        <div className="jn-cit-edit-fields">
          <input
            type="text"
            className="jn-cit-edit-input"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="제목"
          />
          <input
            type="text"
            className="jn-cit-edit-input"
            value={customAuthors}
            onChange={(e) => setCustomAuthors(e.target.value)}
            placeholder="저자"
          />
        </div>
      ) : (
        <div className={cx("jn-cit-head-grid", previewMedia && "has-thumb")}>
          <div className="jn-cit-head-info">
            <div className="jn-cit-title">{customTitle}</div>
            {isAcademic ? (
              <>
                <div className="jn-cit-authors">{customAuthors}</div>
                <div className="jn-cit-venue-row">
                  <span className="jn-cit-venue">{item.venue}</span>
                  {item.year > 0 && (
                    <>
                      <span className="jn-cit-dot">·</span>
                      <span className="jn-cit-year">{item.year}</span>
                    </>
                  )}
                </div>
              </>
            ) : (
              <div className="jn-cit-source-meta">
                {item.sourceRef || item.venue}
              </div>
            )}
          </div>

          {previewMedia && (
            <button
              type="button"
              className={cx("jn-cit-thumb", `mod-${previewMedia.kind}`)}
              title="클릭해 원본 열기"
              onClick={handleOpenQuote}
            >
              {previewMedia.kind === "image" ? (
                <img src={previewMedia.src} alt={customTitle} />
              ) : previewMedia.kind === "video" ? (
                <div className="jn-cit-pdf-thumb mod-video">
                  <Film size={18} />
                  <span className="jn-cit-pdf-page">MP4</span>
                </div>
              ) : (
                <div className="jn-cit-pdf-thumb">
                  <span className="jn-cit-pdf-badge">PDF</span>
                  <span className="jn-cit-pdf-line is-title" />
                  <span className="jn-cit-pdf-line" />
                  <span className="jn-cit-pdf-line is-hl" />
                  <span className="jn-cit-pdf-line is-short" />
                  <span className="jn-cit-pdf-page">p.{previewMedia.page}</span>
                </div>
              )}
            </button>
          )}
        </div>
      )}

      {/* Clean excerpt box (with optional area-capture thumbnail + yellow highlight) */}
      <div className={cx("jn-cit-excerpt-box", isHighlight && "is-highlight")}>
        {item.thumbnailDataUrl && (
          <div className="jn-cit-crop-wrap" onClick={handleOpenQuote} title="원본 크게 보기">
            <img src={item.thumbnailDataUrl} alt={customTitle} className="jn-cit-crop-img" />
          </div>
        )}
        {isAcademic && !item.thumbnailDataUrl && (
          <div className="jn-cit-excerpt-head">{customTitle}</div>
        )}
        <div className="jn-cit-excerpt-body">
          {isHighlight || item.thumbnailDataUrl ? (
            <mark className="dl-acc-hl">{excerptBody}</mark>
          ) : (
            excerptBody
          )}
        </div>
      </div>

      {/* Bottom action bar — NotebookLM `< 1 / N >` source carousel on left, `원본 보기` on right */}
      <div className="jn-cit-actions">
        <div className="jn-cit-actions-left">
          {variant === "inline" && carousel ? (
            <div className="jn-cit-pager" aria-label="출처 넘기기">
              <button
                type="button"
                className="jn-cit-pager-btn"
                disabled={carousel.total <= 1}
                onClick={carousel.onPrev}
                title="이전 출처 (←)"
              >
                <ChevronLeft size={13} />
              </button>
              <span className="jn-cit-pager-cnt">
                {carousel.index + 1} / {carousel.total}
              </span>
              <button
                type="button"
                className="jn-cit-pager-btn"
                disabled={carousel.total <= 1}
                onClick={carousel.onNext}
                title="다음 출처 (→)"
              >
                <ChevronRight size={13} />
              </button>
            </div>
          ) : (
            <>
              {variant === "list" && (
                <button
                  type="button"
                  className="jn-cit-act-btn is-strong"
                  onClick={handleInsert}
                  title={`본문에 ${item.inlineLabel} 삽입`}
                >
                  {isAcademic ? <Quote size={13} /> : <Plus size={13} />}
                  <span>{isAcademic ? "인용" : "본문에 삽입"}</span>
                </button>
              )}

              {isAcademic && variant === "list" && (
                <button
                  type="button"
                  className={cx("jn-cit-act-btn", saved && "is-saved")}
                  onClick={handleSave}
                  title="라이브러리에 저장"
                >
                  <Bookmark size={13} fill={saved ? "currentColor" : "none"} />
                  <span>{saved ? "저장됨" : "저장"}</span>
                  <ChevronDown size={11} className="jn-cit-chev" />
                </button>
              )}
            </>
          )}

          {variant === "inline" && !carousel && vaultLinkStatus && (
            <button
              type="button"
              className="jn-cit-act-btn is-strong"
              onClick={handleToggleEmbed}
              title={
                vaultLinkStatus.existsInDoc
                  ? vaultLinkStatus.isEmbed
                    ? "임베드(![[...]])를 링크([[...]])로 접기"
                    : "링크([[...]])를 본문 임베드(![[...]])로 바로 펼치기"
                  : "현재 커서 위치에 임베드(![[...]])로 삽입"
              }
            >
              {vaultLinkStatus.existsInDoc && vaultLinkStatus.isEmbed ? (
                <>
                  <Link2 size={13} />
                  <span>링크로 전환</span>
                </>
              ) : (
                <>
                  <ImagePlus size={13} />
                  <span>{vaultLinkStatus.existsInDoc ? "임베드로 전환" : "임베드로 삽입"}</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="jn-cit-actions-right">
          {variant === "inline" ? (
            <button
              type="button"
              className="jn-cit-act-btn"
              onClick={handleOpenQuote}
              title="글 옆에서 원본 열기"
            >
              <ArrowUpRight size={13} />
              <span>원본 보기</span>
            </button>
          ) : isOpenInReader ? (
            <button
              type="button"
              className="jn-cit-act-btn is-strong"
              onClick={handleOpenQuote}
              title="열린 원문 뷰어에서 해당 위치로 스크롤"
            >
              <LocateFixed size={13} />
              <span>위치로 스크롤</span>
            </button>
          ) : (item.url || item.vaultPath || isAcademic) ? (
            <button
              type="button"
              className="jn-cit-act-btn is-strong"
              onClick={handleOpenQuote}
              title="글 옆에서 원본 열기"
            >
              {item.url ? <ExternalLink size={13} /> : <FileText size={13} />}
              <span>
                {item.url
                  ? "링크 열기"
                  : isHighlight && item.citedPage
                    ? `원본 p.${item.citedPage}`
                    : isAcademic
                      ? "인용문 열기"
                      : "원본 열기"}
              </span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
