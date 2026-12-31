/**
 * @file useRowSelection.ts
 * @description 마우스 및 키보드로 여러 불릿을 다중 선택하고 조작하는 선택 훅
 *
 * - 한 줄 안에서 끌면 평소처럼 글자가 선택되고, 다른 줄로 넘어가는 순간부터 "불릿 단위 선택"으로 바뀐다.
 * - Shift+클릭은 마지막으로 누른 줄부터 그 줄까지를 고른다.
 * - 다중 선택 상태에서 동작하는 전역 키보드 인터랙션:
 *   - Tab / Shift+Tab: 선택된 노드들 일괄 들여쓰기 / 내어쓰기
 *   - Ctrl+Enter / Cmd+Enter: 선택된 노드들 일괄 완료 토글
 *   - Delete / Backspace: 선택된 노드들 묶음 삭제
 *   - Ctrl+C / Cmd+C: 마크다운 들여쓰기 텍스트로 클립보드 복사
 *   - Ctrl+X / Cmd+X: 클립보드 복사 후 삭제 (잘라내기)
 *   - ArrowUp / ArrowDown: 선택 해제 후 첫/마지막 노드 기준으로 포커스 이동
 *   - Ctrl+A / Cmd+A: 전체 불릿 선택
 *   - Esc: 선택 해제
 * - 마우스 클릭 시 선택 해제 및 해당 줄로의 안전한 포커스 복원
 */

import { type MouseEvent as ReactMouseEvent, useCallback, useEffect, useRef } from 'react';
import {
  type FlattenedNode,
  type NodeId,
  getNextFocusId,
} from '../../core';

import { useEditorApi, useEditorStore, useEditorWindow, useOutlineHost } from '../session/context';
import { useOutlineClipboard } from './useOutlineClipboard';

function rowIdOf(element: Element | null): NodeId | null {
  return element?.closest<HTMLElement>('[data-row-id]')?.dataset.rowId ?? null;
}

function nearestRowIdAtY(treeEl: HTMLElement | null, clientY: number): NodeId | null {
  if (!treeEl) return null;
  const rowEls = treeEl.querySelectorAll<HTMLElement>('[data-row-id]');
  let bestId: NodeId | null = null;
  let bestDist = Infinity;
  for (const el of rowEls) {
    const r = el.getBoundingClientRect();
    if (clientY >= r.top && clientY <= r.bottom) {
      return el.dataset.rowId ?? null;
    }
    const dist = clientY < r.top ? r.top - clientY : clientY - r.bottom;
    if (dist < bestDist) {
      bestDist = dist;
      bestId = el.dataset.rowId ?? null;
    }
  }
  return bestDist <= 36 ? bestId : null;
}

