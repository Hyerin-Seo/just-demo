import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  Copy,
  FileText,
  Film,
  FolderSearch,
  Globe,
  Highlighter,
  Image as ImageIcon,
  Library,
  ListTree,
  Maximize2,
  MessageCircle,
  Minus,
  Plus,
  RotateCcw,
  StickyNote,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { importAttachments, renderPdfCover } from "@just-demo/editor";
import { DRAG_MIME, cx, dragManager, notice, openSuggest } from "@just-demo/ui";
import { OUTLINE_DRAG_MIME, outlineNodesToMarkdown, type ExternalOutlineDragPayload } from "@vibe/outliner/editor";
import { activeEditor, getWritingTab, settings, useStore, vault } from "../app/store";
import {
  HARVEST_CLIP_MIME,
  clearActiveHarvestDrag,
  docLibraryStore,
  getDocLibraryItems,
  hasHarvestDrag,
  readHarvestDragPayload,
  setActiveHarvestDrag,
  type HarvestClipDragPayload,
} from "./doc-library-store";
import { addChatContextChip, openPdfSource, openWebBeside } from "./store";
import {
  classifyRefKind,
  openInlineRef,
  resolveImageSrc,
} from "./InlinePromptEditor";
import {
  InlineOutlinePrompt,
  type InlineOutlinePromptHandle,
} from "./InlineOutlinePrompt";
import {
  appendSlotRevision,
  deleteSlotMemo,
  parseInlineRefIds,
  resolveSlotMemo,
  saveSlotMemo,
  slotMemoStore,
  stripInlineRefTokens,
  updateSlotMemoFields,
  type InlinePromptRef,
  type NoteClipItem,
  type SlotMemoRecord,
} from "./slot-memo-store";
import { buildSlotDraft, previewDraftAsDiff, previewDraftAsGhost } from "./SlotMemoOverlay";

