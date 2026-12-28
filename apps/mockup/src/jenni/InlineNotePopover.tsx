import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  FolderSearch,
  Library,
  Maximize2,
  Plus,
  Upload,
  X,
} from "lucide-react";
import { embedFor, importAttachments, renderPdfCover } from "@just-demo/editor";
import { cx, notice, openSuggest } from "@just-demo/ui";
import { settings, useStore, vault } from "../app/store";
import { docLibraryStore, getDocLibraryItems } from "./doc-library-store";
import { classifyRefKind } from "./InlinePromptEditor";
import { InlineOutlinePrompt, type InlineOutlinePromptHandle } from "./InlineOutlinePrompt";
import {
  parseInlineRefIds,
  stripInlineRefTokens,
  type InlinePromptRef,
  type SlotMemoRecord,
} from "./slot-memo-store";
import { openFileBeside, openSourceReader, openWebBeside } from "./store";

/**
 * Visual Thumbnail & Chip Deck for files/images/PDFs/links referenced inside a Note.
 * Shared identically by `.md` and `.outline` InlineNotePopover!
 */
export function InlineNoteThumbDeck({
  memo,
  inlineRefs,
  sources = [],
  excludedSourceKeys = [],
  pagePath,
  onOpenLightbox,
}: {
  memo: string;
  inlineRefs: Record<string, InlinePromptRef>;
  sources?: string[];
  excludedSourceKeys?: string[];
  pagePath: string;
  onOpenLightbox?: (src: string, name: string) => void;
}) {
  useStore(docLibraryStore);
  const [pdfCovers, setPdfCovers] = useState<Record<string, string>>({});

  const refItems = useMemo(() => {
    const excluded = new Set(excludedSourceKeys);
    const ids = parseInlineRefIds(memo);
    const out: Array<{
      id: string;
      kind: "image" | "pdf" | "link" | "file";
      label: string;
      target: string;
      imgSrc?: string;
    }> = [];
    const seen = new Set<string>();

    for (const id of ids) {
      const r = inlineRefs[id];
      if (!r) continue;
      const key = r.target || r.label;
      if (excluded.has(key) || excluded.has(r.label)) continue;
      const bare = r.label.split("/").pop() ?? r.label;
      if (seen.has(r.target) || seen.has(r.label) || seen.has(bare)) continue;
      seen.add(r.target);
      seen.add(r.label);
      seen.add(bare);
      if (r.kind === "image") {
        const f = vault.getFileByPath(r.target) ?? vault.resolveLink(r.target, pagePath);
        const emb = f ? embedFor(vault, f) : null;
        out.push({
          id: r.id,
          kind: "image",
          label: r.label,
          target: f?.path ?? r.target,
          imgSrc: emb && emb.kind === "image" ? emb.src : undefined,
        });
      } else if (r.kind === "pdf") {
        const f = vault.getFileByPath(r.target) ?? vault.resolveLink(r.target, pagePath);
        out.push({ id: r.id, kind: "pdf", label: r.label, target: f?.path ?? r.target });
      } else if (r.kind === "link") {
        out.push({ id: r.id, kind: "link", label: r.label, target: r.target });
      } else {
        out.push({ id: r.id, kind: "file", label: r.label, target: r.target });
      }
    }

    for (const src of sources) {
      const bare = src.split("/").pop() ?? src;
      if (excluded.has(src) || excluded.has(bare)) continue;
      if (seen.has(src) || seen.has(bare)) continue;
      seen.add(src);
      seen.add(bare);
      const isPdf = /\.pdf$/i.test(src);
      const isImg = /\.(png|jpe?g|gif|webp|svg)$/i.test(src);
      const isWeb = /^https?:\/\//i.test(src);
      const f = isWeb ? null : vault.getFileByPath(src) ?? vault.resolveLink(src, pagePath);
      const emb = f && isImg ? embedFor(vault, f) : null;
      out.push({
        id: `src-${src}`,
        kind: isImg ? "image" : isPdf ? "pdf" : isWeb ? "link" : "file",
        label: isWeb ? src : bare,
        target: f?.path ?? src,
        imgSrc: emb && emb.kind === "image" ? emb.src : undefined,
      });
    }

    // Also include checked Library items (matching NotebookLM checklist in left Notes sidebar!)
    for (const it of getDocLibraryItems(pagePath)) {
      const target = it.path ?? it.url ?? it.title;
      const bare = it.title.split("/").pop() ?? it.title;
      if (excluded.has(target) || excluded.has(it.title) || excluded.has(bare)) continue;
      if (seen.has(target) || seen.has(it.title) || seen.has(bare)) continue;
      seen.add(target);
      seen.add(it.title);
      seen.add(bare);
      const isPdf = it.kind === "pdf" || /\.pdf$/i.test(target);
      const isImg = it.kind === "image" || /\.(png|jpe?g|gif|webp|svg)$/i.test(target);
      const isWeb = it.kind === "web" || Boolean(it.url);
      const f = isWeb ? null : vault.getFileByPath(target) ?? vault.resolveLink(target, pagePath);
      const emb = f && isImg ? embedFor(vault, f) : null;
      out.push({
        id: `lib-${it.id}`,
        kind: isImg ? "image" : isPdf ? "pdf" : isWeb ? "link" : "file",
        label: it.title,
        target: f?.path ?? target,
        imgSrc: emb && emb.kind === "image" ? emb.src : undefined,
      });
    }

    return out;
  }, [memo, inlineRefs, sources, excludedSourceKeys, pagePath]);

  useEffect(() => {
    let stale = false;
    for (const it of refItems) {
      if (it.kind !== "pdf" || pdfCovers[it.target]) continue;
      const f = vault.getFileByPath(it.target) ?? vault.resolveLink(it.target, pagePath);
      if (f && f.extension.toLowerCase() === "pdf") {
        void renderPdfCover(vault.read(f), 140).then((src) => {
          if (!stale && src) setPdfCovers((prev) => ({ ...prev, [it.target]: src }));
        });
      }
    }
    return () => {
      stale = true;
    };
  }, [refItems, pdfCovers, pagePath]);

  if (refItems.length === 0) return null;

  const visual = refItems.filter((it) => it.kind === "image" || it.kind === "pdf");
  const chips = refItems.filter((it) => it.kind !== "image" && it.kind !== "pdf");

  const openRef = (it: (typeof refItems)[number]) => {
    if (it.kind === "image" && it.imgSrc && onOpenLightbox) {
      onOpenLightbox(it.imgSrc, it.label);
      return;
    }
    if (it.kind === "link" && /^https?:\/\//i.test(it.target)) {
      openWebBeside(it.target, it.label);
      return;
    }
    const f = vault.getFileByPath(it.target) ?? vault.resolveLink(it.target, pagePath);
    if (f) {
      openFileBeside(f.path, {}, false);
      return;
    }
    openSourceReader({
      id: it.id,
      inlineLabel: `[[${it.label}]]`,
      narrativeLabel: it.label,
      title: it.label,
      authors: "볼트 자료",
      venue: "메모 첨부",
      year: 2026,
      type: "볼트 자료",
      openAccess: true,
      abstract: `${it.label} — 메모에 첨부된 자료입니다.`,
      vaultPath: it.target,
    });
  };

  return (
    <div className="nlm-fn-deck-wrap">
      {visual.length > 0 && (
        <div className="nlm-fn-thumb-deck">
          {visual.map((it) => {
            const thumbSrc = it.kind === "image" ? it.imgSrc : pdfCovers[it.target];
            return (
              <button
                key={it.id}
                type="button"
                className={cx("nlm-fn-thumb", it.kind === "pdf" && "is-pdf")}
                title={`${it.label} (${it.kind === "image" ? "크게 보기" : "열기"})`}
                onClick={() => openRef(it)}
              >
                {thumbSrc ? (
                  <img src={thumbSrc} alt={it.label} draggable={false} />
                ) : (
                  <span className="nlm-fn-thumb-fallback">
                    {it.kind === "pdf" ? "PDF" : "IMG"}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {chips.length > 0 && (
        <div className="nlm-fn-atts">
          {chips.slice(0, 4).map((it) => (
            <button
              key={it.id}
              type="button"
              className="nlm-fn-att-chip is-clickable"
              title={`${it.label} 열기`}
              onClick={() => openRef(it)}
            >
              <FileText size={10} />
              <span>{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export interface InlineNotePopoverProps {
  num: number;
  title: string;
  memo: string;
  inlineRefs: Record<string, InlinePromptRef>;
  sources?: string[];
  excludedSourceKeys?: string[];
  pagePath: string;
  top: number;
  left: number;
  width?: number;
  /** Optional scroll container to portal into with `position: absolute` so popover scrolls natively with the block. */
  portalHost?: HTMLElement | null;
  canResolve?: boolean;
  onChange: (nextMemo: string, nextRefs: Record<string, InlinePromptRef>) => void;
  onAddSources?: (targets: string[]) => void;
  onGenerate: () => void;
  onOpenInSidebar: () => void;
  onResolve?: () => void;
  onClose: () => void;
  onOpenLightbox?: (src: string, name: string) => void;
}

/**
 * Single unified Inline Note Popover shared by `.md` (`SlotMemoOverlay`) and `.outline` (`OutlineInteractiveLayer`).
 * Exact visual & interaction parity with the left `Notes` sidebar card:
 * - Header: `①` + clean title | `✓`(완료) · `⤢`(메모 보기) · `×`(닫기)
 * - Body: `<InlineOutlinePrompt>` (`@` Library · `/` Vault · `Enter` bullet) + `<InlineNoteThumbDeck>`
 * - Footer: `[ + 자료 추가 ]` (left, 3-option popover) ... `[ 생성 ]` (right)
 */
export const InlineNotePopover = forwardRef<HTMLDivElement, InlineNotePopoverProps>(
  function InlineNotePopover(
    {
      num,
      title,
      memo,
      inlineRefs,
      sources,
      excludedSourceKeys,
      pagePath,
      top,
      left,
      width,
      portalHost,
      canResolve,
      onChange,
      onAddSources,
      onGenerate,
      onOpenInSidebar,
      onResolve,
      onClose,
      onOpenLightbox,
    },
    fwdRef,
  ) {
    const editorRef = useRef<InlineOutlinePromptHandle>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [addMenuOpen, setAddMenuOpen] = useState(false);

    useEffect(() => {
      if (!addMenuOpen) return;
      const onDown = (e: MouseEvent) => {
        const t = e.target as HTMLElement | null;
        if (t && !t.closest(".jn-add-src-wrap")) setAddMenuOpen(false);
      };
      document.addEventListener("mousedown", onDown);
      return () => document.removeEventListener("mousedown", onDown);
    }, [addMenuOpen]);

    const handleLocalFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files ? Array.from(e.target.files) : [];
      e.target.value = "";
      if (files.length === 0) return;
      try {
        const created = await importAttachments(vault, files, {
          sourcePath: pagePath,
          attachmentFolderPath: settings.get().attachmentFolderPath,
        });
        if (onAddSources) {
          onAddSources(created.map((f) => f.path));
        } else {
          created.forEach((f, idx) => {
            editorRef.current?.insertRef({
              id: `ref-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
              kind: classifyRefKind(f.path, f.name),
              target: f.path,
              label: f.name,
            });
          });
        }
        notice(`파일 ${created.length}건을 출처 목록에 추가했습니다`);
      } catch {
        /* ignore */
      }
    };

    const cleanTitle = stripInlineRefTokens(title).trim() || title;
    const hasContent = Boolean(stripInlineRefTokens(memo).trim() || (sources && sources.length > 0));

    return createPortal(
      <div
        ref={fwdRef}
        className="nlm-fn-popover is-fg-matched"
        style={{
          ...(portalHost ? { position: "absolute" } : {}),
          top,
          left,
          ...(width ? { width } : {}),
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={(e) => void handleLocalFiles(e)}
        />

        <div className="fg-popover-head">
          <div className="nlm-fn-head-left">
            <span className="nlm-fn-num">{num}</span>
            <span className="fg-popover-title nlm-fn-title" title={cleanTitle}>
              {cleanTitle}
            </span>
          </div>
          <div className="fg-popover-head-actions">
            <button
              type="button"
              className="fg-icon-btn"
              title="좌측 Notes 사이드바에서 크게 보기"
              aria-label="메모 보기"
              onClick={onOpenInSidebar}
            >
              <Maximize2 size={14} />
            </button>
            {canResolve && onResolve && (
              <button
                type="button"
                className="fg-icon-btn is-resolve"
                title="완료 처리 (주석 숨김 · 히스토리로 이동)"
                aria-label="완료 처리"
                onClick={onResolve}
              >
                <CheckCircle2 size={14} />
              </button>
            )}
            <button
              type="button"
              className="fg-icon-btn"
              title="닫기"
              aria-label="닫기"
              onClick={onClose}
            >
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="nlm-fn-body">
          {/* 1. 참고 자료 */}
          <div className="nlm-fn-section">
            <div className="nlm-fn-section-head">
              <span className="nlm-fn-section-label">참고 자료</span>
            </div>
            <InlineNoteThumbDeck
              memo={memo}
              inlineRefs={inlineRefs}
              sources={sources}
              excludedSourceKeys={excludedSourceKeys}
              pagePath={pagePath}
              onOpenLightbox={onOpenLightbox}
            />
          </div>

          {/* 2. 추가 메모 */}
          <div className="nlm-fn-section">
            <div className="nlm-fn-section-head">
              <span className="nlm-fn-section-label">추가 메모</span>
            </div>
            <InlineOutlinePrompt
              ref={editorRef}
              compact
              className="nlm-fn-ip"
              value={memo}
              inlineRefs={inlineRefs}
              sourcePath={pagePath}
              placeholder="자료만으로 바로 다듬거나, 덧붙이고 싶은 방향을 적어두세요..."
              onChange={onChange}
              onOpenLightbox={onOpenLightbox}
            />
          </div>

          {/* 3. Compact footer: [+ 자료 추가] on left, [→] on right */}
          <div className="nlm-fn-foot">
            <div className="jn-add-src-wrap">
              <button
                type="button"
                className={cx("nlm-fn-plus-btn", addMenuOpen && "is-active")}
                title="자료 추가 (라이브러리 · 볼트 파일 · 로컬 파일)"
                aria-label="자료 추가"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setAddMenuOpen((v) => !v)}
              >
                <Plus size={12} />
                <span>자료 추가</span>
              </button>
              {addMenuOpen && (
                <div className="jn-add-src-pop" onMouseDown={(e) => e.preventDefault()}>
                  <button
                    type="button"
                    className="jn-add-src-opt"
                    onClick={() => {
                      setAddMenuOpen(false);
                      if (onAddSources) {
                        const libItems = getDocLibraryItems(pagePath);
                        if (libItems.length === 0) {
                          notice("이 문서 라이브러리에 등록된 자료가 없습니다");
                          return;
                        }
                        openSuggest({
                          placeholder: "라이브러리에서 출처에 추가할 자료 선택",
                          items: libItems.map((it) => ({
                            id: it.path ?? it.url ?? it.title,
                            text: it.title,
                            note: it.meta,
                          })),
                          onChoose: (picked) => {
                            onAddSources([picked.id]);
                            notice(`"${picked.text}"을(를) 출처 목록에 추가했습니다`);
                          },
                        });
                      } else {
                        editorRef.current?.openMentionMenu("@");
                      }
                    }}
                  >
                    <Library size={13} className="jn-add-src-ico" />
                    <span>라이브러리에서 추가</span>
                    <span className="jn-add-src-kbd">@</span>
                  </button>
                  <button
                    type="button"
                    className="jn-add-src-opt"
                    onClick={() => {
                      setAddMenuOpen(false);
                      if (onAddSources) {
                        const files = vault.getFiles().filter((f) => f.path !== pagePath);
                        openSuggest({
                          placeholder: "볼트에서 출처에 추가할 파일 검색",
                          items: files.map((f) => ({
                            id: f.path,
                            text: f.name,
                            note: f.path.includes("/") ? f.path.split("/").slice(0, -1).join("/") : "/",
                          })),
                          onChoose: (picked) => {
                            onAddSources([picked.id]);
                            notice(`"${picked.text}"을(를) 볼트 소스 목록에 추가했습니다`);
                          },
                        });
                      } else {
                        editorRef.current?.openMentionMenu("/");
                      }
                    }}
                  >
                    <FolderSearch size={13} className="jn-add-src-ico" />
                    <span>볼트 파일에서 추가</span>
                    <span className="jn-add-src-kbd">/</span>
                  </button>
                  <button
                    type="button"
                    className="jn-add-src-opt"
                    onClick={() => {
                      setAddMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                  >
                    <Upload size={13} className="jn-add-src-ico" />
                    <span>외부 파일 추가 (로컬)</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              className={cx("nlm-fn-send-btn", hasContent && "is-ready")}
              title="이 근거로 다듬기"
              aria-label="이 근거로 다듬기"
              onClick={onGenerate}
            >
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>,
      portalHost ?? document.body,
    );
  },
);

export type { SlotMemoRecord };
