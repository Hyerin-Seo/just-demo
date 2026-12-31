import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderSearch,
  Image as ImageIcon,
  Library,
  Maximize2,
  MessageCircle,
  Plus,
  Upload,
  X,
} from "lucide-react";
import { embedFor, importAttachments, renderPdfCover } from "@just-demo/editor";
import { cx, notice, openSuggest } from "@just-demo/ui";
import { settings, useStore, vault } from "../app/store";
import { docLibraryStore, getDocLibraryItems } from "./doc-library-store";
import { DUMMY_CITATIONS } from "./dummy-data";
import { classifyRefKind } from "./InlinePromptEditor";
import { InlineOutlinePrompt, type InlineOutlinePromptHandle } from "./InlineOutlinePrompt";
import {
  parseInlineRefIds,
  stripInlineRefTokens,
  type InlinePromptRef,
  type SlotMemoRecord,
} from "./slot-memo-store";
import { addChatContextChip, openFileBeside, openSourceReader, openWebBeside } from "./store";
import type { CitationItem } from "./types";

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
  activeTarget,
  onSelectSource,
  onOpenLightbox,
}: {
  memo: string;
  inlineRefs: Record<string, InlinePromptRef>;
  sources?: string[];
  excludedSourceKeys?: string[];
  pagePath: string;
  /** Currently expanded target/label in the right Peek panel (highlights matching thumbnail/chip). */
  activeTarget?: string | null;
  /** Intercept click to expand the corresponding item in the right Peek panel first. */
  onSelectSource?: (target: string, label: string) => boolean;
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
    // 1) First try expanding the matching source in the right Peek panel
    if (onSelectSource && onSelectSource(it.target, it.label)) {
      return;
    }
    // 2) Fallback: open in right split tab (including images — no center lightbox modal)
    if (it.kind === "link" && /^https?:\/\//i.test(it.target)) {
      openWebBeside(it.target, it.label);
      return;
    }
    const f = vault.getFileByPath(it.target) ?? vault.resolveLink(it.target, pagePath);
    if (f) {
      openFileBeside(f.path, {}, false);
      return;
    }
    if (it.kind === "image" && it.imgSrc && onOpenLightbox) {
      onOpenLightbox(it.imgSrc, it.label);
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
            const isSelected = Boolean(
              activeTarget &&
                (activeTarget === it.target ||
                  activeTarget === it.label ||
                  activeTarget.endsWith(`/${it.label}`) ||
                  it.label.toLowerCase().includes(activeTarget.toLowerCase())),
            );
            return (
              <button
                key={it.id}
                type="button"
                className={cx("nlm-fn-thumb", it.kind === "pdf" && "is-pdf", isSelected && "is-selected")}
                title={`${it.label} — 클릭해 오른쪽 출처 패널에서 미리보기`}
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

export type NoteGenerateMode = "refine" | "continue";

export interface InlineNotePopoverProps {
  num: number;
  title: string;
  memo: string;
  inlineRefs: Record<string, InlinePromptRef>;
  sources?: string[];
  excludedSourceKeys?: string[];
  pagePath: string;
  /** Full text of the anchored block so inline citations like `(Cooper, 2025, p 4)` are auto-collected into the Peek panel. */
  blockText?: string;
  top: number;
  left: number;
  width?: number;
  /** Optional scroll container to portal into with `position: absolute` so popover scrolls natively with the block. */
  portalHost?: HTMLElement | null;
  canResolve?: boolean;
  onChange: (nextMemo: string, nextRefs: Record<string, InlinePromptRef>) => void;
  onAddSources?: (targets: string[]) => void;
  onToggleExcludeSource?: (key: string) => void;
  onGenerate: (mode: NoteGenerateMode) => void;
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
      blockText,
      top,
      left,
      width,
      portalHost,
      canResolve,
      onChange,
      onAddSources,
      onToggleExcludeSource,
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
    const [expandedPeekId, setExpandedPeekId] = useState<string | null>(null);
    const hasBlockText = Boolean(
      (blockText ?? "")
        .replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6})\s*(?:\[.\]\s*)?/, "")
        .trim(),
    );
    const libState = useStore(docLibraryStore);

    // Collect the EXACT same sources as JenniNotesTab's `collectNoteChecklistSources` (1:1 match!)
    // plus any extra inline citations in the anchored block.
    const peekReferences = useMemo(() => {
      type PeekRef = {
        id: string;
        sourceKey: string;
        label: string;
        sublabel: string;
        count: number;
        excerpt: string;
        kind: "citation" | "image" | "file" | "link";
        imgSrc?: string;
        citationItem?: CitationItem;
        filePath?: string;
        webUrl?: string;
      };
      const out: PeekRef[] = [];
      const seenKeys = new Set<string>();
      const seenPaths = new Set<string>();
      const seenTitles = new Set<string>();
      const allCitations = Object.values(DUMMY_CITATIONS);

      const markSeen = (key: string, title?: string, filePath?: string) => {
        seenKeys.add(key);
        if (title) {
          seenTitles.add(title.toLowerCase());
          const bare = title.split("/").pop()?.toLowerCase();
          if (bare) seenTitles.add(bare);
        }
        if (filePath) {
          seenPaths.add(filePath);
          const bare = filePath.split("/").pop()?.toLowerCase();
          if (bare) seenTitles.add(bare);
        }
      };

      const isAlreadySeen = (key: string, title?: string, filePath?: string) => {
        if (seenKeys.has(key)) return true;
        if (filePath && seenPaths.has(filePath)) return true;
        if (title && seenTitles.has(title.toLowerCase())) return true;
        const bare = (title ?? key).split("/").pop()?.toLowerCase();
        if (bare && seenTitles.has(bare)) return true;
        return false;
      };

      const buildFilePeek = (
        id: string,
        sourceKey: string,
        label: string,
        target: string,
        fallbackSub: string,
        fallbackExcerpt?: string,
      ): PeekRef => {
        const isWeb = /^https?:\/\//i.test(target);
        if (isWeb) {
          return {
            id,
            sourceKey,
            label,
            sublabel: target,
            count: 1,
            excerpt: fallbackExcerpt || `"${label}" 웹 출처가 이 블록의 포스트잇에 연결되어 있습니다.`,
            kind: "link",
            webUrl: target,
          };
        }
        const f = vault.getFileByPath(target) ?? vault.resolveLink(target, pagePath);
        const emb = f ? embedFor(vault, f) : null;
        const rawText =
          f && f.extension === "md"
            ? vault.read(f).replace(/^---[\s\S]*?---\n?/, "").replace(/[#>*_`]/g, "").trim().slice(0, 140)
            : undefined;
        return {
          id,
          sourceKey,
          label,
          sublabel: f ? f.path : fallbackSub,
          count: 1,
          excerpt:
            fallbackExcerpt ||
            rawText ||
            (emb && emb.kind === "image"
              ? `${label} 시각 자료 — 클릭해 크게 보기`
              : `"${label}" 참고 자료가 이 블록의 포스트잇에 연결되어 있습니다.`),
          kind: emb && emb.kind === "image" ? "image" : "file",
          imgSrc: emb && emb.kind === "image" ? emb.src : undefined,
          filePath: f?.path ?? target,
        };
      };

      // 1) Inline refs explicitly embedded in the prompt
      const refIds = parseInlineRefIds(memo);
      for (const id of refIds) {
        const r = inlineRefs[id];
        if (!r) continue;
        const key = r.target || r.label;
        const f = /^https?:\/\//i.test(r.target) ? null : vault.getFileByPath(r.target) ?? vault.resolveLink(r.target, pagePath);
        if (isAlreadySeen(key, r.label, f?.path)) continue;
        markSeen(key, r.label, f?.path);
        out.push(buildFilePeek(`ref-${key}`, key, r.label, r.target, "첨부 자료"));
      }

      // 2) Explicitly attached sources on this Note (`+ 자료 추가`)
      for (const src of sources ?? []) {
        const trimmed = src.trim();
        if (!trimmed) continue;
        const bare = trimmed.split("/").pop() ?? trimmed;
        const isWeb = /^https?:\/\//i.test(trimmed);
        const f = isWeb ? null : vault.getFileByPath(trimmed) ?? vault.resolveLink(trimmed, pagePath);
        if (isAlreadySeen(trimmed, bare, f?.path)) continue;
        markSeen(trimmed, bare, f?.path);
        out.push(buildFilePeek(`src-${trimmed}`, trimmed, isWeb ? trimmed : bare, trimmed, "볼트 소스"));
      }

      // 3) Extra inline citations inside the anchored block not already listed above
      if (blockText) {
        const citRe = /\(([^()\n]{2,42},\s*(?:19|20)\d{2}(?:,\s*p\.?\s*\d+)?)\)/g;
        let m: RegExpExecArray | null;
        while ((m = citRe.exec(blockText)) !== null) {
          const rawLabel = `(${m[1].trim()})`;
          const authorHead = m[1].split(",")[0].trim().toLowerCase();
          const f = vault.getFiles().find((vf) => vf.basename.toLowerCase() === authorHead);
          if (isAlreadySeen(rawLabel, rawLabel, f?.path) || (authorHead && seenTitles.has(authorHead))) continue;
          const existingByAuthor = out.find(
            (x) =>
              x.label.toLowerCase().includes(authorHead) ||
              (x.filePath && x.filePath.toLowerCase().includes(authorHead)),
          );
          if (existingByAuthor) {
            existingByAuthor.count += 1;
            continue;
          }
          markSeen(rawLabel, rawLabel, f?.path);
          const matched = allCitations.find(
            (c) =>
              c.inlineLabel.toLowerCase() === rawLabel.toLowerCase() ||
              c.authors.toLowerCase().includes(authorHead) ||
              c.narrativeLabel.toLowerCase().includes(authorHead),
          );
          if (matched) {
            out.push({
              id: `cit-${matched.id}-${rawLabel}`,
              sourceKey: rawLabel,
              label: rawLabel,
              sublabel: matched.title,
              count: 1,
              excerpt: matched.abstract,
              kind: "citation",
              citationItem: matched,
            });
          } else {
            out.push(
              buildFilePeek(
                `raw-cit-${rawLabel}`,
                f?.path ?? rawLabel,
                rawLabel,
                f?.path ?? rawLabel,
                f ? f.name : "문서 인용 출처",
                f
                  ? `"${f.name}" 자료에서 발췌되어 본문 블록의 근거로 인용되었습니다.`
                  : `${rawLabel} 출처에서 발췌된 핵심 근거 문장입니다.`,
              ),
            );
          }
        }
      }

      return out;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [blockText, memo, inlineRefs, sources, pagePath, libState]);

    const activePeekId = expandedPeekId ?? peekReferences[0]?.id ?? null;
    const hasPeek = peekReferences.length > 0;
    const excludedSet = useMemo(() => new Set(excludedSourceKeys ?? []), [excludedSourceKeys]);
    const includedPeekCount = peekReferences.filter((p) => {
      return !excludedSet.has(p.sourceKey) && !excludedSet.has(p.label);
    }).length;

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
        className={cx("nlm-fn-popover is-fg-matched", hasPeek && "has-peek")}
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

        {/* Unified Full-Width Header (Antigravity Peek style) */}
        <div className="fg-popover-head nlm-fn-unified-head">
          <div className="nlm-fn-head-left">
            <span className="nlm-fn-num">{num}</span>
            <span className="fg-popover-title nlm-fn-title" title={cleanTitle}>
              {cleanTitle}
            </span>
            {hasPeek && (
              <span className="nlm-fn-head-meta">
                출처 {includedPeekCount}/{peekReferences.length}
              </span>
            )}
          </div>
          <div className="fg-popover-head-actions">
            <button
              type="button"
              className="fg-icon-btn"
              title="채팅에서 인용 (이 포스트잇 전체를 AI 채팅창에 첨부)"
              aria-label="채팅에서 인용"
              onClick={() => {
                const cleanMemo = stripInlineRefTokens(memo).trim();
                const srcLine = (sources ?? []).length > 0 ? `참고 자료: ${(sources ?? []).join(", ")}` : "";
                const detail = [cleanMemo, srcLine].filter(Boolean).join("\n") || cleanTitle;
                addChatContextChip({
                  kind: "quote",
                  label: `포스트잇 #${num}: ${cleanTitle}`,
                  path: pagePath,
                  detail,
                });
                notice(`포스트잇 #${num} 전체를 AI 채팅 입력창에 인라인 칩으로 추가했습니다.`);
              }}
            >
              <MessageCircle size={14} />
            </button>
            <button
              type="button"
              className="fg-icon-btn"
              title="좌측 Sticky 사이드바에서 크게 보기"
              aria-label="사이드바에서 크게 보기"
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

        <div className="nlm-fn-split">
          <div className="nlm-fn-left">
            <div className="nlm-fn-body">
              {/* 1. 참고 자료 — Checklist synced 1:1 with left Context sidebar */}
              {hasPeek && (
                <div className="nlm-fn-section">
                  <div className="nlm-fn-section-head">
                    <span className="nlm-fn-section-label">참고 자료</span>
                    <span className="nlm-fn-section-count">
                      {includedPeekCount}/{peekReferences.length}
                    </span>
                  </div>
                  <div className="nlm-fn-checklist">
                    {peekReferences.map((item) => {
                      const srcKey = item.sourceKey;
                      const isExcluded = excludedSet.has(srcKey) || excludedSet.has(item.label);
                      const isActive = activePeekId === item.id;
                      return (
                        <div
                          key={item.id}
                          className={cx(
                            "nlm-fn-check-row",
                            isActive && "is-active",
                            isExcluded && "is-excluded",
                          )}
                        >
                          <button
                            type="button"
                            className={cx("nlm-fn-check-box", !isExcluded && "is-checked")}
                            title={isExcluded ? "꺼짐 — 클릭해 근거에 포함" : "켜짐 — 클릭해 근거에서 제외"}
                            aria-pressed={!isExcluded}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleExcludeSource?.(srcKey);
                            }}
                          >
                            {!isExcluded && <Check size={10} strokeWidth={3} />}
                          </button>
                          <button
                            type="button"
                            className="nlm-fn-check-label-btn"
                            title={`${item.sublabel} — 클릭해 오른쪽에서 미리보기`}
                            onClick={() => setExpandedPeekId(item.id)}
                          >
                            {item.kind === "image" ? (
                              <ImageIcon size={13} className="nlm-fn-check-ico" />
                            ) : item.kind === "citation" ? (
                              <BookOpen size={13} className="nlm-fn-check-ico" />
                            ) : (
                              <FileText size={13} className="nlm-fn-check-ico" />
                            )}
                            <span className="nlm-fn-check-label">{item.label}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. 포스트잇 메모 */}
          <div className="nlm-fn-section">
            <div className="nlm-fn-section-head">
              <span className="nlm-fn-section-label">포스트잇 메모</span>
            </div>
            <InlineOutlinePrompt
              ref={editorRef}
              compact
              className="nlm-fn-ip"
              value={memo}
              inlineRefs={inlineRefs}
              sourcePath={pagePath}
              placeholder="포스트잇에 아이디어나 수정 방향을 자유롭게 적어두세요..."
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

            <div className="nlm-fn-foot-right">
              {hasBlockText ? (
                <button
                  type="button"
                  className={cx("nlm-fn-action-btn is-primary", hasContent && "is-ready")}
                  title="포스트잇 내용을 현재 블록에 수정 적용 (Ctrl+Enter)"
                  onClick={() => onGenerate("refine")}
                >
                  <span>수정 적용</span>
                  <span className="fb-kbd-group is-on-dark">
                    <kbd className="fb-kbd">Ctrl</kbd>
                    <span className="fb-kbd-plus">+</span>
                    <kbd className="fb-kbd">↵</kbd>
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  className={cx("nlm-fn-action-btn is-primary", hasContent && "is-ready")}
                  title="모아둔 포스트잇으로 빈 줄에 AI 초안 제안 (Ctrl+Enter)"
                  onClick={() => onGenerate("continue")}
                >
                  <span>초안 작성</span>
                  <span className="fb-kbd-group is-on-dark">
                    <kbd className="fb-kbd">Ctrl</kbd>
                    <span className="fb-kbd-plus">+</span>
                    <kbd className="fb-kbd">↵</kbd>
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
          </div>

          {hasPeek && (
            <aside className="nlm-fn-peek" aria-label="블록 출처 및 인용 미리보기">
              <div className="nlm-fn-peek-list">
                {peekReferences.map((item) => {
                  const isOpen = activePeekId === item.id;
                  return (
                    <div key={item.id} className={cx("nlm-fn-peek-item", isOpen && "is-open")}>
                      <div className="nlm-fn-peek-row">
                        <button
                          type="button"
                          className="nlm-fn-peek-toggle"
                          onClick={() => setExpandedPeekId(isOpen ? "" : item.id)}
                        >
                          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          <span className="nlm-fn-peek-label" title={item.sublabel}>
                            {item.label}
                          </span>
                          <span className="nlm-fn-peek-count">{item.count}</span>
                        </button>
                        <button
                          type="button"
                          className="nlm-fn-peek-open-btn"
                          title="분할 탭에서 크게 보기"
                          aria-label="분할 탭에서 크게 보기"
                          onClick={() => {
                            if (item.citationItem) {
                              openSourceReader(item.citationItem);
                            } else if (item.filePath) {
                              openFileBeside(item.filePath, {}, false);
                            } else if (item.kind === "image" && item.imgSrc && onOpenLightbox) {
                              onOpenLightbox(item.imgSrc, item.label);
                            }
                          }}
                        >
                          <ExternalLink size={11} />
                        </button>
                      </div>
                      {isOpen && (
                        <div className="nlm-fn-peek-preview">
                          {item.sublabel && item.sublabel !== item.label && (
                            <div className="nlm-fn-peek-sub">{item.sublabel}</div>
                          )}
                          {item.kind === "image" && item.imgSrc ? (
                            <button
                              type="button"
                              className="nlm-fn-peek-img-btn"
                              title="클릭해 분할 탭에서 크게 보기"
                              onClick={() => {
                                if (item.filePath) {
                                  openFileBeside(item.filePath, {}, false);
                                } else if (onOpenLightbox) {
                                  onOpenLightbox(item.imgSrc!, item.label);
                                }
                              }}
                            >
                              <img src={item.imgSrc} alt={item.label} />
                            </button>
                          ) : (
                            <div className="nlm-fn-peek-excerpt">
                              <mark className="nlm-fn-peek-hl">{item.excerpt}</mark>
                            </div>
                          )}
                          <button
                            type="button"
                            className="nlm-fn-peek-expand-link"
                            onClick={() => {
                              if (item.citationItem) {
                                openSourceReader(item.citationItem);
                              } else if (item.filePath) {
                                openFileBeside(item.filePath, {}, false);
                              }
                            }}
                          >
                            <span>분할 탭에서 크게 보기</span>
                            <ExternalLink size={10} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </aside>
          )}
        </div>
      </div>,
      portalHost ?? document.body,
    );
  },
);

export type { SlotMemoRecord };
