import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  FileText,
  LocateFixed,
  Pencil,
  Quote,
  Unlock,
} from "lucide-react";
import { embedFor } from "@just-demo/editor";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, layout, useStore, vault } from "../app/store";
import { addDocLibraryItem } from "./doc-library-store";
import {
  jenniUi,
  openSourceReader,
  scrollSourceReaderToQuote,
  toggleSaveCitation,
} from "./store";
import type { CitationItem } from "./types";

export interface CitationCardViewProps {
  item: CitationItem;
  /** "inline" = clicked inline citation in editor (Image 3 top-left), "list" = @인용 search & Library hover (Image 5) */
  variant: "inline" | "list";
  onAfterInsert?: () => void;
  onClose?: () => void;
}

/**
 * Pixel-faithful Jenni AI Citation Card shared across:
 * 1) Inline citation click popover (Image 3 top-left)
 * 2) @인용 search modal list (Image 1 & Image 3 bottom-left)
 * 3) Left Library hover preview card (Image 4 & Image 5)
 */
export function CitationCardView({
  item,
  variant,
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
    if (isPdf) {
      return { kind: "pdf" as const, page: item.citedPage ?? 2 };
    }
    return null;
  }, [item.previewKind, item.vaultPath, item.title, item.citedPage]);

  const isOpenInReader = j.sourceReader?.item.id === item.id;
  const citedByCount = item.citedBy ?? (item.openAccess ? 54 : 18);
  const excerptBody = item.citedQuote ?? item.abstract;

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
    const docPath = layout.getActiveTab()?.view.path;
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
    if (isOpenInReader) {
      scrollSourceReaderToQuote(item.citedPage ?? 2);
      notice("인용문 위치로 스크롤했습니다");
    } else {
      openSourceReader(item, item.citedPage ?? 2, { target: "side" });
    }
    if (variant === "inline") onClose?.();
  };

  return (
    <div className={cx("jn-cit-card", `mod-${variant}`)}>
      {/* Top meta row: type on left, CITED BY / IF / OPEN ACCESS pills on right */}
      <div className="jn-cit-meta-row">
        <span className="jn-cit-type">{item.type}</span>
        <div className="jn-cit-pills">
          {variant === "list" && citedByCount > 0 && (
            <span className="jn-cit-pill">CITED BY {citedByCount}</span>
          )}
          {item.impactFactor && <span className="jn-cit-pill">{item.impactFactor}</span>}
          {variant === "list" && item.openAccess && (
            <span className="jn-cit-pill mod-oa">
              <Unlock size={10} className="jn-cit-oa-ico" />
              <span>OPEN ACCESS</span>
            </span>
          )}
        </div>
      </div>

      {/* Title, Authors, Green Venue · Year + Optional Image/PDF Thumbnail on right */}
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
            <div className="jn-cit-authors">{customAuthors}</div>
            <div className="jn-cit-venue-row">
              <span className="jn-cit-venue">{item.venue}</span>
              <span className="jn-cit-dot">·</span>
              <span className="jn-cit-year">{item.year}</span>
            </div>
          </div>

          {previewMedia && (
            <button
              type="button"
              className={cx("jn-cit-thumb", `mod-${previewMedia.kind}`)}
              title="클릭해 원문 미리보기 열기"
              onClick={handleOpenQuote}
            >
              {previewMedia.kind === "image" ? (
                <img src={previewMedia.src} alt={customTitle} />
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

      {/* Inner white bordered scrollable excerpt box (Image 3 & Image 5) */}
      <div className="jn-cit-excerpt-box">
        <div className="jn-cit-excerpt-head">{customTitle}</div>
        <div className="jn-cit-excerpt-body">{excerptBody}</div>
      </div>

      {/* Bottom action bar */}
      <div className="jn-cit-actions">
        <div className="jn-cit-actions-left">
          {variant === "list" && (
            <button
              type="button"
              className="jn-cit-act-btn is-strong"
              onClick={handleInsert}
              title={`본문에 ${item.inlineLabel} 삽입`}
            >
              <Quote size={13} />
              <span>인용</span>
            </button>
          )}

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

          {variant === "inline" && (
            <>
              <button
                type="button"
                className={cx("jn-cit-act-icon", editing && "is-active")}
                title="인용 메타데이터 편집"
                onClick={() => {
                  if (editing) notice("인용 메타데이터가 반영되었습니다");
                  setEditing((v) => !v);
                }}
              >
                <Pencil size={13} />
              </button>
              <button
                type="button"
                className={cx("jn-cit-act-icon", narrative && "is-active")}
                title={
                  narrative
                    ? `서술형: ${item.narrativeLabel} (클릭해 괄호형 전환)`
                    : `괄호형: ${item.inlineLabel} (클릭해 서술형 전환)`
                }
                onClick={() => {
                  setNarrative((v) => {
                    const next = !v;
                    notice(`표기 전환: ${next ? item.narrativeLabel : item.inlineLabel}`);
                    return next;
                  });
                }}
              >
                <ArrowLeftRight size={13} />
              </button>
            </>
          )}
        </div>

        <div className="jn-cit-actions-right">
          {variant === "inline" ? (
            <button
              type="button"
              className="jn-cit-act-btn"
              onClick={handleOpenQuote}
              title="우측 원문 뷰어에서 인용 구간 하이라이트 및 AI 요약 보기"
            >
              <ArrowUpRight size={13} />
              <span>보기</span>
            </button>
          ) : isOpenInReader ? (
            <button
              type="button"
              className="jn-cit-act-btn is-strong"
              onClick={handleOpenQuote}
              title="열린 원문 뷰어에서 인용 구간으로 스크롤"
            >
              <LocateFixed size={13} />
              <span>인용문으로 스크롤</span>
            </button>
          ) : (
            <button
              type="button"
              className="jn-cit-act-btn is-strong"
              onClick={handleOpenQuote}
              title="우측에 원문 뷰어 + 인용 하이라이트 + AI 요약 열기"
            >
              <FileText size={13} />
              <span>인용문 열기</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
