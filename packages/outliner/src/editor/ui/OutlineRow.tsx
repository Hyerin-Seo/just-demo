/**
 * @file OutlineRow.tsx
 * @description 들여쓰기 패딩 + 조작부(손잡이·화살표·불릿 점) + 텍스트 인풋 + 참조 뱃지 + 딸린 파일 + 노트를 결합한 아웃라인 한 줄 뷰
 * - 끌어 놓기의 대상이기도 하다: 위에 끌어오면 놓을 자리(파란 선)를 보여준다.
 * - 운영체제에서 파일을 끌어다 놓으면 그 파일을 이 불릿에 붙인다.
 */

import React from 'react';
import {
  type DropPosition,
  type FlattenedNode,
  type NodeId,
  isFullyExpanded,
} from '../../core';
import { LayoutGrid } from 'lucide-react';
import { OutlineBullet } from './OutlineBullet';
import { OutlineDropIndicator } from './OutlineDropIndicator';
import { NODE_TEXT_SIZE, OutlineInput } from './OutlineInput';
import { OutlineNote } from './OutlineNote';
import { useKeyOrchestrator } from '../model/useKeyOrchestrator';
import { useEditorStore, useMirrorCount } from '../session/context';
import { FileBlock } from '../attachments/FileBlock';
import { useFileAttach } from '../attachments/useFileAttach';

/** 트리가 모든 행에 똑같이 내려주는 조작 함수 묶음 */
export interface OutlineRowHandlers {
  openMenu: (nodeId: NodeId, x: number, y: number) => void;
  startDrag: (e: React.DragEvent<HTMLElement>, item: FlattenedNode) => void;
  dragOverRow: (e: React.DragEvent<HTMLElement>, item: FlattenedNode) => void;
  dropOnRow: (e: React.DragEvent<HTMLElement>) => void;
  endDrag: () => void;
}

interface OutlineRowProps {
  item: FlattenedNode;
  /** 키보드로 오갈 수 있는 행 목록 (구분선처럼 글자가 없는 행은 빠져 있다) */
  getNavigableNodes: () => FlattenedNode[];
  isSelected: boolean;
  isDragging: boolean;
  dropPosition: DropPosition | null;
  handlers: OutlineRowHandlers;
  /** 빈 불릿 안에서 네이티브로 렌더링할 인라인 AI 제안 */
  inlineGhost?: React.ReactNode;
}