function formatShortDate(ts: number): string {
  const d = new Date(ts || Date.now());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function removeRefTokenFromMemo(memo: string, refId: string): string {
  const escaped = refId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return memo
    .replace(new RegExp(`\\s*@\\[[^\\]]+\\]\\(ref:${escaped}\\)\\s*`, "g"), " ")
    .replace(/ {2,}/g, " ")
    .trim();
}

export function requestZoomToNote(path: string, slotId: string) {
  jenniNotesUiByPath.set(path, {
    mode: "expanded",
    openSlotId: slotId,
    expandedSlotId: slotId,
  });
}

const jenniNotesUiByPath = new Map<
  string,
  {
    mode: "list" | "expanded";
    openSlotId: string | null;
    expandedSlotId: string | null;
  }
>();

function ReferencedMediaDeck({
  refs,
  sourcePath,
  onRemove,
  onOpenLightbox,
}: {
  refs: InlinePromptRef[];
  sourcePath: string;
  onRemove: (refId: string) => void;
  onOpenLightbox: (src: string, name: string) => void;
}) {
  const [pdfCovers, setPdfCovers] = useState<Record<string, string>>({});

  useEffect(() => {
    let stale = false;
    for (const r of refs) {
      if (r.kind !== "pdf" || pdfCovers[r.target]) continue;
      const f =
        vault.getFileByPath(r.target) ??
        vault.resolveLink(r.target, sourcePath) ??
        vault.resolveLink(r.label, sourcePath);
      if (f && f.extension.toLowerCase() === "pdf") {
        void renderPdfCover(vault.read(f), 140).then((src) => {
          if (!stale && src) setPdfCovers((prev) => ({ ...prev, [r.target]: src }));
        });
      }
    }
    return () => {
      stale = true;
    };
  }, [refs, pdfCovers, sourcePath]);

  if (refs.length === 0) {
    return (
      <div className="jn-ref-deck-empty">
        <code>@</code>를 입력하거나 아웃라인 불릿·이미지·PDF·링크를 문장 사이에 끌어다 놓아 보세요.
      </div>
    );
  }

  const visualRefs = refs.filter((r) => r.kind === "image" || r.kind === "pdf");
  const textRefs = refs.filter((r) => r.kind !== "image" && r.kind !== "pdf");

  return (
    <div className="jn-ref-deck">
      <div className="jn-ref-deck-head">
        <span>프롬프트에 포함된 자료 ({refs.length})</span>
      </div>

      {visualRefs.length > 0 && (
        <div className="jn-ref-thumb-grid">
          {visualRefs.map((r) => {
            const thumb =
              r.kind === "image"
                ? resolveImageSrc(r.target, sourcePath)
                : pdfCovers[r.target] ?? null;
            return (
              <div key={r.id} className="jn-ref-thumb-card">
                <button
                  type="button"
                  className="jn-ref-thumb-open"
                  title={`${r.label} (${r.kind === "image" ? "크게 보기" : "우측에서 열기"})`}
                  onClick={() => openInlineRef(r, sourcePath, onOpenLightbox)}
                >
                  <div className="jn-ref-thumb-frame">
                    {thumb ? (
                      <img src={thumb} alt={r.label} className="jn-ref-thumb-img" />
                    ) : (
                      <span className={`ip-chip-badge is-${r.kind}`}>
                        {r.kind === "pdf" ? "PDF" : "IMG"}
                      </span>
                    )}
                  </div>
                  <span className="jn-ref-thumb-name">{r.label}</span>
                </button>
                <button
                  type="button"
                  className="jn-ref-thumb-x"
                  aria-label="프롬프트에서 제거"
                  title="프롬프트에서 제거"
                  onClick={() => onRemove(r.id)}
                >
                  <X size={10} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {textRefs.length > 0 && (
        <div className="jn-ref-list">
          {textRefs.map((r) => (
            <div key={r.id} className="jn-ref-row">
              <button
                type="button"
                className="jn-ref-row-main"
                title={r.detail || r.label}
                onClick={() => openInlineRef(r, sourcePath, onOpenLightbox)}
              >
                <span className={`ip-chip-badge is-${r.kind}`}>
                  {r.kind === "outline" || r.kind === "bullet"
                    ? "•"
                    : r.kind === "link"
                      ? "↗"
                      : r.kind === "quote"
                        ? "“"
                        : "M↓"}
                </span>
                <span className="jn-ref-row-text">
                  <span className="jn-ref-row-label">{r.label}</span>
                  {r.detail && (
                    <span className="jn-ref-row-sub">
                      {r.detail.replace(/\s+/g, " ").slice(0, 56)}
                    </span>
                  )}
                </span>
              </button>
              <button
                type="button"
                className="jn-ref-row-x"
                aria-label="프롬프트에서 제거"
                title="프롬프트에서 제거"
                onClick={() => onRemove(r.id)}
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type NoteSourceGroupId = "clips" | "library" | "vault" | "external";

interface NoteChecklistSource {
  key: string;
  label: string;
  kind: InlinePromptRef["kind"];
  target: string;
  group: NoteSourceGroupId;
  clip?: NoteClipItem;
  removableSource?: string;
}

const SOURCE_GROUP_META: Array<{ id: NoteSourceGroupId; label: string }> = [
  { id: "clips", label: "발췌 · 캡처" },
  { id: "library", label: "라이브러리 소스" },
  { id: "vault", label: "볼트 소스" },
  { id: "external", label: "외부 소스" },
];

function collectNoteChecklistSources(
  slot: SlotMemoRecord,
  docPath: string,
): NoteChecklistSource[] {
  const out: NoteChecklistSource[] = [];
  const seen = new Set<string>();

  const libItems = getDocLibraryItems(docPath);
  const libTargets = new Set(
    libItems.flatMap((it) => [it.path, it.url, it.title].filter((v): v is string => Boolean(v))),
  );

  // 0) Freeform clips, highlights, area captures, and outline bullets attached to this Context card
  for (const clip of slot.clips ?? []) {
    const key = `clip:${clip.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      label: clip.title,
      kind:
        clip.kind === "capture"
          ? "image"
          : clip.kind === "bullet"
            ? "bullet"
            : clip.kind === "link"
              ? "link"
              : "quote",
      target: clip.path ?? clip.url ?? clip.title,
      group: "clips",
      clip,
    });
  }

  // 1) Inline refs explicitly embedded in the prompt (`@`, `/`, `+`, drag-drop)
  const refIds = parseInlineRefIds(slot.memo);
  for (const id of refIds) {
    const r = slot.inlineRefs?.[id];
    if (!r) continue;
    const key = r.target || r.label;
    if (seen.has(key)) continue;
    seen.add(key);

    const isWeb = r.kind === "link" || /^https?:\/\//i.test(r.target);
    const inLib = libTargets.has(r.target) || libTargets.has(r.label);
    const group: NoteSourceGroupId = isWeb ? "external" : inLib ? "library" : "vault";
    out.push({ key, label: r.label, kind: r.kind, target: r.target, group });
  }

  // 2) Explicitly attached sources on this Note (`+ 자료 추가` or file drop — never pollutes prompt text)
  for (const src of slot.sources ?? []) {
    const trimmed = src.trim();
    if (!trimmed) continue;
    const bare = trimmed.split("/").pop() ?? trimmed;
    if (seen.has(trimmed) || seen.has(bare)) continue;
    seen.add(trimmed);
    seen.add(bare);
    const isWeb = /^https?:\/\//i.test(trimmed);
    const inLib = libTargets.has(trimmed) || libTargets.has(bare);
    const group: NoteSourceGroupId = isWeb ? "external" : inLib ? "library" : "vault";
    out.push({
      key: trimmed,
      label: isWeb ? trimmed : bare,
      kind: isWeb ? "link" : classifyRefKind(trimmed, bare),
      target: trimmed,
      group,
      removableSource: trimmed,
    });
  }

  // Only show sources & clips explicitly attached to this Section Context card.
  // New Context cards start empty rather than auto-importing the entire document Library.
  return out;
}

function NlmSourceIcon({ kind, target }: { kind: InlinePromptRef["kind"]; target: string }) {
  const isVideo = /\.(mp4|webm|mov|m4v|ogv)$/i.test(target);
  if (isVideo) return <Film size={14} className="nlm-src-ico" />;
  if (kind === "quote") return <Highlighter size={13} className="nlm-src-ico" />;
  if (kind === "image") return <ImageIcon size={14} className="nlm-src-ico" />;
  if (kind === "pdf") return <FileText size={14} className="nlm-src-ico" />;
  if (kind === "link") return <Globe size={14} className="nlm-src-ico" />;
  if (kind === "outline" || kind === "bullet") return <ListTree size={14} className="nlm-src-ico" />;
  return <FileText size={14} className="nlm-src-ico" />;
}

function NlmCheckBox({
  state,
  label,
  onClick,
}: {
  state: "checked" | "indeterminate" | "unchecked";
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "indeterminate" ? "mixed" : state === "checked"}
      aria-label={label}
      className={cx("nlm-chk", state !== "unchecked" && "is-on")}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      {state === "checked" ? (
        <Check size={11} strokeWidth={2.6} />
      ) : state === "indeterminate" ? (
        <Minus size={11} strokeWidth={2.6} />
      ) : null}
    </button>
  );
}

function NotebookLmSourceChecklist({
  slot,
  docPath,
  addSourceButton,
  onOpenLightbox,
}: {
  slot: SlotMemoRecord;
  docPath: string;
  addSourceButton: React.ReactNode;
  onOpenLightbox: (src: string, name: string) => void;
}) {
  const [openGroups, setOpenGroups] = useState<Record<NoteSourceGroupId, boolean>>({
    clips: true,
    library: true,
    vault: true,
    external: true,
  });
  const [expandedClipId, setExpandedClipId] = useState<string | null>(null);
  const items = useMemo(() => collectNoteChecklistSources(slot, docPath), [slot, docPath]);

  const excluded = new Set(slot.excludedSourceKeys ?? []);
  const checkedCount = items.filter((it) => !excluded.has(it.key)).length;
  const allState: "checked" | "indeterminate" | "unchecked" =
    items.length > 0 && checkedCount === items.length
      ? "checked"
      : checkedCount > 0
        ? "indeterminate"
        : "unchecked";

  const toggleAll = () => {
    updateSlotMemoFields(slot.id, {
      excludedSourceKeys: allState === "checked" ? items.map((it) => it.key) : [],
    });
  };

  const toggleOne = (key: string) => {
    const next = new Set(excluded);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    updateSlotMemoFields(slot.id, { excludedSourceKeys: Array.from(next) });
  };

  const removeClip = (clipId: string) => {
    updateSlotMemoFields(slot.id, {
      clips: (slot.clips ?? []).filter((c) => c.id !== clipId),
      excludedSourceKeys: (slot.excludedSourceKeys ?? []).filter((k) => k !== `clip:${clipId}`),
    });
  };

  const removeSource = (srcTarget: string) => {
    updateSlotMemoFields(slot.id, {
      sources: (slot.sources ?? []).filter((s) => s !== srcTarget),
      excludedSourceKeys: (slot.excludedSourceKeys ?? []).filter((k) => k !== srcTarget),
    });
  };

  const openClipSource = (clip: NoteClipItem) => {
    if (clip.thumbnailDataUrl && (!clip.path || !/\.pdf$/i.test(clip.path))) {
      onOpenLightbox(clip.thumbnailDataUrl, clip.title);
      return;
    }
    if (clip.url) {
      openWebBeside(clip.url, clip.title);
      return;
    }
    if (clip.path && /\.pdf$/i.test(clip.path)) {
      openPdfSource(clip.path, clip.page ?? 1);
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent("jenni:pdf-scroll-highlight", {
            detail: { path: clip.path, page: clip.page ?? 1, excerpt: clip.excerpt },
          }),
        );
      }, 120);
      return;
    }
    if (clip.path) {
      openInlineRef(
        { id: clip.id, kind: classifyRefKind(clip.path, clip.title), target: clip.path, label: clip.title },
        docPath,
        onOpenLightbox,
      );
    }
  };

  const grouped = SOURCE_GROUP_META.map((meta) => ({
    ...meta,
    items: items.filter((it) => it.group === meta.id),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="nlm-src-section">
      <div className="nlm-src-top-bar">
        {addSourceButton}
        {items.length > 0 && (
          <button
            type="button"
            className="nlm-src-all-btn"
            onClick={toggleAll}
            title={allState === "checked" ? "모든 출처 선택 해제" : "모든 출처 선택"}
          >
            <span className="nlm-src-all-cnt">
              {checkedCount}/{items.length}
            </span>
            <span className="nlm-src-all-dot">·</span>
            <span>{allState === "checked" ? "모두 해제" : "모두 선택"}</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="jn-ctx-drop-hint">
          PDF 발췌 · 영역 캡처 · 아웃라인 불릿 · 파일을 여기에 끌어다 놓으세요
        </div>
      ) : (
        <div className="nlm-src-groups">
          {grouped.map((g, gIdx) => {
            const isOpen = openGroups[g.id];
            return (
              <div key={g.id} className={cx("nlm-src-group", gIdx > 0 && "has-sep")}>
                <button
                  type="button"
                  className="nlm-src-group-toggle"
                  onClick={() =>
                    setOpenGroups((prev) => ({ ...prev, [g.id]: !prev[g.id] }))
                  }
                >
                  {isOpen ? (
                    <ChevronDown size={12} className="nlm-src-chev" />
                  ) : (
                    <ChevronRight size={12} className="nlm-src-chev" />
                  )}
                  <span className="nlm-src-group-name">{g.label}</span>
                  <span className="nlm-src-group-cnt">{g.items.length}</span>
                </button>

                {isOpen && (
                  <div className="nlm-src-list">
                    {g.items.map((it) => {
                      const checked = !excluded.has(it.key);
                      const clip = it.clip;
                      const isClipOpen = Boolean(clip && expandedClipId === clip.id);
                      return (
                        <div key={it.key} className="jn-ctx-src-item">
                          <div className="nlm-src-row">
                            <NlmCheckBox
                              state={checked ? "checked" : "unchecked"}
                              label={`${it.label} 참고 포함`}
                              onClick={() => toggleOne(it.key)}
                            />
                            <button
                              type="button"
                              className="nlm-src-main"
                              title={clip?.excerpt || it.label}
                              onClick={() => {
                                if (clip) {
                                  setExpandedClipId((cur) => (cur === clip.id ? null : clip.id));
                                } else {
                                  openInlineRef(
                                    { id: it.key, kind: it.kind, target: it.target, label: it.label },
                                    docPath,
                                    onOpenLightbox,
                                  );
                                }
                              }}
                            >
                              <NlmSourceIcon kind={it.kind} target={it.target} />
                              <span className="nlm-src-label">{it.label}</span>
                            </button>
                            {(clip || it.removableSource) && (
                              <button
                                type="button"
                                className="jn-ctx-src-x"
                                title="이 포스트잇에서 제거"
                                aria-label="제거"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (clip) removeClip(clip.id);
                                  else if (it.removableSource) removeSource(it.removableSource);
                                }}
                              >
                                <X size={11} />
                              </button>
                            )}
                          </div>
                          {clip && isClipOpen && (
                            <div className="jn-ctx-clip-preview">
                              {clip.sourceRef && (
                                <div className="jn-ctx-clip-ref">{clip.sourceRef}</div>
                              )}
                              {clip.thumbnailDataUrl && (
                                <button
                                  type="button"
                                  className="jn-ctx-clip-thumb-btn"
                                  onClick={() => openClipSource(clip)}
                                  title="원본 크게 보기"
                                >
                                  <img
                                    src={clip.thumbnailDataUrl}
                                    alt={clip.title}
                                    className="jn-ctx-clip-thumb"
                                  />
                                </button>
                              )}
                              {clip.excerpt && (
                                <div className="jn-ctx-clip-excerpt">
                                  <mark className="dl-acc-hl">{clip.excerpt}</mark>
                                </div>
                              )}
                              {(clip.path || clip.url || clip.thumbnailDataUrl) && (
                                <button
                                  type="button"
                                  className="dl-acc-open-btn"
                                  onClick={() => openClipSource(clip)}
                                >
                                  <span>원본 보기</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function JenniNotesTab({
  path,
  focusedNoteId,
  createNoteNonce = 0,
  onSelectNoteId,
  onJumpToSlot,
}: {
  path: string;
  focusedNoteId: string | null;
  createNoteNonce?: number;
  onSelectNoteId: (id: string | null) => void;
  onJumpToSlot: (slot: SlotMemoRecord) => number | undefined;
}) {
  const sMemos = useStore(slotMemoStore);
  useStore(docLibraryStore);

  const allPageSlots = useMemo(
    () => sMemos.slots.filter((sl) => sl.pagePath === path),
    [sMemos.slots, path],
  );
  const pageSlots = useMemo(
    () => allPageSlots.filter((sl) => !sl.resolved),
    [allPageSlots],
  );
  const resolvedSlots = useMemo(
    () =>
      allPageSlots
        .filter((sl) => Boolean(sl.resolved))
        .sort((a, b) => (b.resolvedAt ?? b.updatedAt) - (a.resolvedAt ?? a.updatedAt)),
    [allPageSlots],
  );
  const [historyOpen, setHistoryOpen] = useState(false);

  const savedUi = jenniNotesUiByPath.get(path);
  const [mode, setMode] = useState<"list" | "expanded">(savedUi?.mode ?? "list");
  const [openSlotId, setOpenSlotId] = useState<string | null>(
    savedUi?.openSlotId ?? focusedNoteId ?? pageSlots[0]?.id ?? null,
  );
  const [expandedSlotId, setExpandedSlotId] = useState<string | null>(
    savedUi?.expandedSlotId ?? null,
  );
  const [copiedSlotId, setCopiedSlotId] = useState<string | null>(null);
  const [addMenuSlotId, setAddMenuSlotId] = useState<string | null>(null);
  const [openMemoIds, setOpenMemoIds] = useState<Record<string, boolean>>({});
  const [dropSlotId, setDropSlotId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; name: string } | null>(null);

  const isMemoOpen = (slotId: string) => openMemoIds[slotId] !== false;
  const toggleMemoOpen = (slotId: string) => {
    setOpenMemoIds((prev) => ({ ...prev, [slotId]: prev[slotId] === false }));
  };

  const countMemoLines = (memo: string): number => {
    const cleaned = stripInlineRefTokens(memo);
    const rawLines = memo
      .split("\n")
      .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
      .filter(Boolean);
    if (rawLines.length > 0) return rawLines.length;
    return cleaned.trim() ? 1 : 0;
  };

  const buildStickySummary = (slot: SlotMemoRecord) => {
    const cleanMemo = stripInlineRefTokens(slot.memo).trim();
    const clipLines = (slot.clips ?? []).map((cl) => `- [발췌] ${cl.title}: ${cl.excerpt}`).join("\n");
    const srcLines = slot.sources.length > 0 ? `참고 자료: ${slot.sources.join(", ")}` : "";
    return [cleanMemo, clipLines, srcLines].filter(Boolean).join("\n") || slot.title;
  };

  const buildStickyDragPayload = (slot: SlotMemoRecord, noteNum: number): HarvestClipDragPayload => ({
    kind: "note",
    title: `포스트잇 #${noteNum}: ${slot.title}`,
    excerpt: buildStickySummary(slot),
    insertText: buildStickySummary(slot),
    path,
    sourceRef: `Sticky #${noteNum}`,
  });

  const handleQuoteStickyToChat = (slot: SlotMemoRecord, noteNum: number) => {
    addChatContextChip({
      kind: "quote",
      label: `포스트잇 #${noteNum}: ${slot.title}`,
      path,
      detail: buildStickySummary(slot),
    });
    notice(`포스트잇 #${noteNum} 전체를 AI 채팅 입력창에 인라인 칩으로 추가했습니다.`);
  };

  const handleCopyMemo = (slot: SlotMemoRecord) => {
    const text = stripInlineRefTokens(slot.memo).trim() || slot.title;
    void navigator.clipboard?.writeText(text);
    setCopiedSlotId(slot.id);
    notice("메모 내용을 클립보드에 복사했습니다");
    window.setTimeout(() => {
      setCopiedSlotId((cur) => (cur === slot.id ? null : cur));
    }, 1500);
  };

  const expandedEditorRef = useRef<InlineOutlinePromptHandle>(null);
  const cardEditorRefs = useRef<Map<string, InlineOutlinePromptHandle | null>>(new Map());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingAttachSlotRef = useRef<string | null>(null);

  useEffect(() => {
    jenniNotesUiByPath.set(path, {
      mode,
      openSlotId,
      expandedSlotId,
    });
  }, [path, mode, openSlotId, expandedSlotId]);

  useEffect(() => {
    if (!lightbox && !addMenuSlotId) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (addMenuSlotId && !t.closest(".jn-add-src-wrap")) {
        setAddMenuSlotId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAddMenuSlotId(null);
        setLightbox(null);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [lightbox, addMenuSlotId]);

  useEffect(() => {
    const onOpenDetail = (e: Event) => {
      const d = (e as CustomEvent<{ slotId?: string; path?: string; zoom?: boolean }>).detail;
      if (!d?.slotId || (d.path && d.path !== path)) return;
      setOpenSlotId(d.slotId);
      if (d.zoom) {
        setExpandedSlotId(d.slotId);
        setMode("expanded");
        window.dispatchEvent(new CustomEvent("jenni:close-inline-note"));
      }
    };
    window.addEventListener("jenni:open-note-detail", onOpenDetail);
    return () => window.removeEventListener("jenni:open-note-detail", onOpenDetail);
  }, [path]);

  useEffect(() => {
    if (!focusedNoteId) return;
    const saved = jenniNotesUiByPath.get(path);
    if (saved?.mode === "expanded" && saved.expandedSlotId === focusedNoteId) {
      setMode("expanded");
      setExpandedSlotId(focusedNoteId);
      setOpenSlotId(focusedNoteId);
    } else {
      setOpenSlotId(focusedNoteId);
    }
  }, [focusedNoteId, path]);

  useEffect(() => {
    if (!openSlotId && pageSlots.length > 0) {
      setOpenSlotId(pageSlots[0].id);
    }
  }, [openSlotId, pageSlots]);

  const createNoteAtCursor = () => {
    let lineNo = 1;
    let anchorSnippet = "";
    const view = activeEditor.api?.getEditorView();
    const activeTab = getWritingTab();
    if (view && activeTab?.view.path === path) {
      const line = view.state.doc.lineAt(view.state.selection.main.head);
      lineNo = line.number;
      anchorSnippet = line.text.replace(/^#{1,6}\s+/, "").trim().slice(0, 36);
    }
    const saved = saveSlotMemo({
      pagePath: path,
      lineNo,
      anchorSnippet: anchorSnippet || `L${lineNo} 빈칸 메모`,
      memo: "",
      sources: [],
      prompt: anchorSnippet || `L${lineNo} 빈칸 메모`,
      draftText: "",
    });
    setOpenSlotId(saved.id);
    slotMemoStore.set({ activeSlotId: saved.id });
    onSelectNoteId(saved.id);
    window.dispatchEvent(new CustomEvent("jenni:close-inline-note"));
    notice(`현재 커서 위치(L${lineNo})에 새 포스트잇을 붙였습니다`);
  };

  const prevCreateNonceRef = useRef(createNoteNonce);
  useEffect(() => {
    if (createNoteNonce > prevCreateNonceRef.current) {
      prevCreateNonceRef.current = createNoteNonce;
      createNoteAtCursor();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createNoteNonce]);

  const getActiveInlineRefs = (slot: SlotMemoRecord): InlinePromptRef[] => {
    const map = slot.inlineRefs ?? {};
    return parseInlineRefIds(slot.memo)
      .map((id) => map[id])
      .filter((r): r is InlinePromptRef => Boolean(r));
  };

  const isSlotTargetEmpty = (slot: SlotMemoRecord): boolean => {
    if (path.endsWith(".outline")) {
      return !slot.anchorSnippet.trim();
    }
    const view = activeEditor.api?.getEditorView();
    if (view && slot.lineNo >= 1 && slot.lineNo <= view.state.doc.lines) {
      return view.state.doc.line(slot.lineNo).text.trim().length === 0;
    }
    return !slot.anchorSnippet.trim();
  };

  const handleGenerate = (slot: SlotMemoRecord, mode: "refine" | "continue" = "refine") => {
    const lineNo = onJumpToSlot(slot) ?? slot.lineNo;
    const refs = getActiveInlineRefs(slot);
    const plainPrompt = stripInlineRefTokens(slot.memo).trim();
    const bulletDetails = refs
      .filter((r) => r.detail)
      .map((r) => r.detail!)
      .join("\n");
    const combinedPrompt = [plainPrompt, bulletDetails].filter(Boolean).join("\n");
    const excluded = new Set(slot.excludedSourceKeys ?? []);
    const checkedChecklistSources = collectNoteChecklistSources(slot, path)
      .filter((it) => !excluded.has(it.key))
      .map((it) => it.label);
    const activeSources = [
      ...new Set(
        checkedChecklistSources.length > 0
          ? checkedChecklistSources
          : refs
              .filter((r) => r.kind !== "bullet" && r.kind !== "quote")
              .map((r) => r.label),
      ),
    ];
    const view = activeEditor.api?.getEditorView();
    const origLineText =
      !path.endsWith(".outline") && view && lineNo >= 1 && lineNo <= view.state.doc.lines
        ? view.state.doc.line(lineNo).text
        : slot.anchorSnippet;
    const isRefinement = mode === "refine" || slot.revisions.length > 0;
    const { draftText, citation, citationId } = buildSlotDraft(
      combinedPrompt || slot.title,
      activeSources,
      isRefinement,
      mode === "refine" ? origLineText : undefined,
    );
    appendSlotRevision(slot.id, {
      prompt:
        plainPrompt.split("\n")[0]?.replace(/^\s*[-*•]\s*/, "").trim() ||
        (activeSources[0] ? `${activeSources[0]} 기반 생성` : "포스트잇 적용"),
      draftText,
      citation,
    });
    if (path.endsWith(".outline")) {
      window.dispatchEvent(
        new CustomEvent("jenni:outline-ghost-preview", {
          detail: {
            path,
            slotId: slot.id,
            nodeId: slot.outlineNodeId,
            mode: mode === "refine" ? "diff" : "ghost",
            text: draftText,
            citation,
            citationId,
          },
        }),
      );
      return;
    }
    if (mode === "refine") {
      if (view && lineNo >= 1 && lineNo <= view.state.doc.lines && !view.state.doc.line(lineNo).text.trim()) {
        // 빈 줄이면 자동으로 초안 작성(회색 Tab 제안)으로 표시
        previewDraftAsGhost(lineNo, draftText, citation, citationId);
      } else {
        previewDraftAsDiff(lineNo, draftText, citation, citationId);
      }
    } else {
      // 포스트잇 초안 작성: 현재 커서가 빈 줄이면 그 자리에, 아니면 대상 줄에 회색 Tab 제안 표시
      const cursorLine =
        view && !path.endsWith(".outline")
          ? view.state.doc.lineAt(view.state.selection.main.head)
          : null;
      const draftTargetLine = cursorLine && cursorLine.text.trim() === "" ? cursorLine.number : lineNo;
      previewDraftAsGhost(draftTargetLine, draftText, citation, citationId);
    }
  };

  const addSourcesToChecklist = (slotId: string, targets: string[]) => {
    const slot = slotMemoStore.get().slots.find((s) => s.id === slotId);
    if (!slot || targets.length === 0) return;
    const nextSources = [...new Set([...(slot.sources ?? []), ...targets])];
    const targetSet = new Set(targets);
    const nextExcluded = (slot.excludedSourceKeys ?? []).filter((k) => !targetSet.has(k));
    updateSlotMemoFields(slotId, {
      sources: nextSources,
      excludedSourceKeys: nextExcluded,
    });
  };

  const addClipsToSlot = (slotId: string, newClips: Omit<NoteClipItem, "id">[]) => {
    const slot = slotMemoStore.get().slots.find((s) => s.id === slotId);
    if (!slot || newClips.length === 0) return;
    const existing = slot.clips ?? [];
    const created: NoteClipItem[] = [];
    for (const c of newClips) {
      const dup = existing.find(
        (e) =>
          (c.libraryItemId && e.libraryItemId === c.libraryItemId) ||
          (e.title === c.title && e.excerpt === c.excerpt && e.thumbnailDataUrl === c.thumbnailDataUrl),
      );
      if (dup) continue;
      created.push({
        ...c,
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      });
    }
    if (created.length === 0) return;
    updateSlotMemoFields(slotId, {
      clips: [...existing, ...created],
    });
  };

  const canAcceptContextDrop = (dt: DataTransfer) =>
    hasHarvestDrag(dt) ||
    dt.types.includes(OUTLINE_DRAG_MIME) ||
    dt.types.includes(DRAG_MIME) ||
    Boolean(dragManager.draggable) ||
    dt.types.includes("Files");

  const ensureTargetSlotId = (slotId: string | null): string => {
    if (slotId) return slotId;
    if (openSlotId && pageSlots.some((s) => s.id === openSlotId)) return openSlotId;
    if (pageSlots[0]) return pageSlots[0].id;
    let lineNo = 1;
    let anchorSnippet = "";
    const view = activeEditor.api?.getEditorView();
    const activeTab = getWritingTab();
    if (view && activeTab?.view.path === path) {
      const line = view.state.doc.lineAt(view.state.selection.main.head);
      lineNo = line.number;
      anchorSnippet = line.text.replace(/^#{1,6}\s+/, "").trim().slice(0, 36);
    }
    const saved = saveSlotMemo({
      pagePath: path,
      lineNo,
      anchorSnippet: anchorSnippet || `L${lineNo} 빈칸 메모`,
      memo: "",
      sources: [],
      prompt: anchorSnippet || `L${lineNo} 빈칸 메모`,
      draftText: "",
    });
    setOpenSlotId(saved.id);
    slotMemoStore.set({ activeSlotId: saved.id });
    onSelectNoteId(saved.id);
    return saved.id;
  };

  const handleDropOnSlot = async (e: React.DragEvent, slotId: string | null) => {
    setDropSlotId(null);
    const dt = e.dataTransfer;
    if (!canAcceptContextDrop(dt)) return;
    e.preventDefault();
    e.stopPropagation();

    const targetId = ensureTargetSlotId(slotId);
    setOpenSlotId(targetId);

    // 1) Harvest clip (PDF / Image / Video / Web highlight or area capture)
    const clip = readHarvestDragPayload(dt);
    if (clip) {
      clearActiveHarvestDrag();
      addClipsToSlot(targetId, [
        {
          kind: clip.thumbnailDataUrl ? "capture" : clip.url ? "link" : "highlight",
          title: clip.title,
          excerpt: clip.excerpt,
          path: clip.path,
          url: clip.url,
          page: clip.page,
          sourceRef: clip.sourceRef,
          thumbnailDataUrl: clip.thumbnailDataUrl,
        },
      ]);
      notice(`"${clip.title}"을(를) 이 포스트잇에 추가했습니다`);
      return;
    }

    // 2) Outline bullet(s) from `.outline`
    const outlineRaw = dt.getData(OUTLINE_DRAG_MIME);
    if (outlineRaw) {
      try {
        const payload = JSON.parse(outlineRaw) as ExternalOutlineDragPayload;
        if (payload.nodes?.length) {
          const firstTitle = (payload.nodes[0].text || "아웃라인 불릿").trim();
          const shortTitle =
            payload.nodes.length > 1
              ? `${firstTitle.slice(0, 32)} 외 ${payload.nodes.length - 1}개`
              : firstTitle.slice(0, 46);
          const sourceName = payload.sourcePath
            ? (payload.sourcePath.split("/").pop() ?? payload.sourcePath)
            : "아웃라인";
          addClipsToSlot(targetId, [
            {
              kind: "bullet",
              title: shortTitle,
              excerpt: outlineNodesToMarkdown(payload.nodes).trim() || firstTitle,
              path: payload.sourcePath || undefined,
              sourceRef: sourceName,
            },
          ]);
          notice(`"${shortTitle}" 불릿을 이 포스트잇에 추가했습니다`);
          return;
        }
      } catch {
        /* ignore malformed outline payload */
      }
    }

    // 3) Vault file(s) from Explorer / Library
    let paths: string[] = [];
    const raw = dt.getData(DRAG_MIME);
    if (raw) {
      try {
        paths = JSON.parse(raw) as string[];
      } catch {
        paths = [];
      }
    } else if (dragManager.draggable) {
      const d = dragManager.draggable;
      if (d.type === "file") paths = [d.path];
      else if (d.type === "files") paths = d.paths;
    }
    if (paths.length > 0) {
      addSourcesToChecklist(targetId, paths);
      notice(`자료 ${paths.length}건을 이 포스트잇에 추가했습니다`);
      return;
    }

    // 4) OS local files
    const osFiles = dt.files ? Array.from(dt.files) : [];
    if (osFiles.length > 0) {
      try {
        const created = await importAttachments(vault, osFiles, {
          sourcePath: path,
          attachmentFolderPath: settings.get().attachmentFolderPath,
        });
        addSourcesToChecklist(
          targetId,
          created.map((f) => f.path),
        );
        notice(`로컬 파일 ${created.length}건을 이 포스트잇에 추가했습니다`);
      } catch {
        /* ignore */
      }
    }
  };

  const handleFileInputPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    const slotId = pendingAttachSlotRef.current;
    if (!slotId || files.length === 0) return;
    try {
      const created = await importAttachments(vault, files, {
        sourcePath: path,
        attachmentFolderPath: settings.get().attachmentFolderPath,
      });
      addSourcesToChecklist(
        slotId,
        created.map((f) => f.path),
      );
      notice(`파일 ${created.length}건을 출처 목록에 추가했습니다`);
    } catch {
      /* ignore */
    }
  };

  const renderLightbox = () =>
    lightbox
      ? createPortal(
          <div className="nlm-lightbox-backdrop" onClick={() => setLightbox(null)}>
            <div className="nlm-lightbox-card" onClick={(e) => e.stopPropagation()}>
              <div className="nlm-lightbox-head">
                <span className="nlm-lightbox-name">{lightbox.name}</span>
                <button
                  type="button"
                  className="nlm-lightbox-close"
                  aria-label="닫기"
                  onClick={() => setLightbox(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <img src={lightbox.src} alt={lightbox.name} className="nlm-lightbox-img" />
            </div>
          </div>,
          document.body,
        )
      : null;

  const renderAddSourceButton = (slotId: string) => {
    const isMenuOpen = addMenuSlotId === slotId;
    return (
      <div className="jn-add-src-wrap">
        <button
          type="button"
          className={cx("dl-add-btn", isMenuOpen && "is-active")}
          title="출처 체크리스트에 자료 추가 (프롬프트 본문은 건드리지 않음)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setAddMenuSlotId((cur) => (cur === slotId ? null : slotId))}
        >
          <Plus size={12} />
          <span>자료 추가</span>
        </button>
        {isMenuOpen && (
          <div className="jn-add-src-pop is-below" onMouseDown={(e) => e.preventDefault()}>
            <button
              type="button"
              className="jn-add-src-opt"
              onClick={() => {
                setAddMenuSlotId(null);
                const libItems = getDocLibraryItems(path);
                if (libItems.length === 0) {
                  notice("이 문서 라이브러리에 등록된 자료가 없습니다");
                  return;
                }
                openSuggest({
                  placeholder: "라이브러리에서 출처에 추가할 자료 선택",
                  items: libItems.map((it) => ({
                    id: it.id,
                    text: it.title,
                    note: it.meta,
                  })),
                  onChoose: (picked) => {
                    const matched = libItems.find((it) => it.id === picked.id);
                    if (!matched) return;
                    if (matched.kind === "highlight" || matched.kind === "citation") {
                      addClipsToSlot(slotId, [
                        {
                          kind: matched.thumbnailDataUrl ? "capture" : "highlight",
                          title: matched.title,
                          excerpt: matched.excerpt,
                          path: matched.path,
                          url: matched.url,
                          page: matched.page,
                          sourceRef: matched.sourceRef || matched.meta,
                          thumbnailDataUrl: matched.thumbnailDataUrl,
                          libraryItemId: matched.id,
                        },
                      ]);
                      notice(`"${matched.title}" 발췌를 포스트잇에 추가했습니다`);
                    } else {
                      const target = matched.path ?? matched.url ?? matched.title;
                      addSourcesToChecklist(slotId, [target]);
                      notice(`"${matched.title}"을(를) 포스트잇에 추가했습니다`);
                    }
                  },
                });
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
                setAddMenuSlotId(null);
                const files = vault.getFiles().filter((f) => f.path !== path);
                openSuggest({
                  placeholder: "볼트에서 출처에 추가할 파일 검색",
                  items: files.map((f) => ({
                    id: f.path,
                    text: f.name,
                    note: f.path.includes("/") ? f.path.split("/").slice(0, -1).join("/") : "/",
                  })),
                  onChoose: (picked) => {
                    addSourcesToChecklist(slotId, [picked.id]);
                    notice(`"${picked.text}"을(를) 볼트 소스 목록에 추가했습니다`);
                  },
                });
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
                setAddMenuSlotId(null);
                pendingAttachSlotRef.current = slotId;
                fileInputRef.current?.click();
              }}
            >
              <Upload size={13} className="jn-add-src-ico" />
              <span>외부 파일 추가 (로컬)</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      multiple
      style={{ display: "none" }}
      onChange={(e) => void handleFileInputPicked(e)}
    />
  );

  // Expanded Single-Note View

  // 2) Full-height Expanded View — Inline Rich Prompt + Visual Referenced Media Deck (No Checkboxes!)
  if (mode === "expanded" && expandedSlotId) {
    const idx = pageSlots.findIndex((sl) => sl.id === expandedSlotId);
    const slot = idx >= 0 ? pageSlots[idx] : null;
    if (!slot) {
      setMode("list");
      return null;
    }
    const noteNum = idx + 1;
    const activeRefs = getActiveInlineRefs(slot);

    return (
      <div className="jn-sp-expanded">
        {hiddenFileInput}
        <div className="jn-sp-breadcrumb">
          <button
            type="button"
            className="jn-sp-back-btn"
            onClick={() => {
              setMode("list");
            }}
          >
            <ChevronsLeft size={14} />
            <span className="jn-sp-crumb-muted">포스트잇</span>
          </button>
          <span className="jn-sp-crumb-sep">/</span>
          <span className="jn-sp-crumb-cur">{slot.title}</span>
        </div>

        <div
          className="jn-sp-exp-head"
          draggable
          title="드래그해 AI 채팅창이나 코멘트에 포스트잇 전체를 던질 수 있습니다"
          onDragStart={(e) => {
            const payload = buildStickyDragPayload(slot, noteNum);
            setActiveHarvestDrag(payload);
            e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
            e.dataTransfer.setData("text/plain", payload.excerpt);
            e.dataTransfer.effectAllowed = "copy";
          }}
          onDragEnd={() => clearActiveHarvestDrag()}
        >
          <div className="jn-sp-title-with-num">
            <span className="jn-sp-fn-num">{noteNum}</span>
            <span className="jn-sp-exp-title">{slot.title}</span>
          </div>
          <div className="jn-sp-head-icons">
            <button
              type="button"
              className="jn-sp-icon-btn"
              title="채팅에서 인용 (포스트잇 전체를 AI 채팅창에 첨부)"
              onClick={() => handleQuoteStickyToChat(slot, noteNum)}
            >
              <MessageCircle size={14} />
            </button>
            <button
              type="button"
              className="jn-sp-icon-btn is-resolve"
              title="완료 처리 (본문 주석 숨김 · 히스토리로 이동)"
              onClick={() => {
                resolveSlotMemo(slot.id, true);
                setMode("list");
                window.dispatchEvent(new CustomEvent("jenni:close-inline-note"));
                notice("포스트잇을 완료 처리했습니다. 완료 히스토리에서 다시 열 수 있어요.");
              }}
            >
              <CheckCircle2 size={14} />
            </button>
            <button
              type="button"
              className="jn-sp-icon-btn"
              title="메모 내용 복사"
              onClick={() => handleCopyMemo(slot)}
            >
              {copiedSlotId === slot.id ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
        </div>

        {/* Sources & clips inbox on top; freeform scratchpad memo open by default below */}
        <div
          className={cx("jn-sp-exp-open-canvas", dropSlotId === slot.id && "is-drop-active")}
          onDragOver={(e) => {
            if (!canAcceptContextDrop(e.dataTransfer)) return;
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = "copy";
            setDropSlotId(slot.id);
          }}
          onDragLeave={() => setDropSlotId((cur) => (cur === slot.id ? null : cur))}
          onDrop={(e) => void handleDropOnSlot(e, slot.id)}
        >
          <NotebookLmSourceChecklist
            slot={slot}
            docPath={path}
            addSourceButton={renderAddSourceButton(slot.id)}
            onOpenLightbox={(src, name) => setLightbox({ src, name })}
          />

          {(() => {
            const memoOpen = isMemoOpen(slot.id);
            const lineCount = countMemoLines(slot.memo);
            return (
              <div className={cx("jn-memo-acc", memoOpen && "is-open")}>
                <button
                  type="button"
                  className="jn-memo-acc-row"
                  onClick={() => toggleMemoOpen(slot.id)}
                  aria-expanded={memoOpen}
                >
                  <span className="jn-memo-acc-left">
                    <StickyNote size={14} className="jn-memo-acc-ico" />
                    <span className="jn-memo-acc-label">포스트잇 메모</span>
                    {memoOpen ? (
                      <ChevronDown size={13} className="jn-memo-acc-chev" />
                    ) : (
                      <ChevronRight size={13} className="jn-memo-acc-chev" />
                    )}
                  </span>
                  <span className={cx("jn-memo-acc-action", lineCount > 0 && "has-content")}>
                    {memoOpen ? "접기" : lineCount > 0 ? `${lineCount}줄` : "추가"}
                  </span>
                </button>
                {memoOpen && (
                  <div className="jn-memo-acc-body">
                    <InlineOutlinePrompt
                      ref={expandedEditorRef}
                      value={slot.memo}
                      inlineRefs={slot.inlineRefs ?? {}}
                      sourcePath={path}
                      placeholder="자유롭게 메모 · @ 라이브러리 · / 볼트 파일 · 발췌/캡처 드래그앤드롭"
                      onChange={(nextMemo, nextRefs) =>
                        updateSlotMemoFields(slot.id, { memo: nextMemo, inlineRefs: nextRefs })
                      }
                      onOpenLightbox={(src, name) => setLightbox({ src, name })}
                    />
                  </div>
                )}
              </div>
            );
          })()}

          {activeRefs.length > 0 && (
            <div className="jn-sp-exp-media-section">
              <ReferencedMediaDeck
                refs={activeRefs}
                sourcePath={path}
                onRemove={(refId) =>
                  updateSlotMemoFields(slot.id, {
                    memo: removeRefTokenFromMemo(slot.memo, refId),
                  })
                }
                onOpenLightbox={(src, name) => setLightbox({ src, name })}
              />
            </div>
          )}

          <div className="jn-sp-exp-foot is-end is-sticky-foot">
            {isSlotTargetEmpty(slot) ? (
              <button
                type="button"
                className="jn-sp-btn is-gen is-primary-cta"
                title="모아둔 포스트잇 자료·메모로 빈 줄에 AI 초안 제안 (Tab 수락)"
                onClick={() => handleGenerate(slot, "continue")}
              >
                초안 작성
              </button>
            ) : (
              <button
                type="button"
                className="jn-sp-btn is-gen is-primary-cta"
                title="포스트잇 내용을 현재 블록에 수정 적용 (인라인 Diff)"
                onClick={() => handleGenerate(slot, "refine")}
              >
                수정 적용
              </button>
            )}
          </div>
        </div>
        {renderLightbox()}
      </div>
    );
  }

  // Main Accordion List View (open scratchpad inbox: drag-drop anywhere to attach or auto-create!)
  return (
    <div
      className={cx("jn-sp-root", dropSlotId === "__root__" && "is-drop-active")}
      onDragOver={(e) => {
        if (!canAcceptContextDrop(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDropSlotId("__root__");
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropSlotId(null);
        }
      }}
      onDrop={(e) => void handleDropOnSlot(e, null)}
    >
      {hiddenFileInput}

      <div className="jn-sp-list-wrap">
        {pageSlots.length === 0 ? (
          <div className="jn-sp-empty">
            아직 붙인 포스트잇이 없습니다.
            <span>
              PDF 발췌 · 영역 캡처 · 아웃라인 불릿 · 파일을 여기에 끌어다 놓거나 상단 &apos;+&apos;로 추가해 보세요.
            </span>
          </div>
        ) : (
          <div className="jn-sp-accordion">
            {pageSlots.map((slot, idx) => {
              const noteNum = idx + 1;
              const isOpen = openSlotId === slot.id;

              if (!isOpen) {
                return (
                  <button
                    key={slot.id}
                    type="button"
                    draggable
                    className={cx("jn-sp-collapsed-row", dropSlotId === slot.id && "is-drop-active")}
                    onDragStart={(e) => {
                      const payload = buildStickyDragPayload(slot, noteNum);
                      setActiveHarvestDrag(payload);
                      e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
                      e.dataTransfer.setData("text/plain", payload.excerpt);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onDragEnd={() => clearActiveHarvestDrag()}
                    onDragOver={(e) => {
                      if (!canAcceptContextDrop(e.dataTransfer)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = "copy";
                      setDropSlotId(slot.id);
                    }}
                    onDragLeave={() => setDropSlotId((cur) => (cur === slot.id ? null : cur))}
                    onDrop={(e) => void handleDropOnSlot(e, slot.id)}
                    onClick={() => {
                      setOpenSlotId(slot.id);
                      slotMemoStore.set({ activeSlotId: slot.id });
                      onSelectNoteId(slot.id);
                      onJumpToSlot(slot);
                      window.dispatchEvent(new CustomEvent("jenni:close-inline-note"));
                    }}
                  >
                    <span className="jn-sp-collapsed-left">
                      <span className="jn-sp-fn-num is-muted">{noteNum}</span>
                      <span className="jn-sp-collapsed-title">{slot.title}</span>
                    </span>
                    <ChevronDown size={14} className="jn-sp-collapsed-chev" />
                  </button>
                );
              }

              return (
                <div
                  key={slot.id}
                  className={cx("jn-sp-open-card", dropSlotId === slot.id && "is-drop-active")}
                  onDragOver={(e) => {
                    if (!canAcceptContextDrop(e.dataTransfer)) return;
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = "copy";
                    setDropSlotId(slot.id);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDropSlotId((cur) => (cur === slot.id ? null : cur));
                    }
                  }}
                  onDrop={(e) => void handleDropOnSlot(e, slot.id)}
                >
                  <div
                    className="jn-sp-card-head"
                    draggable
                    onDragStart={(e) => {
                      const payload = buildStickyDragPayload(slot, noteNum);
                      setActiveHarvestDrag(payload);
                      e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
                      e.dataTransfer.setData("text/plain", payload.excerpt);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onDragEnd={() => clearActiveHarvestDrag()}
                  >
                    <button
                      type="button"
                      className="jn-sp-card-title-btn"
                      onClick={() => {
                        slotMemoStore.set({ activeSlotId: slot.id });
                        onJumpToSlot(slot);
                        window.dispatchEvent(new CustomEvent("jenni:close-inline-note"));
                      }}
                      title="클릭: 본문 이동 · 드래그: AI 채팅창/코멘트에 포스트잇 첨부"
                    >
                      <span className="jn-sp-fn-num">{noteNum}</span>
                      <span className="jn-sp-card-title">{slot.title}</span>
                    </button>
                    <div className="jn-sp-head-icons">
                      <button
                        type="button"
                        className="jn-sp-icon-btn"
                        title="채팅에서 인용 (포스트잇 전체를 AI 채팅창에 첨부)"
                        onClick={() => handleQuoteStickyToChat(slot, noteNum)}
                      >
                        <MessageCircle size={13} />
                      </button>
                      <button
                        type="button"
                        className="jn-sp-icon-btn is-resolve"
                        title="완료 처리 (본문 주석 숨김 · 히스토리로 이동)"
                        onClick={() => {
                          resolveSlotMemo(slot.id, true);
                          if (openSlotId === slot.id) setOpenSlotId(null);
                          window.dispatchEvent(new CustomEvent("jenni:close-inline-note"));
                          notice("포스트잇을 완료 처리했습니다. 완료 히스토리에서 다시 열 수 있어요.");
                        }}
                      >
                        <CheckCircle2 size={13} />
                      </button>
                      <button
                        type="button"
                        className="jn-sp-icon-btn"
                        title="메모 내용 복사"
                        onClick={() => handleCopyMemo(slot)}
                      >
                        {copiedSlotId === slot.id ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                      <button
                        type="button"
                        className="jn-sp-icon-btn"
                        title="전체 화면으로 펼치기"
                        onClick={() => {
                          setExpandedSlotId(slot.id);
                          setMode("expanded");
                          window.dispatchEvent(new CustomEvent("jenni:close-inline-note"));
                        }}
                      >
                        <Maximize2 size={13} />
                      </button>
                    </div>
                  </div>

                  <NotebookLmSourceChecklist
                    slot={slot}
                    docPath={path}
                    addSourceButton={renderAddSourceButton(slot.id)}
                    onOpenLightbox={(src, name) => setLightbox({ src, name })}
                  />

                  {(() => {
                    const memoOpen = isMemoOpen(slot.id);
                    const lineCount = countMemoLines(slot.memo);
                    return (
                      <div className={cx("jn-memo-acc", memoOpen && "is-open")}>
                        <button
                          type="button"
                          className="jn-memo-acc-row"
                          onClick={() => toggleMemoOpen(slot.id)}
                          aria-expanded={memoOpen}
                        >
                          <span className="jn-memo-acc-left">
                            <StickyNote size={14} className="jn-memo-acc-ico" />
                            <span className="jn-memo-acc-label">포스트잇 메모</span>
                            {memoOpen ? (
                              <ChevronDown size={13} className="jn-memo-acc-chev" />
                            ) : (
                              <ChevronRight size={13} className="jn-memo-acc-chev" />
                            )}
                          </span>
                          <span className={cx("jn-memo-acc-action", lineCount > 0 && "has-content")}>
                            {memoOpen ? "접기" : lineCount > 0 ? `${lineCount}줄` : "추가"}
                          </span>
                        </button>
                        {memoOpen && (
                          <div className="jn-memo-acc-body">
                            <InlineOutlinePrompt
                              ref={(h) => {
                                cardEditorRefs.current.set(slot.id, h);
                              }}
                              value={slot.memo}
                              inlineRefs={slot.inlineRefs ?? {}}
                              sourcePath={path}
                              compact
                              placeholder="자유롭게 메모 · @ 라이브러리 · / 볼트 파일 · Enter 새 불릿"
                              className="jn-sp-card-ip"
                              onChange={(nextMemo, nextRefs) =>
                                updateSlotMemoFields(slot.id, { memo: nextMemo, inlineRefs: nextRefs })
                              }
                              onOpenLightbox={(src, name) => setLightbox({ src, name })}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div className="jn-sp-card-foot is-end">
                    {isSlotTargetEmpty(slot) ? (
                      <button
                        type="button"
                        className="jn-sp-btn is-gen is-primary-cta"
                        title="모아둔 포스트잇 자료·메모로 빈 줄에 AI 초안 제안 (Tab 수락)"
                        onClick={() => handleGenerate(slot, "continue")}
                      >
                        초안 작성
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="jn-sp-btn is-gen is-primary-cta"
                        title="포스트잇 내용을 현재 블록에 수정 적용 (인라인 Diff)"
                        onClick={() => handleGenerate(slot, "refine")}
                      >
                        수정 적용
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {resolvedSlots.length > 0 && (
          <div className="jn-sp-history">
            <button
              type="button"
              className="jn-sp-history-toggle"
              onClick={() => setHistoryOpen((v) => !v)}
            >
              <span className="jn-sp-history-toggle-left">
                {historyOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span>완료된 포스트잇 히스토리</span>
              </span>
              <span className="jn-sp-history-count">{resolvedSlots.length}</span>
            </button>
            {historyOpen && (
              <div className="jn-sp-history-list">
                {resolvedSlots.map((slot) => {
                  const preview = stripInlineRefTokens(slot.memo)
                    .split("\n")
                    .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <div key={slot.id} className="jn-sp-history-card">
                      <div className="jn-sp-history-main">
                        <div className="jn-sp-history-title-row">
                          <CheckCircle2 size={12} className="jn-sp-history-check" />
                          <span className="jn-sp-history-title">{slot.title}</span>
                        </div>
                        {preview && <div className="jn-sp-history-preview">{preview}</div>}
                        <div className="jn-sp-history-meta">
                          L{slot.lineNo} · {formatShortDate(slot.resolvedAt ?? slot.updatedAt)}
                        </div>
                      </div>
                      <div className="jn-sp-history-actions">
                        <button
                          type="button"
                          className="jn-sp-icon-btn"
                          title="다시 열기 (본문 주석 복원)"
                          onClick={() => {
                            resolveSlotMemo(slot.id, false);
                            setOpenSlotId(slot.id);
                            slotMemoStore.set({ activeSlotId: slot.id });
                            onSelectNoteId(slot.id);
                            notice("메모를 다시 열었습니다.");
                          }}
                        >
                          <RotateCcw size={12} />
                        </button>
                        <button
                          type="button"
                          className="jn-sp-icon-btn is-danger"
                          title="영구 삭제"
                          onClick={() => {
                            deleteSlotMemo(slot.id);
                            notice("완료된 포스트잇을 영구 삭제했습니다.");
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
      {renderLightbox()}
    </div>
  );
}
