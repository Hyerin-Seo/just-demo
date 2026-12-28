/**
 * @file context.tsx
 * @description 편집 화면 하나를 감싸는 공급자와, 그 안의 컴포넌트가 쓰는 접근 훅
 *
 * 호스트는 "스캐폴드의 지금 내용(rootNodes·defaultView)", "편집 상태 스토어", "호스트 창구" 셋을 넘긴다.
 * 내용은 호스트가 주인이라 props 로 받고, 바뀔 때마다 호스트가 다시 넘겨준다.
 */

import React, { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import type { OutlineNode, ViewMode } from '../../core';
import type { EditorViewState, OutlineEditorState, OutlineEditorStore } from './editorStore';
import type { OutlineHost } from './host';

interface OutlineEditorContextValue {
  store: OutlineEditorStore;
  host: OutlineHost;
}

interface OutlineContentContextValue {
  rootNodes: OutlineNode[];
  defaultView: ViewMode | undefined;
}

// 둘로 나눈 까닭: 내용은 글자 하나마다 바뀐다. 한 줄은 창구와 스토어만 읽으므로, 다른 줄의 글자가 바뀌어도 그대로 둔다.
const OutlineEditorContext = createContext<OutlineEditorContextValue | null>(null);
const OutlineContentContext = createContext<OutlineContentContextValue | null>(null);

interface OutlineEditorProviderProps {
  store: OutlineEditorStore;
  host: OutlineHost;
  rootNodes: OutlineNode[];
  defaultView?: ViewMode;
  children: React.ReactNode;
}

export const OutlineEditorProvider: React.FC<OutlineEditorProviderProps> = ({
  store,
  host,
  rootNodes,
  defaultView,
  children,
}) => {
  const editor = useMemo(() => ({ store, host }), [store, host]);
  const content = useMemo(() => ({ rootNodes, defaultView }), [rootNodes, defaultView]);
  return (
    <OutlineEditorContext.Provider value={editor}>
      <OutlineContentContext.Provider value={content}>{children}</OutlineContentContext.Provider>
    </OutlineEditorContext.Provider>
  );
};

function useOutlineContentContext(): OutlineContentContextValue {
  const value = useContext(OutlineContentContext);
  if (!value) throw new Error('OutlineEditorProvider 안에서만 쓸 수 있습니다.');
  return value;
}

function useOutlineEditorContext(): OutlineEditorContextValue {
  const value = useContext(OutlineEditorContext);
  if (!value) throw new Error('OutlineEditorProvider 안에서만 쓸 수 있습니다.');
  return value;
}

/** 편집 상태의 일부를 구독한다. */
export function useEditorStore<T>(selector: (state: OutlineEditorState) => T): T {
  return useStore(useOutlineEditorContext().store, selector);
}

const noSubscribe = () => () => {};

/** 이 불릿이 있는 곳의 수 (불릿 자신 포함). 호스트가 미러를 모르면 1 이다. */
export function useMirrorCount(nodeId: string): number {
  const { host } = useOutlineEditorContext();
  return useSyncExternalStore(
    host.subscribeMirrors ?? noSubscribe,
    () => host.mirrorCount?.(nodeId) ?? 1
  );
}

/** 구독하지 않고 그때그때의 편집 상태를 읽을 때 쓴다. (이벤트 처리 안에서) */
export function useEditorApi(): OutlineEditorStore {
  return useOutlineEditorContext().store;
}

/** 편집 동작만 쓸 때. 동작은 바뀌지 않으므로, 포커스나 선택이 바뀌어도 다시 그리지 않는다. */
export function useEditorActions(): Omit<OutlineEditorState, keyof EditorViewState> {
  const api = useEditorApi();
  return useMemo(() => api.getState(), [api]);
}

/** 지금 스캐폴드의 불릿 트리 */
export function useOutlineRoots(): OutlineNode[] {
  return useOutlineContentContext().rootNodes;
}

/** 지금 스캐폴드의 기본 보기 방식 */
export function useOutlineDefaultView(): ViewMode | undefined {
  return useOutlineContentContext().defaultView;
}

export function useOutlineHost(): OutlineHost {
  return useOutlineEditorContext().host;
}

/** 편집 화면이 지금 떠 있는 창 */
export function useEditorWindow(): Window {
  return useOutlineEditorContext().host.getPortalRoot().ownerDocument.defaultView ?? window;
}