const OutlineRowView: React.FC<OutlineRowProps> = ({
  item,
  getNavigableNodes,
  isSelected,
  isDragging,
  dropPosition,
  handlers,
  inlineGhost,
}) => {
  const toggleFold = useEditorStore((s) => s.toggleFold);
  const setFoldDeep = useEditorStore((s) => s.setFoldDeep);
  const toggleCompleted = useEditorStore((s) => s.toggleCompleted);
  const isNoteEditing = useEditorStore((s) => s.noteEditingNodeId === item.id);
  const mirrorCount = useMirrorCount(item.id);
  const zoomIn = useEditorStore((s) => s.setZoom);
  const { handleKeyDown } = useKeyOrchestrator(item.id, getNavigableNodes);
  const { canAttach, isDraggingFile, dropOnNode } = useFileAttach();

  // 운영체제 외부 파일 또는 옵시디언 파일 탐색기 소스를 끌어다 놓으면 이 불릿에 연결/첨부한다.
  const handleDragOver = (e: React.DragEvent<HTMLElement>) => {
    if (canAttach && isDraggingFile(e)) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      return;
    }
    handlers.dragOverRow(e, item);
  };
  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    if (canAttach && isDraggingFile(e)) {
      e.preventDefault();
      e.stopPropagation();
      void dropOnNode(item.id, e);
      return;
    }
    handlers.dropOnRow(e);
  };

  const { node } = item;
  const nodeType = node.nodeType ?? 'bullet';
  const isCompleted = node.isCompleted === true;
  const isDivider = nodeType === 'divider';
  const hasNote = !isDivider && (Boolean(node.note) || isNoteEditing);

  return (
    <div
      // 글자 크기와 줄 높이를 줄 전체에 걸어 둔다. 불릿 점이 이 값을 물려받아 글자 첫 줄에 맞춰진다.
      className={`group/row flex items-start relative rounded transition-colors leading-[1.7] ${
        NODE_TEXT_SIZE[nodeType]
      } ${
        isSelected ? 'bg-(--interactive-accent)/15' : 'hover:bg-(--background-modifier-hover)'
      } ${isDragging ? 'opacity-40 bg-(--background-modifier-hover)' : ''}`}
      style={{ paddingLeft: `${item.depth * 24}px` }}
      data-node-id={item.id}
      data-row-id={item.id}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* 0. 끌어 놓을 자리 표시 */}
      {dropPosition && <OutlineDropIndicator position={dropPosition} depth={item.depth} />}

      {/* 1. 들여쓰기 세로 가이드선 (depth > 0) */}
      {item.depth > 0 && (
        <div
          className="absolute top-0 bottom-0 w-[1px] bg-(--background-modifier-border) pointer-events-none group-hover/row:bg-(--background-modifier-border-hover)"
          style={{ left: `${(item.depth - 1) * 24 + 46}px` }}
        />
      )}

      {/* 2. 손잡이 · 화살표 · 불릿 점: 글자 첫 줄과 같은 높이의 칸(1lh) 안에서 가운데에 놓는다 */}
      <div className="h-[1lh] mt-(--outline-line-gap) flex items-center">
        <OutlineBullet
          hasChildren={item.hasChildren}
          isFolded={item.isFolded}
          isCompleted={isCompleted}
          isAncestorCompleted={item.isAncestorCompleted}
          isTodo={nodeType === 'todo'}
          isDotSubtle={nodeType === 'paragraph'}
          isMirrored={mirrorCount > 1}
          onToggleFold={() => toggleFold(item.id)}
          onToggleFoldDeep={() => setFoldDeep(item.id, isFullyExpanded(node))}
          onZoom={() => zoomIn(item.id)}
          onOpenMenu={(x, y) => handlers.openMenu(item.id, x, y)}
          onToggleCompleted={() => toggleCompleted(item.id)}
          onDragStart={(e) => handlers.startDrag(e, item)}
          onDragEnd={handlers.endDrag}
        />
      </div>

      {/* 3. 텍스트 입력 에디터 & 참조 뱃지, 그 아래 부연설명 노트 */}
      <div className="flex-1 min-w-0" data-row-text>
        {isDivider ? (
          <div className="h-[calc(1lh+2*var(--outline-line-gap))] flex items-center px-1.5">
            <hr className="w-full border-0 border-t border-(--background-modifier-border-hover)" />
          </div>
        ) : inlineGhost ? (
          <div className="py-(--outline-line-gap) px-1.5" data-outline-ghost>
            {inlineGhost}
          </div>
        ) : (
          <div className="flex items-center min-w-0 flex-wrap">
            <OutlineInput
              nodeId={item.id}
              initialText={node.text}
              nodeType={nodeType}
              isCompleted={isCompleted}
              isAncestorCompleted={item.isAncestorCompleted}
              onKeyDown={handleKeyDown}
            />

            {/* 줌인하면 보드로 보이는 불릿 표시 */}
            {node.viewMode === 'board' && (
              <span
                className="ml-2 flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-(--text-accent) bg-(--interactive-accent)/10 border border-(--interactive-accent)/20 select-none"
                title="줌인하면 보드로 표시됩니다"
              >
                <LayoutGrid className="w-3 h-3" />
                <span>보드</span>
              </span>
            )}

          </div>
        )}

        {/* 이 불릿에 딸린 파일 */}
        {!isDivider && node.file && <FileBlock nodeId={item.id} file={node.file} />}

        {hasNote && (
          <OutlineNote nodeId={item.id} note={node.note ?? ''} getRows={getNavigableNodes} />
        )}
      </div>
    </div>
  );
};

/** 트리가 바뀔 때마다 행 정보는 새로 만들어지므로, 담긴 값이 같으면 같은 행으로 본다. */
function isSameItem(a: FlattenedNode, b: FlattenedNode): boolean {
  return (
    a === b ||
    (a.node === b.node &&
      a.depth === b.depth &&
      a.parentId === b.parentId &&
      a.isAncestorCompleted === b.isAncestorCompleted &&
      a.path.length === b.path.length &&
      a.path.every((id, i) => id === b.path[i]))
  );
}

/** 이 줄의 내용이나 상태가 바뀐 때만 다시 그린다. 글자 하나를 고쳐도 나머지 줄은 그대로 둔다. */
export const OutlineRow = React.memo(
  OutlineRowView,
  (a, b) =>
    isSameItem(a.item, b.item) &&
    a.getNavigableNodes === b.getNavigableNodes &&
    a.isSelected === b.isSelected &&
    a.isDragging === b.isDragging &&
    a.dropPosition === b.dropPosition &&
    a.handlers === b.handlers &&
    a.inlineGhost === b.inlineGhost
);