export function useRowSelection(flattenedNodes: FlattenedNode[]) {
  const selectNodes = useEditorStore((s) => s.selectNodes);
  const clearSelection = useEditorStore((s) => s.clearSelection);
  const hasSelection = useEditorStore((s) => s.selectedNodeIds.length > 0);
  const store = useEditorStore((s) => s);
  const { copyNodes, cutNodes, pasteFromDataTransfer, pasteFromClipboard } = useOutlineClipboard();
  const api = useEditorApi();
  const host = useOutlineHost();
  const win = useEditorWindow();

  const anchorId = useRef<NodeId | null>(null);
  // 끄는 도중에도 항상 최신 줄 순서를 본다.
  const rows = useRef(flattenedNodes);
  useEffect(() => {
    rows.current = flattenedNodes;
  }, [flattenedNodes]);

  const selectRange = useCallback(
    (fromId: NodeId, toId: NodeId) => {
      const ids = rows.current.map((n) => n.id);
      const from = ids.indexOf(fromId);
      const to = ids.indexOf(toId);
      if (from === -1 || to === -1) return;
      selectNodes(ids.slice(Math.min(from, to), Math.max(from, to) + 1));
    },
    [selectNodes]
  );

  const handleMouseDown = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      // 불릿 점·화살표·손잡이·메뉴 같은 조작 요소는 선택을 건드리지 않는다.
      if (target.closest('[data-row-control]')) return;

      const treeEl = e.currentTarget;
      const rowId = rowIdOf(target) ?? nearestRowIdAtY(treeEl, e.clientY);
      if (e.shiftKey && anchorId.current && rowId) {
        e.preventDefault();
        selectRange(anchorId.current, rowId);
        return;
      }

      // Ctrl/Cmd + 클릭: 개별 불릿 다중 선택 토글
      if ((e.ctrlKey || e.metaKey) && rowId) {
        e.preventDefault();
        const cur = api.getState().selectedNodeIds;
        const next = cur.includes(rowId) ? cur.filter((id) => id !== rowId) : [...cur, rowId];
        selectNodes(next);
        anchorId.current = rowId;
        return;
      }

      // 이미 선택이 있는 상태에서 Shift/Ctrl 없이 누르면 선택 해제 및 포커스 정상화
      if (hasSelection) {
        clearSelection();
        if (rowId && !e.defaultPrevented) {
          store.setFocus(rowId, 0);
        }
      }

      anchorId.current = rowId;
      if (!rowId) return;

      let isSelectingRows = false;
      const previousUserSelect = win.document.body.style.userSelect;

      const handleMove = (ev: MouseEvent) => {
        const direct = rowIdOf(win.document.elementFromPoint(ev.clientX, ev.clientY));
        const current = direct ?? nearestRowIdAtY(treeEl, ev.clientY);
        if (!current || !anchorId.current) return;
        // 같은 줄 안에서는 글자 선택으로 둔다.
        if (!isSelectingRows && current === anchorId.current) return;

        if (!isSelectingRows) {
          isSelectingRows = true;
          win.document.body.style.userSelect = 'none';
          if (win.document.activeElement instanceof HTMLElement) win.document.activeElement.blur();
        }
        win.getSelection()?.removeAllRanges();
        ev.preventDefault();
        selectRange(anchorId.current, current);
      };

      const handleUp = () => {
        win.document.body.style.userSelect = previousUserSelect;
        win.removeEventListener('mousemove', handleMove);
        win.removeEventListener('mouseup', handleUp);
      };

      win.addEventListener('mousemove', handleMove);
      win.addEventListener('mouseup', handleUp);
    },
    [api, clearSelection, hasSelection, selectNodes, selectRange, store, win]
  );

  // 고른 상태에서 전역 키보드 오케스트레이션
  useEffect(() => {
    if (!hasSelection) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const active = win.document.activeElement;
      // 1. 트리 외부의 실제 텍스트 입력창(옵시디언 검색창, 커맨드 팔레트 등)에 포커스가 있는 경우에만 차단하고 선택 해제
      const isExternalTyping =
        active instanceof HTMLElement &&
        active !== win.document.body &&
        !active.closest('[data-outline-tree]') &&
        (active.isContentEditable || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');

      if (isExternalTyping) {
        clearSelection();
        return;
      }

      const isModifier = e.ctrlKey || e.metaKey;
      const selectedIds = api.getState().selectedNodeIds;
      if (selectedIds.length === 0) return;

      // 1. Esc: 선택 해제
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        clearSelection();
        return;
      }

      // 2. Tab / Shift+Tab: 선택된 노드들 일괄 들여쓰기 / 내어쓰기
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          store.outdentNodes(selectedIds);
        } else {
          store.indentNodes(selectedIds);
        }
        return;
      }

      // 3. Ctrl+Enter: 일괄 완료/미완료 토글
      if (e.key === 'Enter' && isModifier && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        store.setNodesCompleted(selectedIds);
        return;
      }

      // 4. Delete / Backspace: 묶음 삭제
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        store.deleteNodes(selectedIds);
        store.clearSelection();
        return;
      }

      // 5. Ctrl+C: 선택된 노드들을 클립보드로 복사
      if (isModifier && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        e.stopPropagation();
        void copyNodes(selectedIds);
        return;
      }

      // 6. Ctrl+X: 잘라내기 (확인창 없이 복사 후 즉시 삭제 - 이전 불릿 포커스 및 Undo 지원)
      if (isModifier && e.key.toLowerCase() === 'x') {
        e.preventDefault();
        e.stopPropagation();
        const firstId = selectedIds[0];
        const prevFocusId = getNextFocusId(rows.current, firstId, 'up');
        void copyNodes(selectedIds).then(() => {
          store.deleteNodes(selectedIds);
          store.clearSelection();
          if (prevFocusId) {
            store.setFocus(prevFocusId, 0);
          }
        });
        return;
      }

      // 7. Ctrl+V: 다중 선택 영역 대체 붙여넣기
      if (isModifier && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        e.stopPropagation();
        void pasteFromClipboard(selectedIds[0], selectedIds);
        return;
      }

      // 8. Ctrl+Z: 실행 취소 (Undo)
      if (isModifier && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        store.undo();
        return;
      }

      // 9. Ctrl+Y 또는 Ctrl+Shift+Z: 다시 실행 (Redo)
      if (
        isModifier &&
        ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')
      ) {
        e.preventDefault();
        e.stopPropagation();
        store.redo();
        return;
      }

      // 10. Alt+ArrowUp: 선택된 불릿들 위로 이동
      if (e.key === 'ArrowUp' && e.altKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        store.moveNodesStep(selectedIds, 'up');
        return;
      }

      // 11. Alt+ArrowDown: 선택된 불릿들 아래로 이동
      if (e.key === 'ArrowDown' && e.altKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        store.moveNodesStep(selectedIds, 'down');
        return;
      }

      // 12. ArrowUp: 선택 해제 후 첫 번째 선택 불릿의 이전 불릿(또는 첫 불릿)으로 포커스
      if (e.key === 'ArrowUp' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        const firstId = selectedIds[0];
        const targetId = getNextFocusId(rows.current, firstId, 'up') ?? firstId;
        clearSelection();
        store.setFocus(targetId, 0);
        return;
      }

      // 13. ArrowDown: 선택 해제 후 마지막 선택 불릿의 다음 불릿(또는 마지막 불릿)으로 포커스
      if (e.key === 'ArrowDown' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        const lastId = selectedIds[selectedIds.length - 1];
        const targetId = getNextFocusId(rows.current, lastId, 'down') ?? lastId;
        clearSelection();
        store.setFocus(targetId, 0);
        return;
      }

      // 12. Ctrl+A: 전체 노드 선택
      if (isModifier && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        e.stopPropagation();
        const allIds = rows.current.map((n) => n.id);
        selectNodes(allIds);
        return;
      }

      // 13. Ctrl+L: 호스트 기본 선택 액션(예: AI 채팅에 추가)
      if (isModifier && e.key.toLowerCase() === 'l') {
        const primaryAction = host.selectionBarActions?.(selectedIds).find((a) => a.primary);
        if (primaryAction) {
          e.preventDefault();
          e.stopPropagation();
          primaryAction.run(selectedIds);
          if (!primaryAction.keepSelection) clearSelection();
          return;
        }
      }
    };

    const handlePaste = (e: ClipboardEvent) => {
      const active = win.document.activeElement;
      const isExternalTyping =
        active instanceof HTMLElement &&
        active !== win.document.body &&
        !active.closest('[data-outline-tree]') &&
        (active.isContentEditable || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
      if (isExternalTyping) return;

      const selectedIds = api.getState().selectedNodeIds;
      if (selectedIds.length === 0) return;
      const targetId = selectedIds[0];

      if (e.clipboardData) {
        e.preventDefault();
        e.stopPropagation();
        void pasteFromDataTransfer(targetId, e.clipboardData, selectedIds);
      }
    };

    // 2. 아웃라이너 외부 클릭 또는 포커스 아웃 시 선택 자동 해제
    const handleOutsidePointerDown = (e: MouseEvent) => {
      const target = e.target;
      if (target instanceof Element && !target.closest('[data-outline-tree]')) {
        clearSelection();
      }
    };

    const handleBlur = () => {
      clearSelection();
    };

    // 옵시디언 전역 핫키 가로채기보다 먼저 발동하도록 capture 모드 사용
    win.addEventListener('keydown', handleKeyDown, true);
    win.addEventListener('paste', handlePaste, true);
    win.addEventListener('mousedown', handleOutsidePointerDown);
    win.addEventListener('blur', handleBlur);
    return () => {
      win.removeEventListener('keydown', handleKeyDown, true);
      win.removeEventListener('paste', handlePaste, true);
      win.removeEventListener('mousedown', handleOutsidePointerDown);
      win.removeEventListener('blur', handleBlur);
    };
  }, [hasSelection, clearSelection, copyNodes, cutNodes, pasteFromClipboard, pasteFromDataTransfer, selectNodes, store, api, win]);


  return { handleMouseDown };
}
