import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FileText, ListTree, Plus, Search, Sparkles, X } from "lucide-react";
import type { OutlineNode } from "@vibe/outliner/core";
import {
  OutlineBreadcrumb,
  OutlineEditorProvider,
  OutlineTree,
  createOutlineEditorStore,
} from "@vibe/outliner/editor";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, layout, openFile, settings, ui, useStore, vault } from "../app/store";
import { createMockupHost } from "../outline/outline-host";
import {
  getSavedScaffoldMirrorSeed,
  propagateMirrorUpdate,
  registerScaffoldMirrorBinding,
  saveScaffoldMirrorIds,
} from "../outline/mirror-registry";
import { jenniUi } from "./store";
import { triggerGhostAtCursor } from "./useInlineGhost";
import { markdownToScaffold, scaffoldToMarkdown } from "./scaffold-sync";
import { InteractiveGraphWidget } from "./InteractiveGraph";
import "../outline/outliner.css";

function serializeStructure(nodes: OutlineNode[]): string {
  return JSON.stringify(
    nodes.map((n) => [n.text, serializeStructure(n.children)]),
  );
}

function flattenIds(nodes: OutlineNode[]): string[] {
  const out: string[] = [];
  const walk = (list: OutlineNode[]) => {
    for (const n of list) {
      if (n.text.trim()) out.push(n.id);
      if (n.children.length) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

function useVaultVersion() {
  return useSyncExternalStore(
    useCallback((fn: () => void) => vault.subscribe(fn), []),
    () => vault.version,
  );
}

function useScaffoldPortalRoot(): () => HTMLElement {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(
    () => () => {
      ref.current?.remove();
      ref.current = null;
    },
    [],
  );
  return () => {
    if (!ref.current) {
      ref.current = document.createElement("div");
      ref.current.className = "vibe-outliner vibe-outliner-portal";
      document.body.appendChild(ref.current);
    }
    return ref.current;
  };
}

/**
 * Unified white left-of-editor panel:
 * - Top: Obsidian Docs INTERACTIVE GRAPH (Local/Global + Expand modal)
 * - Bottom: GitBook-style Outline/Library Scaffold powered by `@vibe/outliner`
 *   • Single-click a bullet → navigate/scroll to that heading (On this page behavior)
 *   • Double-click a bullet → enter inline edit mode
 *   • Drag / Tab / Shift+Tab → real-time two-way sync with Markdown sections & heading levels
 */
export function ScaffoldSidebar({ path }: { path: string }) {
  useVaultVersion();
  const j = useStore(jenniUi);
  const { cursorLine } = useStore(ui);
  const layoutState = useSyncExternalStore(layout.subscribe, layout.getState);
  void layoutState;

  const [tab, setTab] = useState<"outline" | "library">("outline");
  const [query, setQuery] = useState("");
  const treeHostRef = useRef<HTMLDivElement>(null);

  const loadFromVault = (filePath: string, prev?: OutlineNode[]) => {
    const f = filePath ? vault.getFileByPath(filePath) : null;
    const md = f && f.extension === "md" ? vault.read(f) : "";
    const seed = prev && prev.length > 0 ? prev : getSavedScaffoldMirrorSeed(filePath);
    return markdownToScaffold(md, seed);
  };

  const initial = useMemo(() => loadFromVault(path), [path]);
  const [nodes, setNodes] = useState<OutlineNode[]>(initial.nodes);

  const nodesRef = useRef<OutlineNode[]>(initial.nodes);
  const bodyByIdRef = useRef<Map<string, string>>(initial.bodyById);
  const preambleRef = useRef<string>(initial.preamble);
  const baseLevelRef = useRef<number>(initial.baseLevel);
  const lastWrittenRef = useRef<string | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;

  // Reset scaffold state when switching to a different file.
  useEffect(() => {
    const next = loadFromVault(path);
    nodesRef.current = next.nodes;
    bodyByIdRef.current = next.bodyById;
    preambleRef.current = next.preamble;
    baseLevelRef.current = next.baseLevel;
    lastWrittenRef.current = null;
    setNodes(next.nodes);
  }, [path]);

  // Reverse sync: Markdown editor edits → keep section bodies fresh and reflect heading edits in Scaffold.
  useEffect(() => {
    return vault.subscribe((e) => {
      if (e.type !== "modify" || e.file.path !== pathRef.current) return;
      const md = vault.read(e.file);
      if (lastWrittenRef.current !== null && md === lastWrittenRef.current) {
        lastWrittenRef.current = null;
        return;
      }
      const next = markdownToScaffold(md, nodesRef.current);
      bodyByIdRef.current = next.bodyById;
      preambleRef.current = next.preamble;
      baseLevelRef.current = next.baseLevel;
      if (serializeStructure(next.nodes) !== serializeStructure(nodesRef.current)) {
        nodesRef.current = next.nodes;
        setNodes(next.nodes);
      }
    });
  }, []);

  const syncScaffoldToVault = (nextRoots: OutlineNode[], fromMirror = false) => {
    const prevRoots = nodesRef.current;
    nodesRef.current = nextRoots;
    setNodes(nextRoots);

    const f = vault.getFileByPath(pathRef.current);
    if (f && f.extension === "md") {
      const curMd = vault.read(f);
      const fresh = markdownToScaffold(curMd, prevRoots);
      for (const [id, body] of fresh.bodyById.entries()) {
        bodyByIdRef.current.set(id, body);
      }
      preambleRef.current = fresh.preamble;

      const nextMd = scaffoldToMarkdown(
        nextRoots,
        bodyByIdRef.current,
        preambleRef.current,
        baseLevelRef.current,
      );
      if (nextMd !== curMd) {
        lastWrittenRef.current = nextMd;
        vault.modify(f, nextMd);
      }
    }

    saveScaffoldMirrorIds(pathRef.current, nextRoots);

    if (!fromMirror) {
      propagateMirrorUpdate(pathRef.current, nextRoots);
    }
  };

  // Register this Scaffold with the Workflowy Mirror registry so `.outline` ↔ Scaffold mirrors stay live-synced.
  useEffect(() => {
    return registerScaffoldMirrorBinding({
      path,
      getRoots: () => nodesRef.current,
      applyRoots: (next) => syncScaffoldToVault(next, true),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const getPortalRoot = useScaffoldPortalRoot();

  const { editor, host } = useMemo(() => {
    const editorStore = createOutlineEditorStore({
      getRoots: () => nodesRef.current,
      commitRoots: (next) => syncScaffoldToVault(next),
      setDefaultView: () => {},
    });
    const outlineHost = createMockupHost({
      getFile: () => vault.getFileByPath(path),
      getPortalRoot,
      getRoots: () => nodesRef.current,
      onCommitRoots: (next) => syncScaffoldToVault(next),
    });
    return { editor: editorStore, host: outlineHost };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  // Map each flattened scaffold node ID to its corresponding Markdown heading line for click-to-navigate + active highlight.
  const activeFile = path ? vault.getFileByPath(path) : null;
  const headings = activeFile && activeFile.extension === "md" ? vault.getHeadings(activeFile) : [];
  const flatNodeIds = useMemo(() => flattenIds(nodes), [nodes]);

  const activeNodeId = useMemo(() => {
    if (!headings.length || !flatNodeIds.length) return null;
    let idx = 0;
    headings.forEach((h, i) => {
      if (h.line <= cursorLine) idx = i;
    });
    return flatNodeIds[idx] ?? null;
  }, [headings, flatNodeIds, cursorLine]);

  // Reflect active heading highlight cleanly on the rendered outliner row without mutating outliner internals.
  useEffect(() => {
    const root = treeHostRef.current;
    if (!root) return;
    for (const el of root.querySelectorAll<HTMLElement>("[data-node-id].is-nav-active")) {
      el.classList.remove("is-nav-active");
    }
    if (activeNodeId) {
      const target = root.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(activeNodeId)}"]`);
      target?.classList.add("is-nav-active");
    }
  }, [activeNodeId, nodes, tab, j.promptDrawerOpen]);

  const scrollToNodeHeading = (nodeId: string) => {
    const idx = flatNodeIds.indexOf(nodeId);
    if (idx === -1) return;
    const h = headings[idx];
    if (h) activeEditor.api?.scrollToLine(h.line);
  };

  const handleTreeMouseDownCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    // Only intercept primary-button single click; let double-click (detail >= 2) enter edit mode.
    if (e.button !== 0 || e.detail >= 2) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Allow controls (bullet dot for drag/zoom, collapse chevron, ⋯ menu, + button) and links to work normally.
    if (target.closest("[data-row-control], button, a, input, textarea")) return;
    const rowEl = target.closest<HTMLElement>("[data-node-id]");
    const nodeId = rowEl?.dataset.nodeId;
    if (!nodeId) return;
    // If this node is already in edit mode, let normal caret placement / text selection happen.
    if (editor.getState().focusedNodeId === nodeId) return;
    // Single-click = navigate/scroll to that heading (On this page behavior) without entering edit mode.
    e.stopPropagation();
    e.preventDefault();
    scrollToNodeHeading(nodeId);
  };

  const handleTreeClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.detail >= 2) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest("[data-row-control], button, a, input, textarea")) return;
    const rowEl = target.closest<HTMLElement>("[data-node-id]");
    const nodeId = rowEl?.dataset.nodeId;
    if (!nodeId) return;
    if (editor.getState().focusedNodeId === nodeId) return;
    e.stopPropagation();
    e.preventDefault();
  };

  const handleTreeDoubleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest("[data-row-control], button")) return;
    const rowEl = target.closest<HTMLElement>("[data-node-id]");
    const nodeId = rowEl?.dataset.nodeId;
    if (!nodeId) return;
    e.stopPropagation();
    editor.getState().setFocus(nodeId);
  };

  const libraryFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vault
      .getFiles()
      .filter((f) => f.path !== path)
      .filter((f) => !q || f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q))
      .slice(0, 24);
  }, [path, query, layoutState]);

  const addRootSection = () => {
    const now = Date.now();
    const id = `sc-${now}`;
    const next: OutlineNode[] = [
      ...nodesRef.current,
      { id, text: "새 섹션", createdAt: now, updatedAt: now, children: [] },
    ];
    syncScaffoldToVault(next);
  };

  if (!j.promptDrawerOpen) return null;

  return (
    <aside className="gb-scaffold-sidebar" aria-label="스캐폴드 및 그래프 사이드바">
      {/* Top tabs: Outline | Library */}
      <div className="gb-scaffold-tabs">
        <div className="gb-scaffold-tab-group">
          <button
            type="button"
            className={cx("gb-scaffold-tab", tab === "outline" && "is-active")}
            onClick={() => setTab("outline")}
          >
            Outline
          </button>
          <button
            type="button"
            className={cx("gb-scaffold-tab", tab === "library" && "is-active")}
            onClick={() => setTab("library")}
          >
            Library
          </button>
        </div>
        <button
          type="button"
          className="jenni-panel-icon-btn"
          aria-label="사이드바 닫기"
          title="닫기"
          onClick={() => jenniUi.set({ promptDrawerOpen: false })}
        >
          <X size={14} />
        </button>
      </div>

      {/* Interactive Graph placed directly above Scaffold inside Outline tab */}
      {tab === "outline" && (
        <div className="gb-scaffold-graph-wrap">
          <InteractiveGraphWidget path={path} />
        </div>
      )}

      {/* Sub-header row: Scaffold / Vault Library + add button */}
      <div className="gb-scaffold-subhead">
        <span className="gb-scaffold-subhead-label">
          {tab === "outline" ? "Scaffold" : "Vault Library"}
        </span>
        {tab === "outline" && (
          <button
            type="button"
            className="jenni-panel-icon-btn"
            aria-label="새 섹션 추가"
            title="새 섹션 추가"
            onClick={addRootSection}
          >
            <Plus size={14} />
          </button>
        )}
      </div>

      {/* Compact search box */}
      <div className="gb-scaffold-search">
        <Search size={13} className="gb-scaffold-search-icon" />
        <input
          type="text"
          placeholder={tab === "outline" ? "Find sections..." : "Find files..."}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button type="button" className="gb-scaffold-search-clear" onClick={() => setQuery("")}>
            <X size={11} />
          </button>
        )}
      </div>

      {/* Main Body */}
      {tab === "outline" ? (
        <div
          ref={treeHostRef}
          className="gb-scaffold-tree-scroll"
          onMouseDownCapture={handleTreeMouseDownCapture}
          onClickCapture={handleTreeClickCapture}
          onDoubleClickCapture={handleTreeDoubleClickCapture}
          title="클릭: 이동 · 더블클릭: 이름 수정 · 드래그: 순서/계층 변경"
        >
          <div className="vibe-outliner gb-outliner-compact">
            <OutlineEditorProvider
              store={editor}
              host={host}
              rootNodes={nodes}
              defaultView="bullets"
            >
              <OutlineBreadcrumb className="mb-1 px-1.5" />
              <OutlineTree />
            </OutlineEditorProvider>
          </div>
        </div>
      ) : (
        <div className="gb-library-list">
          {libraryFiles.map((f) => (
            <button
              key={f.path}
              type="button"
              className="gb-library-item"
              data-hover-link={f.path}
              data-hover-source={path}
              data-hover-mod="false"
              onClick={() => openFile(f.path, "tab")}
              onContextMenu={(e) => {
                e.preventDefault();
                settings.set({ rightOpen: true });
                jenniUi.set({
                  rightPanelMode: "chat",
                  contextChips: [
                    ...jenniUi.get().contextChips.filter((c) => c.path !== f.path),
                    {
                      id: `chip-${Date.now()}`,
                      label: f.extension === "md" ? f.basename : f.name,
                      kind: f.extension === "pdf" ? "pdf" : "vault-file",
                      path: f.path,
                    },
                  ],
                });
                notice(`"${f.name}"을(를) AI 채팅 컨텍스트에 추가했습니다`);
              }}
            >
              {f.extension === "outline" ? (
                <ListTree size={13} className="gb-library-icon" />
              ) : (
                <FileText size={13} className="gb-library-icon" />
              )}
              <span className="gb-library-name">{f.extension === "md" ? f.basename : f.name}</span>
              {f.extension !== "md" && <span className="gb-library-ext">{f.extension.toUpperCase()}</span>}
            </button>
          ))}
        </div>
      )}

      {/* Subtle footer quick AI continue */}
      {tab === "outline" && (
        <div className="gb-scaffold-footer">
          <button
            type="button"
            className="gb-scaffold-action-btn"
            onClick={() => {
              const view = activeEditor.api?.getEditorView();
              if (view) {
                triggerGhostAtCursor();
              } else {
                notice("에디터에 커서를 두고 눌러 주세요");
              }
            }}
          >
            <Sparkles size={13} />
            <span>현재 위치 AI 이어쓰기</span>
          </button>
        </div>
      )}
    </aside>
  );
}
