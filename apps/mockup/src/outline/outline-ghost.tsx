import { ArrowRight, ChevronLeft, ChevronRight, Sparkles, ThumbsDown, ThumbsUp } from "lucide-react";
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
  const sameNode = prev && prev.nodeId === opts.nodeId;
  const variants = sameNode ? [...prev.variants, nextVariant] : [nextVariant];
  ghostsByPath.set(path, {
    path,
    nodeId: opts.nodeId,
    slotId: opts.slotId ?? prev?.slotId,
    variants,
    variantIndex: variants.length - 1,
    liked: false,
  });
  emit();
  notice("메모 근거로 회색 AI 제안을 띄웠습니다 — Tab/→ 또는 [수락]으로 반영");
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
          // 빈 불릿이면 그 불릿에 바로 채우고, 이미 글자가 있으면 바로 아래 첫 번째 하위 불릿으로 삽입
          if (n.text.trim().length === 0) {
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

export function renderOutlineGhostForNode(path: string, nodeId: string) {
  const ghost = ghostsByPath.get(path);
  if (!ghost || ghost.nodeId !== nodeId) return null;
  const activeVariant = ghost.variants[ghost.variantIndex] ?? ghost.variants[0];
  if (!activeVariant) return null;
  const total = ghost.variants.length;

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
              window.dispatchEvent(
                new CustomEvent("jenni:outline-open-context", {
                  detail: { path, nodeId: ghost.nodeId },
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
