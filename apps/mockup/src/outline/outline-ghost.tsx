import {
  ArrowRight,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Eye,
  EyeOff,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Undo2,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import { computeDiffChunks, resolveDiffHunk } from "@just-demo/editor";
import { generateNodeId, type OutlineNode } from "@vibe/outliner/core";
import { cx, notice } from "@just-demo/ui";
import { vault } from "../app/store";
import { readOutlineText, writeOutlineText } from "./outline-document";

export interface OutlineGhostVariant {
  text: string;
  citation?: string;
  citationId?: string;
}

export interface OutlineGhostState {
  path: string;
  nodeId: string;
  slotId?: string;
  mode?: "ghost" | "diff";
  hideOriginal?: boolean;
  /** Working original text when individual hunks are partially resolved */
  diffOriginal?: string;
  activeHunk?: { id: number; del: string; top: number; left: number } | null;
  variants: OutlineGhostVariant[];
  variantIndex: number;
  liked?: boolean;
}

const ghostsByPath = new Map<string, OutlineGhostState>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version += 1;
  for (const fn of listeners) fn();
}

export function subscribeOutlineGhost(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getOutlineGhostVersion(): number {
  return version;
}

export function getOutlineGhost(path: string): OutlineGhostState | null {
  return ghostsByPath.get(path) ?? null;
}

export function showOutlineGhostForPath(
  path: string,
  opts: {
    nodeId: string;
    slotId?: string;
    mode?: "ghost" | "diff";
    text: string;
    citation?: string;
    citationId?: string;
  },
) {
  const prev = ghostsByPath.get(path);
  const nextVariant: OutlineGhostVariant = {
    text: opts.text,
    citation: opts.citation,
    citationId: opts.citationId,
  };
  const nextMode = opts.mode ?? "ghost";
  const sameNode = prev && prev.nodeId === opts.nodeId && (prev.mode ?? "ghost") === nextMode;
  const variants = sameNode ? [...prev.variants, nextVariant] : [nextVariant];
  ghostsByPath.set(path, {
    path,
    nodeId: opts.nodeId,
    slotId: opts.slotId ?? prev?.slotId,
    mode: nextMode,
    variants,
    variantIndex: variants.length - 1,
    liked: false,
  });
  emit();
  notice(
    nextMode === "diff"
      ? "기존 불릿을 메모 근거로 다듬어 인라인 Diff로 띄웠습니다 — [✓] 수락 또는 [→ 이어쓰기]로 전환"
      : "메모 근거로 회색 AI 제안을 띄웠습니다 — Tab/→ 또는 [수락]으로 반영",
  );
}

export function switchOutlineGhostMode(path: string, mode: "ghost" | "diff") {
  const cur = ghostsByPath.get(path);
  if (!cur) return;
  ghostsByPath.set(path, { ...cur, mode });
  emit();
}

export function toggleOutlineGhostHideOriginal(path: string) {
  const cur = ghostsByPath.get(path);
  if (!cur) return;
  ghostsByPath.set(path, { ...cur, hideOriginal: !cur.hideOriginal, activeHunk: null });
  emit();
}

export function setOutlineActiveHunk(
  path: string,
  hunk: { id: number; del: string; top: number; left: number } | null,
) {
  const cur = ghostsByPath.get(path);
  if (!cur) return;
  ghostsByPath.set(path, { ...cur, activeHunk: hunk });
  emit();
}

export function resolveOutlineDiffHunk(
  path: string,
  baseOriginal: string,
  hunkId: number,
  action: "accept" | "reject",
) {
  const cur = ghostsByPath.get(path);
  if (!cur) return;
  const activeVariant = cur.variants[cur.variantIndex] ?? cur.variants[0];
  if (!activeVariant) return;
  const curOrig = cur.diffOriginal ?? baseOriginal;
  const curRepl = activeVariant.citation
    ? `${activeVariant.text} ${activeVariant.citation}`
    : activeVariant.text;
  const chunks = computeDiffChunks(curOrig, curRepl);
  const res = resolveDiffHunk(chunks, hunkId, action);
  const nextVariants = cur.variants.map((v, idx) =>
    idx === cur.variantIndex ? { ...v, text: res.replacement, citation: undefined } : v,
  );
  if (res.done) {
    ghostsByPath.set(path, {
      ...cur,
      diffOriginal: res.original,
      variants: nextVariants,
      activeHunk: null,
    });
    acceptOutlineGhost(path);
    return;
  }
  ghostsByPath.set(path, {
    ...cur,
    diffOriginal: res.original,
    variants: nextVariants,
    activeHunk: null,
  });
  emit();
}

export function clearOutlineGhost(path: string) {
  if (!ghostsByPath.has(path)) return;
  ghostsByPath.delete(path);
  emit();
}

export function stepOutlineGhostVariant(path: string, delta: number) {
  const cur = ghostsByPath.get(path);
  if (!cur) return;
  const nextIdx = Math.max(0, Math.min(cur.variants.length - 1, cur.variantIndex + delta));
  if (nextIdx === cur.variantIndex) return;
  ghostsByPath.set(path, { ...cur, variantIndex: nextIdx });
  emit();
}

export function toggleOutlineGhostLiked(path: string) {
  const cur = ghostsByPath.get(path);
  if (!cur) return;
  ghostsByPath.set(path, { ...cur, liked: !cur.liked });
  emit();
}

export function acceptOutlineGhost(path: string): boolean {
  const ghost = ghostsByPath.get(path);
  if (!ghost) return false;
  const activeVariant = ghost.variants[ghost.variantIndex] ?? ghost.variants[0];
  if (!activeVariant) {
    clearOutlineGhost(path);
    return false;
  }

  const file = vault.getFileByPath(path);
  if (!file || file.extension !== "outline") {
    clearOutlineGhost(path);
    return false;
  }

  const insertion = activeVariant.citation
    ? `${activeVariant.text} ${activeVariant.citation}`
    : activeVariant.text;
  const { project } = readOutlineText(vault.read(file), file.basename);
  if (project) {
    const now = Date.now();
    const applyToTree = (nodes: OutlineNode[]): { next: OutlineNode[]; hit: boolean } => {
      let hit = false;
      const next = nodes.map((n) => {
        if (n.id === ghost.nodeId) {
          hit = true;
          // diff 모드이거나 빈 불릿이면 현재 불릿 텍스트를 바로 교체, 이어쓰기(ghost) 모드면 하위 첫 불릿으로 삽입
          if (ghost.mode === "diff" || n.text.trim().length === 0) {
            return { ...n, text: insertion, updatedAt: now };
          }
          return {
            ...n,
            isFolded: false,
            children: [
              { id: generateNodeId(), text: insertion, children: [], createdAt: now, updatedAt: now },
              ...n.children,
            ],
            updatedAt: now,
          };
        }
        if (n.children.length) {
          const sub = applyToTree(n.children);
          if (sub.hit) {
            hit = true;
            return { ...n, children: sub.next };
          }
        }
        return n;
      });
      return { next, hit };
    };

    const res = applyToTree(project.rootNodes);
    const nextRoots = res.hit
      ? res.next
      : [
          ...project.rootNodes,
          { id: generateNodeId(), text: insertion, children: [], createdAt: now, updatedAt: now },
        ];
    vault.modify(file, writeOutlineText({ ...project, rootNodes: nextRoots, updatedAt: now }, file.basename));
    notice("AI 제안을 아웃라인에 반영했습니다");
  }

  clearOutlineGhost(path);
  return true;
}

export function renderOutlineGhostForNode(path: string, nodeId: string, originalText = "") {
  const ghost = ghostsByPath.get(path);
  if (!ghost || ghost.nodeId !== nodeId) return null;
  const activeVariant = ghost.variants[ghost.variantIndex] ?? ghost.variants[0];
  if (!activeVariant) return null;
  const total = ghost.variants.length;

  if (ghost.mode === "diff") {
    const curOrig = ghost.diffOriginal ?? originalText;
    const replacement = activeVariant.citation
      ? `${activeVariant.text} ${activeVariant.citation}`
      : activeVariant.text;
    const chunks = computeDiffChunks(curOrig, replacement);
    const activeHunk = ghost.activeHunk ?? null;
    return (
      <span
        className="cm-inline-diff-wrap ol-native-diff"
        data-outline-ghost="diff"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {chunks.map((ch, i) => {
          if (ch.kind === "equal") {
            return (
              <span key={i} className="cm-inline-diff-eq">
                {ch.text}
              </span>
            );
          }
          const isHunkActive = activeHunk?.id === ch.id;
          return (
            <span
              key={`h-${ch.id}`}
              className={cx("cm-inline-diff-hunk", isHunkActive && "is-hunk-active")}
              title="클릭해 이 부분만 Accept (A) / Reject (R)"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (isHunkActive) {
                  setOutlineActiveHunk(path, null);
                  return;
                }
                const r = e.currentTarget.getBoundingClientRect();
                setOutlineActiveHunk(path, {
                  id: ch.id,
                  del: ch.del,
                  top: Math.min(window.innerHeight - 130, Math.max(12, Math.round(r.bottom + 6))),
                  left: Math.min(window.innerWidth - 210, Math.max(12, Math.round(r.left))),
                });
              }}
            >
              {ch.del && !ghost.hideOriginal && <span className="cm-inline-diff-del">{ch.del}</span>}
              {ch.add && <span className="cm-inline-diff-add">{ch.add}</span>}
            </span>
          );
        })}
        <span className="cm-inline-diff-toolbar">
          <button
            type="button"
            className="cm-inline-diff-btn is-accept"
            title="전체 수락 (불릿에 반영)"
            aria-label="전체 수락"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              acceptOutlineGhost(path);
            }}
          >
            <CheckCheck size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="cm-inline-diff-btn is-reject"
            title="전체 취소 (원문 유지)"
            aria-label="전체 취소"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              clearOutlineGhost(path);
            }}
          >
            <X size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className={cx("cm-inline-diff-btn is-eye", ghost.hideOriginal && "is-active")}
            title={ghost.hideOriginal ? "원문 삭제 표시 같이 보기" : "결과 문장만 미리보기"}
            aria-label="원문 보기 전환"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleOutlineGhostHideOriginal(path);
            }}
          >
            {ghost.hideOriginal ? <EyeOff size={14} strokeWidth={1.9} /> : <Eye size={14} strokeWidth={1.9} />}
          </button>
        </span>
        {activeHunk &&
          createPortal(
            <div
              className="cm-diff-hunk-pop"
              style={{ top: activeHunk.top, left: activeHunk.left }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="cm-diff-hunk-row is-accept"
                onClick={() => resolveOutlineDiffHunk(path, originalText, activeHunk.id, "accept")}
              >
                <span className="cm-diff-hunk-row-left">
                  <Check size={13} strokeWidth={2.1} />
                  <span>Accept</span>
                </span>
                <kbd className="cm-diff-hunk-kbd">A</kbd>
              </button>
              <button
                type="button"
                className="cm-diff-hunk-row is-reject"
                onClick={() => resolveOutlineDiffHunk(path, originalText, activeHunk.id, "reject")}
              >
                <span className="cm-diff-hunk-row-left">
                  <Undo2 size={13} strokeWidth={2} />
                  <span>Reject</span>
                </span>
                <kbd className="cm-diff-hunk-kbd">R</kbd>
              </button>
              {activeHunk.del.trim() && (
                <div className="cm-diff-hunk-orig">{activeHunk.del.trim()}</div>
              )}
            </div>,
            document.body,
          )}
      </span>
    );
  }

  return (
    <span
      className="cm-ghost-inline ol-native-ghost"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <span className="cm-ghost-caret">
        <span className="cm-ghost-badge">AI 제안</span>
      </span>
      <span className="cm-ghost-text">{activeVariant.text}</span>
      {activeVariant.citation && (
        <>
          {" "}
          <button
            type="button"
            className="cm-ghost-citation"
            onClick={(e) => {
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect();
              window.dispatchEvent(
                new CustomEvent("jenni:open-citation", {
                  detail: {
                    id: activeVariant.citationId ?? "liu-chen-2025",
                    rect: { top: r.bottom + 6, left: r.left },
                  },
                }),
              );
            }}
          >
            {activeVariant.citation}
          </button>
        </>
      )}
      <span className="cm-ghost-bar-row">
        <span className="cm-ghost-bar">
          <button
            type="button"
            className="cm-ghost-accept"
            onClick={(e) => {
              e.stopPropagation();
              acceptOutlineGhost(path);
            }}
          >
            <span>수락</span>
            <span className="cm-ghost-accept-key">
              <ArrowRight size={12} strokeWidth={2.3} />
            </span>
          </button>
          <button
            type="button"
            className="cm-ghost-refine"
            onClick={(e) => {
              e.stopPropagation();
              const barEl = e.currentTarget.closest(".cm-ghost-bar") ?? e.currentTarget;
              const r = barEl.getBoundingClientRect();
              window.dispatchEvent(
                new CustomEvent("jenni:open-ghost-refine", {
                  detail: {
                    rect: {
                      top: Math.round(r.bottom + 8),
                      left: Math.round(r.left),
                      width: 560,
                      outlineTarget: {
                        path,
                        nodeId: ghost.nodeId,
                        text: activeVariant.text,
                        citation: activeVariant.citation,
                        citationId: activeVariant.citationId,
                      },
                    },
                  },
                }),
              );
            }}
          >
            <Sparkles size={13} />
            <span>제안 다듬기</span>
          </button>
          {total > 1 && (
            <>
              <span className="cm-ghost-divider" />
              <span className="cm-ghost-nav-group">
                <button
                  type="button"
                  className="cm-ghost-nav-btn"
                  disabled={ghost.variantIndex <= 0}
                  title={`이전 제안 (${ghost.variantIndex}/${total})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    stepOutlineGhostVariant(path, -1);
                  }}
                >
                  <ChevronLeft size={12} />
                </button>
                <span className="cm-ghost-nav-count">
                  {ghost.variantIndex + 1}/{total}
                </span>
                <button
                  type="button"
                  className="cm-ghost-nav-btn"
                  disabled={ghost.variantIndex >= total - 1}
                  title={`다음 제안 (${ghost.variantIndex + 2}/${total})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    stepOutlineGhostVariant(path, 1);
                  }}
                >
                  <ChevronRight size={12} />
                </button>
              </span>
            </>
          )}
          <span className="cm-ghost-divider" />
          <button
            type="button"
            className={cx("cm-ghost-thumb", ghost.liked && "is-active")}
            title="좋아요"
            onClick={(e) => {
              e.stopPropagation();
              toggleOutlineGhostLiked(path);
            }}
          >
            <ThumbsUp size={13} />
          </button>
          <button
            type="button"
            className="cm-ghost-thumb"
            title="싫어요 (제안 숨기기)"
            onClick={(e) => {
              e.stopPropagation();
              clearOutlineGhost(path);
            }}
          >
            <ThumbsDown size={13} />
          </button>
        </span>
      </span>
    </span>
  );
}
