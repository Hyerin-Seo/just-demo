/**
 * @file OutlineTree.tsx
 * @description 평탄화된 아웃라인 노드들을 렌더링하는 컨테이너 컴포넌트
 * - 노드 메뉴·이동 대화상자·선택 막대는 트리 전체에 하나씩만 두고, 대상에 맞춰 띄운다.
 * - 끌어 놓기와 여러 불릿 선택의 상태도 여기서 한 번만 만들어 모든 행에 내려준다.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { type NodeId, flattenTree } from '../../core';
import { useEditorStore, useEditorWindow, useOutlineHost, useOutlineRoots } from '../session/context';
import { OutlineRow, type OutlineRowHandlers } from './OutlineRow';
import { OutlineInlineTable } from './OutlineInlineTable';
import { OutlineContextMenu } from './OutlineContextMenu';
import { OutlineMoveDialog } from './OutlineMoveDialog';
import { OutlineSelectionBar } from './OutlineSelectionBar';
import { useContextMenu } from '../model/useContextMenu';
import { useDragAndDrop, getActiveOutlineDrag, clearActiveOutlineDrag } from '../model/useDragAndDrop';
import { OUTLINE_DRAG_MIME, type ExternalOutlineDragPayload } from '../session/host';
import { useRowSelection } from '../model/useRowSelection';
import { getCaretCharacterOffsetWithin } from '../model/useKeyOrchestrator';
import { useFileAttach } from '../attachments/useFileAttach';
import { Plus } from 'lucide-react';

const noGhostSubscribe = () => () => {};

/** 받는 값이 없으므로, 바깥 화면이 다시 그려져도 불릿이나 편집 상태가 바뀔 때만 다시 그린다. */
export const OutlineTree: React.FC = React.memo(function OutlineTree() {
  const rootNodes = useOutlineRoots();
  const activeRootId = useEditorStore((s) => s.activeRootId);
  const selectedNodeIds = useEditorStore((s) => s.selectedNodeIds);
  const addBulletAtEnd = useEditorStore((s) => s.addBulletAtEnd);
  const clearSelection = useEditorStore((s) => s.clearSelection);
  const store = useEditorStore((s) => s);
  const host = useOutlineHost();
  const win = useEditorWindow();
  // 인라인 AI 제안(고스트) 변경 시 트리 행을 리렌더하기 위한 구독
  useSyncExternalStore(
    host.subscribeInlineGhost ?? noGhostSubscribe,
    () => host.getInlineGhostVersion?.() ?? 0
  );

  const { canAttach, isDraggingFile, dropOnTree } = useFileAttach();
  const { menu, menuRef, openMenu, closeMenu } = useContextMenu();
  const { dragIds, dropTarget, startDrag, dragOverRow, dropOnRow, endDrag } = useDragAndDrop();
  const [moveSourceIds, setMoveSourceIds] = useState<NodeId[] | null>(null);

  // 줌인 상태에 맞춘 평탄화 노드 목록 계산
  const flattenedNodes = useMemo(() => {
    return flattenTree(rootNodes, activeRootId);
  }, [rootNodes, activeRootId]);

  // 구분선에는 글자 입력 칸이 없으므로, 키보드로 오갈 때는 건너뛴다.
  const navigableNodes = useMemo(
    () => flattenedNodes.filter((n) => n.node.nodeType !== 'divider'),
    [flattenedNodes]
  );
  const navigableRef = useRef(navigableNodes);
  navigableRef.current = navigableNodes;
  const getNavigableNodes = useCallback(() => navigableRef.current, []);

  const { handleMouseDown } = useRowSelection(flattenedNodes);

  // 단일 불릿 편집 중에도 옵시디언 전역 핫키 가로채기보다 먼저 발동하도록 capture 모드 사용
  useEffect(() => {
    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      // 다중 선택 상태는 useRowSelection 에서 별도로 처리
      if (store.selectedNodeIds.length > 0) return;

      const active = win.document.activeElement;
      if (!(active instanceof HTMLElement)) return;

      const rowEl = active.closest<HTMLElement>('[data-node-id]');
      if (!rowEl) return;

      const nodeId = rowEl.dataset.nodeId;
      if (!nodeId) return;

      const isModifier = e.ctrlKey || e.metaKey;

      // 1. Ctrl+Enter: 완료/미완료 토글
      if (e.key === 'Enter' && isModifier && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        store.toggleCompleted(nodeId);
        return;
      }

      // 2. Alt+ArrowUp / Alt+ArrowDown: 불릿 순서 이동
      if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        const caretPos = getCaretCharacterOffsetWithin(active);
        const direction = e.key === 'ArrowUp' ? 'up' : 'down';
        store.setFocus(nodeId, caretPos);
        const moved = store.moveNodesStep([nodeId], direction);
        if (moved) {
          win.requestAnimationFrame(() => {
            active.focus();
            store.setFocus(nodeId, caretPos);
          });
        }
        return;
      }
    };

    win.addEventListener('keydown', handleCaptureKeyDown, true);
    return () => win.removeEventListener('keydown', handleCaptureKeyDown, true);
  }, [win, store]);

  const handlers = useMemo<OutlineRowHandlers>(
    () => ({
      openMenu,
      startDrag,
      dragOverRow,
      dropOnRow,
      endDrag,
    }),
    [openMenu, startDrag, dragOverRow, dropOnRow, endDrag]
  );

  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);
  const draggingSet = useMemo(() => new Set(dragIds ?? []), [dragIds]);

  // 메뉴가 열린 사이 대상 불릿이 사라졌다면(삭제·추출) 메뉴도 띄우지 않는다.
  const menuItem = menu ? flattenedNodes.find((n) => n.id === menu.nodeId) : undefined;
  // 여러 개를 골라 둔 상태에서 그중 하나의 메뉴를 열면 묶음 전체가 대상이다.
  const menuTargetIds = menuItem
    ? selectedSet.has(menuItem.id)
      ? selectedNodeIds
      : [menuItem.id]
    : [];

  // 트리 빈 영역에 파일이나 다른 아웃라인의 불릿을 끌어다 놓으면 맨 아래에 추가한다.
  const handleContainerDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dragIds && host.onExternalOutlineDrop && (getActiveOutlineDrag() || e.dataTransfer.types.includes(OUTLINE_DRAG_MIME))) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      return;
    }
    if (canAttach && isDraggingFile(e)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleContainerDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dragIds && host.onExternalOutlineDrop) {
      let payload = getActiveOutlineDrag();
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
        host.onExternalOutlineDrop(payload, null, 'after', {
          altKey: e.altKey,
          clientX: e.clientX,
          clientY: e.clientY,
        });
        clearActiveOutlineDrag();
        return;
      }
    }
    if (canAttach && isDraggingFile(e)) {
      e.preventDefault();
      void dropOnTree(e);
    }
  };

  return (
    // 줄 사이 간격은 여기 한 곳에서 정한다. 옵시디언의 목록 간격 변수를 따르고, 없으면(독립 앱) 같은 기본값을 쓴다.
    // 각 줄은 글자 한 줄의 높이에 이 간격을 위아래로 더한 만큼만 차지한다.
    <div
      data-outline-tree
      className="flex flex-col py-2 [--outline-line-gap:var(--list-spacing,0.075em)]"
      onMouseDown={handleMouseDown}
      onDragOver={handleContainerDragOver}
      onDrop={handleContainerDrop}
    >
      {flattenedNodes.length === 0 ? (
        <button
          type="button"
          data-row-control
          onClick={() => addBulletAtEnd()}
          className="self-start flex items-center gap-1.5 mx-2 px-2 py-1.5 rounded text-xs text-(--text-faint) hover:text-(--text-normal) hover:bg-(--background-modifier-hover) transition-colors cursor-pointer"
          title="하위 항목 추가"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>하위 항목 추가</span>
        </button>
      ) : (
        <>
          {flattenedNodes.map((item) => {
            const inlineGhost = host.renderInlineGhost?.({
              id: item.id,
              depth: item.depth,
              text: item.node.text,
            });
            const isEmpty = item.node.text.trim().length === 0;
            const isInlineDiff = Boolean(inlineGhost && host.isInlineDiff?.(item.id));
            return (
              <React.Fragment key={item.id}>
                <OutlineRow
                  item={item}
                  getNavigableNodes={getNavigableNodes}
                  isSelected={selectedSet.has(item.id)}
                  isDragging={item.path.some((id) => draggingSet.has(id))}
                  dropPosition={dropTarget?.targetId === item.id ? dropTarget.position : null}
                  handlers={handlers}
                  inlineGhost={isEmpty || isInlineDiff ? inlineGhost : undefined}
                />
                {item.node.viewMode === 'table' && !item.isFolded && item.hasChildren && (
                  <OutlineInlineTable node={item.node} depth={item.depth} />
                )}
                {!isEmpty && !isInlineDiff && inlineGhost && (
                  <div
                    className="group/row flex items-start relative rounded leading-[1.7] text-sm"
                    style={{ paddingLeft: `${(item.depth + 1) * 24}px` }}
                    data-outline-ghost-row={item.id}
                  >
                    <div
                      className="absolute top-0 bottom-0 w-[1px] bg-(--background-modifier-border) pointer-events-none"
                      style={{ left: `${item.depth * 24 + 46}px` }}
                    />
                    <div className="h-[1lh] mt-(--outline-line-gap) flex items-center">
                      <div data-row-control className="flex items-center gap-0.5 shrink-0 select-none">
                        <span className="w-4 h-4" />
                        <span className="w-4 h-4" />
                        <span className="w-5 h-5 flex items-center justify-center">
                          <span className="w-1.5 h-1.5 rounded-full bg-(--text-faint)" />
                        </span>
                      </div>
                    </div>
                    <div className="flex-1 min-w-0 py-(--outline-line-gap) px-1.5" data-outline-ghost>
                      {inlineGhost}
                    </div>
                  </div>
                )}
              </React.Fragment>
            );
          })}

          {/* 목록 맨 아래: 새 불릿 추가 */}
          <button
            type="button"
            data-row-control
            onClick={() => addBulletAtEnd()}
            className="self-start mt-1 ml-9 w-6 h-6 flex items-center justify-center rounded-full text-(--text-faint) hover:text-(--text-normal) hover:bg-(--background-modifier-hover) transition-colors cursor-pointer"
            title="새 불릿 추가"
          >
            <Plus className="w-4 h-4" />
          </button>
        </>
      )}

      {menu && menuItem && (
        <OutlineContextMenu
          item={menuItem}
          targetIds={menuTargetIds}
          x={menu.x}
          y={menu.y}
          menuRef={menuRef}
          onClose={closeMenu}
          onRequestMove={setMoveSourceIds}
        />
      )}

      {moveSourceIds && (
        <OutlineMoveDialog sourceIds={moveSourceIds} onClose={() => setMoveSourceIds(null)} />
      )}

      {selectedNodeIds.length > 0 && (
        <OutlineSelectionBar
          selectedIds={selectedNodeIds}
          onRequestMove={setMoveSourceIds}
          onClear={clearSelection}
        />
      )}
    </div>
  );
});
