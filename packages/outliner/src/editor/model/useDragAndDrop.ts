/**
 * @file useDragAndDrop.ts
 * @description 불릿을 잡고 끌어 순서·계층을 바꾸는 드래그 앤 드롭 계산 훅 (HTML5 Drag and Drop)
 *
 * - 같은 아웃라인 내 드래그: 순서 이동 / 들여쓰기 (Alt: 복제)
 * - 다른 아웃라인(.outline ↔ .outline, .outline → Scaffold)으로 드래그:
 *   OUTLINE_DRAG_MIME 페이로드로 전달해 호스트가 미러 연결 또는 복제를 처리한다.
 * - 마크다운(.md) 에디터로 드래그: text/plain 에 중첩 `- ` 하이픈 목록을 실어 바로 삽입된다.
 */

import { type DragEvent, useCallback, useState } from 'react';
import { type DropPosition, type FlattenedNode, type NodeId, type OutlineNode, findNode } from '../../core';
import { useEditorApi, useEditorStore, useOutlineHost } from '../session/context';
import { OUTLINE_DRAG_MIME, type ExternalOutlineDragPayload } from '../session/host';

export interface DropTarget {
  targetId: NodeId;
  position: DropPosition;
}

/** 글자 시작점에서 이만큼 오른쪽으로 끌면 "하위로 넣기"로 본다. */
const INDENT_TRIGGER_PX = 24;
const BEFORE_ZONE_RATIO = 0.3;

/** 브라우저가 dragover 중 dataTransfer.getData()를 막기 때문에 모듈 전역으로 활성 드래그를 공유한다. */
let activeExternalDrag: ExternalOutlineDragPayload | null = null;

export function getActiveOutlineDrag(): ExternalOutlineDragPayload | null {
  return activeExternalDrag;
}

export function clearActiveOutlineDrag(): void {
  activeExternalDrag = null;
}

/** 아웃라인 노드 트리를 중첩 `- ` 하이픈 마크다운 목록으로 변환한다. */
export function outlineNodesToMarkdown(nodes: OutlineNode[], depth = 0): string {
  const lines: string[] = [];
  const indent = '  '.repeat(depth);
  for (const n of nodes) {
    if (n.nodeType === 'divider') {
      lines.push(`${indent}---`);
      continue;
    }
    const prefix = n.nodeType === 'todo' ? (n.isCompleted ? '- [x] ' : '- [ ] ') : '- ';
    const text = n.text.trim();
    if (text) lines.push(`${indent}${prefix}${text}`);
    if (n.note?.trim()) {
      for (const nl of n.note.trim().split('\n')) {
        lines.push(`${indent}  ${nl}`);
      }
    }
    if (n.file?.target?.trim()) {
      const target = n.file.target.trim();
      const link = /^https?:\/\//i.test(target)
        ? `[${target}](${target})`
        : `[[${target}]]`;
      lines.push(`${indent}  ${link}`);
    }
    if (n.children.length > 0) {
      const childMd = outlineNodesToMarkdown(n.children, depth + 1);
      if (childMd) lines.push(childMd);
    }
  }
  return lines.join('\n');
}

export function useDragAndDrop() {
  const api = useEditorApi();
  const host = useOutlineHost();
  const moveNodes = useEditorStore((s) => s.moveNodes);
  const duplicateNodesTo = useEditorStore((s) => s.duplicateNodesTo);

  const [dragIds, setDragIds] = useState<NodeId[] | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const reset = useCallback(() => {
    setDragIds(null);
    setDropTarget(null);
  }, []);

  const endDrag = useCallback(() => {
    activeExternalDrag = null;
    reset();
  }, [reset]);

  // 여러 개를 골라 둔 상태에서 그중 하나를 잡으면 묶음 전체를 끈다.
  const startDrag = useCallback(
    (e: DragEvent<HTMLElement>, item: FlattenedNode) => {
      const state = api.getState();
      const { selectedNodeIds } = state;
      const ids = selectedNodeIds.includes(item.id) ? selectedNodeIds : [item.id];
      const roots = state.getRoots();
      const draggedNodes = ids
        .map((id) => findNode(roots, id))
        .filter((n): n is OutlineNode => Boolean(n));

      const payload: ExternalOutlineDragPayload = {
        sourcePath: host.getSourcePath?.() ?? '',
        nodes: draggedNodes.length ? draggedNodes : [item.node],
      };

      activeExternalDrag = payload;
      e.dataTransfer.effectAllowed = 'copyMove';
      e.dataTransfer.setData(OUTLINE_DRAG_MIME, JSON.stringify(payload));
      e.dataTransfer.setData('text/plain', outlineNodesToMarkdown(payload.nodes));

      const row = e.currentTarget.closest('[data-row-id]');
      if (row) e.dataTransfer.setDragImage(row, 40, 14);
      setDragIds(ids);
    },
    [api, host]
  );

  const dragOverRow = useCallback(
    (e: DragEvent<HTMLElement>, item: FlattenedNode) => {
      const isInternal = Boolean(dragIds);
      const isExternal =
        !isInternal &&
        Boolean(host.onExternalOutlineDrop) &&
        (Boolean(activeExternalDrag) || e.dataTransfer.types.includes(OUTLINE_DRAG_MIME));

      if (!isInternal && !isExternal) return;

      // 같은 아웃라인 내에서 끌고 있는 불릿 자신이나 그 하위 위에는 놓을 수 없다.
      if (isInternal && dragIds && item.path.some((id) => dragIds.includes(id))) {
        setDropTarget(null);
        return;
      }

      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = isExternal ? 'copy' : e.altKey ? 'copy' : 'move';

      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = (e.clientY - rect.top) / rect.height;

      let position: DropPosition;
      if (ratio < BEFORE_ZONE_RATIO) {
        position = 'before';
      } else if (item.hasChildren && !item.isFolded) {
        position = 'inside-start';
      } else {
        const text = e.currentTarget.querySelector('[data-row-text]');
        const textLeft = text ? text.getBoundingClientRect().left : rect.left;
        position = e.clientX > textLeft + INDENT_TRIGGER_PX ? 'inside' : 'after';
      }

      setDropTarget((current) =>
        current?.targetId === item.id && current.position === position
          ? current
          : { targetId: item.id, position }
      );
    },
    [dragIds, host]
  );

  const dropOnRow = useCallback(
    (e: DragEvent<HTMLElement>) => {
      if (dragIds && dropTarget) {
        e.preventDefault();
        e.stopPropagation();
        if (e.altKey) duplicateNodesTo(dragIds, dropTarget.targetId, dropTarget.position);
        else moveNodes(dragIds, dropTarget.targetId, dropTarget.position);
        activeExternalDrag = null;
        reset();
        return;
      }

      if (!dragIds && host.onExternalOutlineDrop) {
        let payload = activeExternalDrag;
        if (!payload) {
          try {
            const raw = e.dataTransfer.getData(OUTLINE_DRAG_MIME);
            if (raw) payload = JSON.parse(raw) as ExternalOutlineDragPayload;
          } catch {
            payload = null;
          }
        }
        if (payload && payload.nodes.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          host.onExternalOutlineDrop(payload, dropTarget?.targetId ?? null, dropTarget?.position ?? 'after', {
            altKey: e.altKey,
            clientX: e.clientX,
            clientY: e.clientY,
          });
          activeExternalDrag = null;
          reset();
        }
      }
    },
    [dragIds, dropTarget, duplicateNodesTo, host, moveNodes, reset]
  );

  return { dragIds, dropTarget, startDrag, dragOverRow, dropOnRow, endDrag };
}
