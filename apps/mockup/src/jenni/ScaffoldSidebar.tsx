import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { EditorView } from "@codemirror/view";
import { ChevronRight, Plus, Search, WandSparkles, X } from "lucide-react";
import { getPath, type OutlineNode } from "@vibe/outliner/core";
import { setSectionZoom } from "@just-demo/editor";
import {
  OutlineBreadcrumb,
  OutlineEditorProvider,
  OutlineTree,
  createOutlineEditorStore,
} from "@vibe/outliner/editor";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, createStore, layout, settings, ui, useStore, vault, useLayoutState } from "../app/store";
import { createMockupHost } from "../outline/outline-host";
import {
  getSavedScaffoldMirrorSeed,
  propagateMirrorUpdate,
  registerScaffoldMirrorBinding,
  saveScaffoldMirrorIds,
} from "../outline/mirror-registry";
import { jenniUi } from "./store";
import { slotMemoStore, type SlotMemoRecord } from "./slot-memo-store";
import {
  autoStructureMarkdown,
  detectParagraphBlocks,
  markdownToScaffold,
  promoteLineToSection,
  scaffoldToMarkdown,
} from "./scaffold-sync";
import { InteractiveGraphWidget } from "./InteractiveGraph";
import { DocLibraryTab } from "./DocLibraryTab";
import { JenniNotesTab, requestZoomToNote } from "./JenniNotesTab";
import "../outline/outliner.css";

export interface SectionZoomCrumb {
  id: string | null;
  label: string;
}

export interface ActiveSectionZoom {
  path: string;
  fromLine: number;
  toLine: number;
  crumbs: SectionZoomCrumb[];
  zoomTo: (nodeId: string | null) => void;
}

export const sectionZoomStore = createStore<{
  active: ActiveSectionZoom | null;
  zoomNodeByPath: Record<string, string | null>;
}>({
  active: null,
  zoomNodeByPath: {},
});

/** Obsidian Zoom Plugin-style breadcrumb bar shown at the top of the Markdown editor when zoomed into a section. */
export function EditorZoomBreadcrumb({ path }: { path: string }) {
  const { active } = useStore(sectionZoomStore);
  if (!active || active.path !== path || active.crumbs.length <= 1) return null;

  return (
    <div className="ob-zoom-breadcrumb" role="navigation" aria-label="섹션 줌 경로">
      <div className="ob-zoom-breadcrumb-inner">
        <div className="ob-zoom-crumbs">
          {active.crumbs.map((c, idx) => {
            const isLast = idx === active.crumbs.length - 1;
            return (
              <span key={`${c.id ?? "root"}-${idx}`} className="ob-zoom-crumb-wrap">
                {idx > 0 && <ChevronRight size={13} className="ob-zoom-sep" />}
                {isLast ? (
                  <span className="ob-zoom-crumb is-current">{c.label}</span>
                ) : (
                  <button
                    type="button"
                    className="ob-zoom-crumb is-link"
                    onClick={() => active.zoomTo(c.id)}
                  >
                    {c.label}
                  </button>
                )}
              </span>
            );
          })}
        </div>
        <button
          type="button"
          className="ob-zoom-exit-btn"
          title="전체 문서로 돌아가기"
          onClick={() => active.zoomTo(null)}
        >
          전체 문서 보기
        </button>
      </div>
    </div>
  );
}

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
const SCAFFOLD_WIDTH_KEY = "vibe:scaffold-width-v1";
const DEFAULT_SCAFFOLD_WIDTH = 248;
const MIN_SCAFFOLD_WIDTH = 248;
const MAX_SCAFFOLD_WIDTH = 460;

function loadScaffoldWidth(): number {
  try {
    const raw = window.localStorage.getItem(SCAFFOLD_WIDTH_KEY);
    const n = raw ? Number(raw) : NaN;
    if (Number.isFinite(n) && n >= MIN_SCAFFOLD_WIDTH && n <= MAX_SCAFFOLD_WIDTH) return n;
  } catch {
    /* ignore */
  }
  return DEFAULT_SCAFFOLD_WIDTH;
}

const scaffoldTabStateByPath = new Map<
  string,
  { tab: "outline" | "library" | "notes"; focusedNoteId: string | null }
>();

const NO_HEADINGS: ReturnType<typeof vault.getHeadings> = [];

export const ScaffoldSidebar = memo(function ScaffoldSidebar({
  path,
  open = true,
  hideOutline = false,
  onClose,
}: {
  path: string;
  open?: boolean;
  /** True for `.outline` tabs where the outliner itself IS the scaffold (shows Library | Notes only). */
  hideOutline?: boolean;
  onClose?: () => void;
}) {
  const layoutState = useLayoutState();
  void layoutState;
  const vaultVer = useVaultVersion();

  const normalizeTab = useCallback(
    (t: "outline" | "library" | "notes" | undefined): "outline" | "library" | "notes" => {
      if (hideOutline) return t === "notes" ? "notes" : "library";
      return t ?? "outline";
    },
    [hideOutline],
  );

  const savedSidebar = scaffoldTabStateByPath.get(path);
  const [tab, setTabState] = useState<"outline" | "library" | "notes">(() =>
    normalizeTab(savedSidebar?.tab),
  );
  const [focusedNoteId, setFocusedNoteIdState] = useState<string | null>(savedSidebar?.focusedNoteId ?? null);
  const [libAddNonce, setLibAddNonce] = useState(0);
  const [noteAddNonce, setNoteAddNonce] = useState(0);

  const setTab = useCallback(
    (next: "outline" | "library" | "notes") => {
      const safe = normalizeTab(next);
      setTabState(safe);
      const cur = scaffoldTabStateByPath.get(path);
      scaffoldTabStateByPath.set(path, { tab: safe, focusedNoteId: cur?.focusedNoteId ?? null });
    },
    [path, normalizeTab],
  );

  const setFocusedNoteId = useCallback(
    (next: string | null) => {
      setFocusedNoteIdState(next);
      const cur = scaffoldTabStateByPath.get(path);
      scaffoldTabStateByPath.set(path, { tab: cur?.tab ?? tab, focusedNoteId: next });
    },
    [path, tab],
  );

  useEffect(() => {
    const saved = scaffoldTabStateByPath.get(path);
    setTabState(normalizeTab(saved?.tab));
    setFocusedNoteIdState(saved?.focusedNoteId ?? null);
  }, [path, normalizeTab]);

  useEffect(() => {
    const onOpenDetail = (e: Event) => {
      const d = (e as CustomEvent<{ slotId?: string; path?: string; zoom?: boolean }>).detail;
      if (!d?.slotId) return;
      if (d.path && d.path !== path) return;
      // Fold far-left file explorer first when space is tight so the Notes sidebar opens cleanly.
      if (settings.get().leftOpen && (window.innerWidth < 1600 || layout.getGroups().length > 1)) {
        settings.set({ leftOpen: false });
      }
      // Always force-open this tab's inner sidebar when user explicitly clicks "메모 보기".
      for (const g of layout.getGroups()) {
        for (const t of g.tabs) {
          if (t.view.path === path && t.view.scaffoldOpen === false) {
            layout.updateViewState(t.id, { scaffoldOpen: true });
          }
        }
      }
      if (d.zoom) {
        requestZoomToNote(path, d.slotId);
      }
      setTab("notes");
      setFocusedNoteId(d.slotId);
    };
    window.addEventListener("jenni:open-note-detail", onOpenDetail);
    return () => window.removeEventListener("jenni:open-note-detail", onOpenDetail);
  }, [path, setTab, setFocusedNoteId]);
  const [query, setQuery] = useState("");
  const treeHostRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const [sidebarWidth, setSidebarWidth] = useState<number>(loadScaffoldWidth);
  const [resizing, setResizing] = useState(false);

  const computeMaxWidth = useCallback(() => {
    const thirdViewport = Math.floor(window.innerWidth / 3);
    const parentW = asideRef.current?.parentElement?.clientWidth ?? window.innerWidth;
    // Always preserve comfortable writing space inside the editor pane even when split + AI chat are open
    const maxFromPane = Math.max(MIN_SCAFFOLD_WIDTH, parentW - 300);
    return Math.max(
      MIN_SCAFFOLD_WIDTH,
      Math.min(MAX_SCAFFOLD_WIDTH, thirdViewport, maxFromPane),
    );
  }, []);

  // Auto-clamp if window resizes or split pane narrows. The observer reports after layout is done,
  // so reading the width does not force one.
  useEffect(() => {
    const parent = asideRef.current?.parentElement;
    if (!parent) return;
    const clampNow = () => {
      if (!parent.clientWidth) return; // hidden tab
      const maxW = computeMaxWidth();
      setSidebarWidth((w) => (w > maxW ? maxW : w));
    };
    const ro = new ResizeObserver(clampNow);
    ro.observe(parent);
    window.addEventListener("resize", clampNow);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", clampNow);
    };
  }, [computeMaxWidth, open]);

  const startResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = sidebarWidth;
    setResizing(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (ev: MouseEvent) => {
      const maxW = computeMaxWidth();
      const next = Math.max(MIN_SCAFFOLD_WIDTH, Math.min(maxW, Math.round(startW + (ev.clientX - startX))));
      setSidebarWidth(next);
    };
    const onUp = () => {
      setResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      setSidebarWidth((cur) => {
        try {
          window.localStorage.setItem(SCAFFOLD_WIDTH_KEY, String(cur));
        } catch {
          /* ignore */
        }
        return cur;
      });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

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

  // Reverse sync: Markdown editor edits → keep section bodies fresh and reflect heading edits in Scaffold (debounced).
  useEffect(() => {
    let timer: number | null = null;
    const off = vault.subscribe((e) => {
      if (e.type !== "modify" || e.file.path !== pathRef.current) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        const f = vault.getFileByPath(pathRef.current);
        if (!f) return;
        const md = vault.read(f);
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
      }, 260);
    });
    return () => {
      off();
      if (timer !== null) window.clearTimeout(timer);
    };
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
    if (hideOutline) return;
    return registerScaffoldMirrorBinding({
      path,
      getRoots: () => nodesRef.current,
      applyRoots: (next) => syncScaffoldToVault(next, true),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, hideOutline]);

  const getPortalRoot = useScaffoldPortalRoot();

  const { editor, host } = useMemo(() => {
    const editorStore = createOutlineEditorStore({
      getRoots: () => nodesRef.current,
      commitRoots: (next) => syncScaffoldToVault(next),
      setDefaultView: () => {},
    });
    const savedZoomNode = sectionZoomStore.get().zoomNodeByPath[path] ?? null;
    if (savedZoomNode) {
      editorStore.getState().setZoom(savedZoomNode);
    }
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
  const headings = activeFile && activeFile.extension === "md" ? vault.getHeadings(activeFile) : NO_HEADINGS;
  const flatNodeIds = useMemo(() => flattenIds(nodes), [nodes]);

  // Which heading the cursor is under: the sidebar is drawn again when this changes, not on every line.
  const activeHeadingIdx = useStore(ui, ({ cursorLine }) => {
    const list = activeFile && activeFile.extension === "md" ? vault.getHeadings(activeFile) : NO_HEADINGS;
    let idx = 0;
    list.forEach((h, i) => {
      if (h.line <= cursorLine) idx = i;
    });
    return idx;
  });
  const activeNodeId = headings.length ? (flatNodeIds[activeHeadingIdx] ?? null) : null;

  // Sync Scaffold zoom (activeRootId) with CodeMirror 6 section hoisting + Obsidian Zoom breadcrumb bar.
  const activeRootId = useSyncExternalStore(
    useCallback((fn: () => void) => editor.subscribe(fn), [editor]),
    () => editor.getState().activeRootId,
  );
  const prevZoomRootRef = useRef<string | null>(sectionZoomStore.get().zoomNodeByPath[path] ?? null);

  useEffect(() => {
    const view = activeEditor.api?.getEditorView();
    const zoomChanged = prevZoomRootRef.current !== (activeRootId ?? null);
    prevZoomRootRef.current = activeRootId ?? null;

    const prevMap = sectionZoomStore.get().zoomNodeByPath;
    if ((prevMap[path] ?? null) !== (activeRootId ?? null)) {
      sectionZoomStore.set({
        zoomNodeByPath: { ...prevMap, [path]: activeRootId ?? null },
      });
    }

    if (!activeRootId) {
      if (view) view.dispatch({ effects: setSectionZoom.of(null) });
      if (sectionZoomStore.get().active?.path === path) {
        sectionZoomStore.set({ active: null });
      }
      return;
    }

    const idx = flatNodeIds.indexOf(activeRootId);
    const startHeading = idx >= 0 ? headings[idx] : null;
    if (!startHeading) {
      if (view) view.dispatch({ effects: setSectionZoom.of(null) });
      return;
    }

    // Section spans from startHeading.line through the line before the next heading of same or higher level.
    let endLine: number | null = null;
    for (let i = idx + 1; i < headings.length; i++) {
      if (headings[i].level <= startHeading.level) {
        endLine = headings[i].line - 1;
        break;
      }
    }

    const applyZoomToEditor = (scrollToTop: boolean) => {
      const v = activeEditor.api?.getEditorView();
      if (!v) return;
      const doc = v.state.doc;
      const fromLine = Math.max(1, Math.min(startHeading.line, doc.lines));
      const toLine = Math.max(fromLine, Math.min(endLine ?? doc.lines, doc.lines));
      v.dispatch({
        effects: setSectionZoom.of({ fromLine, toLine }),
        ...(scrollToTop ? { selection: { anchor: doc.line(fromLine).from } } : {}),
      });
      if (scrollToTop) {
        const scroller = v.dom.closest<HTMLElement>(".view-scroller");
        if (scroller) scroller.scrollTop = 0;
        v.scrollDOM.scrollTop = 0;
      }
    };

    applyZoomToEditor(zoomChanged);
    const timer = window.setTimeout(() => applyZoomToEditor(zoomChanged), 100);

    const trail = getPath(nodes, activeRootId);
    const docLabel = activeFile?.basename ?? path;
    const totalLines = activeEditor.api?.getEditorView()?.state.doc.lines ?? Number.MAX_SAFE_INTEGER;
    const fromLine = Math.max(1, startHeading.line);
    const toLine = Math.max(fromLine, endLine ?? totalLines);
    sectionZoomStore.set({
      active: {
        path,
        fromLine,
        toLine,
        crumbs: [
          { id: null, label: docLabel },
          ...trail.map((n) => ({ id: n.id, label: n.text || "제목 없음" })),
        ],
        zoomTo: (nodeId) => editor.getState().setZoom(nodeId),
      },
    });

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRootId, path, nodes]);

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
  }, [activeNodeId, nodes, tab, open]);

  const scrollToNodeHeading = (nodeId: string) => {
    const idx = flatNodeIds.indexOf(nodeId);
    if (idx === -1) return;
    const h = activeFile && vault.getHeadings(activeFile)[idx];
    if (h) activeEditor.api?.scrollToLine(h.line);
  };

  const handleTreeMouseDownCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    // Only intercept primary-button single press; let double-click (detail >= 2) enter edit mode.
    if (e.button !== 0 || e.detail >= 2) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Allow controls (bullet dot for drag/zoom, collapse chevron, ⋯ menu, + button, selection bar) and links to work normally.
    if (target.closest("[data-row-control], button, a, input, textarea")) return;
    const rowEl = target.closest<HTMLElement>("[data-node-id]");
    const nodeId = rowEl?.dataset.nodeId;
    if (!nodeId) return;
    // If this node is already in edit mode, let normal caret placement / text selection happen.
    if (editor.getState().focusedNodeId === nodeId) return;
    // Prevent focusing contentEditable & native text selection on single-click/drag,
    // while letting the event reach OutlineTree's useRowSelection for drag multi-select & Shift/Ctrl+click!
    e.preventDefault();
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
    // If user just drag-selected or Shift/Ctrl-selected multiple bullets, keep selection instead of navigating.
    if (e.shiftKey || e.ctrlKey || e.metaKey || editor.getState().selectedNodeIds.length > 0) return;
    e.stopPropagation();
    e.preventDefault();
    scrollToNodeHeading(nodeId);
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

  const applyDocChange = (nextMd: string) => {
    const f = vault.getFileByPath(path);
    if (!f) return;
    const view = activeEditor.api?.getEditorView();
    if (view && layout.getActiveTab()?.view.path === path) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: nextMd },
        userEvent: "input.auto-outline",
      });
    } else {
      vault.modify(f, nextMd);
    }
  };

  const handleAutoStructure = () => {
    const f = vault.getFileByPath(path);
    if (!f) return;
    const cur = vault.read(f);
    const { next, addedCount } = autoStructureMarkdown(cur);
    if (addedCount === 0 || next === cur) {
      notice("이미 아웃라인 구조가 잡혀 있거나 분할할 단락이 없습니다");
      return;
    }
    applyDocChange(next);
    notice(`섹션 ${addedCount}개를 자동으로 잡았습니다 (Ctrl+Z로 되돌리기)`);
  };

  const handlePromoteParagraph = (lineNo: number) => {
    const f = vault.getFileByPath(path);
    if (!f) return;
    const cur = vault.read(f);
    const next = promoteLineToSection(cur, lineNo);
    if (next !== cur) {
      applyDocChange(next);
      notice("아웃라인 섹션으로 추가했습니다");
    }
  };

  const fallbackParagraphs = useMemo(() => {
    if (hideOutline || tab !== "outline" || nodes.length > 0) return [];
    const f = vault.getFileByPath(path);
    if (!f) return [];
    const all = detectParagraphBlocks(vault.read(f));
    const q = query.trim().toLowerCase();
    return q
      ? all.filter((b) => b.preview.toLowerCase().includes(q) || b.suggestedTitle.toLowerCase().includes(q))
      : all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hideOutline, tab, nodes.length, path, query, vaultVer]);

  const sMemos = useStore(slotMemoStore);
  const totalPageSlots = useMemo(
    () => sMemos.slots.filter((sl) => sl.pagePath === path && !sl.resolved).length,
    [sMemos.slots, path],
  );

  const jumpToSlotLine = (slot: SlotMemoRecord) => {
    const view = activeEditor.api?.getEditorView();
    if (!view) return;
    let targetLine = slot.lineNo;
    const full = view.state.doc.toString();
    const latestRev = [...slot.revisions].reverse().find((r) => r.draftText.trim().length > 0);
    const latestDraft = latestRev?.draftText ?? "";
    const needle = (latestDraft || slot.anchorSnippet || "").slice(0, 20).trim();
    if (needle.length >= 6) {
      const idx = full.indexOf(needle);
      if (idx >= 0) targetLine = view.state.doc.lineAt(idx).number;
    }
    const clamped = Math.max(1, Math.min(targetLine, view.state.doc.lines));
    const line = view.state.doc.line(clamped);
    view.dispatch({
      selection: { anchor: line.to },
      effects: EditorView.scrollIntoView(line.from, { y: "center" }),
    });
    window.dispatchEvent(
      new CustomEvent("jenni:highlight-slot-line", {
        detail: { path, lineNo: clamped, slotId: slot.id },
      }),
    );
    return clamped;
  };

  if (!open) return null;

  const effectiveWidth = Math.min(sidebarWidth, computeMaxWidth());

  return (
    <aside
      ref={asideRef}
      className={cx("gb-scaffold-sidebar", resizing && "is-resizing")}
      style={{ width: effectiveWidth, flexBasis: effectiveWidth }}
      aria-label="스캐폴드 및 그래프 사이드바"
    >
      {/* Top tabs: Outline (md only) | Library | Notes */}
      <div className="gb-scaffold-tabs">
        <div className="gb-scaffold-tab-group">
          {!hideOutline && (
            <button
              type="button"
              className={cx("gb-scaffold-tab", tab === "outline" && "is-active")}
              onClick={() => setTab("outline")}
            >
              Outline
            </button>
          )}
          <button
            type="button"
            className={cx("gb-scaffold-tab", tab === "library" && "is-active")}
            onClick={() => setTab("library")}
          >
            Library
          </button>
          <button
            type="button"
            className={cx("gb-scaffold-tab", tab === "notes" && "is-active")}
            onClick={() => setTab("notes")}
          >
            Context{totalPageSlots > 0 ? ` (${totalPageSlots})` : ""}
          </button>
        </div>
        <button
          type="button"
          className="jenni-panel-icon-btn"
          aria-label="사이드바 닫기"
          title="닫기"
          onClick={() => (onClose ? onClose() : jenniUi.set({ promptDrawerOpen: false }))}
        >
          <X size={14} />
        </button>
      </div>

      {/* Interactive Graph placed directly above Scaffold inside Outline tab */}
      {!hideOutline && tab === "outline" && (
        <div className="gb-scaffold-graph-wrap">
          <InteractiveGraphWidget path={path} />
        </div>
      )}

      {/* Unified Sub-header row across all 3 tabs: Scaffold / Library / Notes + right-aligned actions */}
      <div className="gb-scaffold-subhead">
        <span className="gb-scaffold-subhead-label">
          {tab === "outline" ? "Scaffold" : tab === "library" ? "Library" : "Section Context"}
        </span>
        <div className="gb-scaffold-subhead-actions">
          {tab === "outline" && (
            <button
              type="button"
              className="jenni-panel-icon-btn"
              aria-label="문서 구조 자동 잡기"
              title="문서 단락을 분석해 자동으로 아웃라인 섹션 잡기"
              onClick={handleAutoStructure}
            >
              <WandSparkles size={13} />
            </button>
          )}
          <button
            type="button"
            className="jenni-panel-icon-btn"
            aria-label={
              tab === "outline" ? "새 섹션 추가" : tab === "library" ? "자료 추가" : "현재 커서 위치에 새 메모 추가"
            }
            title={
              tab === "outline"
                ? "새 섹션 추가"
                : tab === "library"
                  ? "자료 추가 (볼트 · 로컬 파일 · 웹 링크 · 하이라이트)"
                  : "현재 커서 위치에 새 메모 추가 (Alt+\\)"
            }
            onClick={() => {
              if (tab === "outline") addRootSection();
              else if (tab === "library") setLibAddNonce((n) => n + 1);
              else setNoteAddNonce((n) => n + 1);
            }}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>

      {/* Compact search box (Outline & Library) */}
      {tab !== "notes" && (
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
      )}

      {/* Main Body */}
      {!hideOutline && tab === "outline" ? (
        <div
          ref={treeHostRef}
          className="gb-scaffold-tree-scroll"
          onMouseDownCapture={handleTreeMouseDownCapture}
          onClickCapture={handleTreeClickCapture}
          onDoubleClickCapture={handleTreeDoubleClickCapture}
          title="클릭: 이동 · 더블클릭: 이름 수정 · 드래그: 순서/계층 변경"
        >
          {nodes.length === 0 ? (
            <div className="gb-outline-fallback">
              <div className="gb-outline-fallback-card">
                <div className="gb-outline-fallback-desc">
                  제목(H1~H3)이 없는 문서입니다. 단락 흐름을 자동으로 아웃라인으로 잡을 수 있어요.
                </div>
                <button
                  type="button"
                  className="gb-outline-auto-btn"
                  onClick={handleAutoStructure}
                >
                  <WandSparkles size={13} />
                  <span>자동으로 아웃라인 잡기</span>
                </button>
              </div>
              {fallbackParagraphs.length > 0 && (
                <div className="gb-outline-para-list">
                  <div className="gb-outline-para-head">
                    <span>감지된 단락 ({fallbackParagraphs.length})</span>
                  </div>
                  {fallbackParagraphs.map((blk) => (
                    <div
                      key={blk.lineNo}
                      className="gb-outline-para-row"
                      onClick={() => activeEditor.api?.scrollToLine(blk.lineNo)}
                      title={`${blk.lineNo}번째 줄로 이동`}
                    >
                      <span className="gb-outline-para-dot" />
                      <span className="gb-outline-para-text">{blk.preview}</span>
                      <button
                        type="button"
                        className="gb-outline-para-promote"
                        title="이 단락을 아웃라인 섹션으로 승격"
                        aria-label="이 단락을 아웃라인 섹션으로 승격"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePromoteParagraph(blk.lineNo);
                        }}
                      >
                        <Plus size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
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
          )}
        </div>
      ) : tab === "notes" ? (
        <JenniNotesTab
          path={path}
          focusedNoteId={focusedNoteId}
          createNoteNonce={noteAddNonce}
          onSelectNoteId={setFocusedNoteId}
          onJumpToSlot={jumpToSlotLine}
        />
      ) : (
        <DocLibraryTab path={path} query={query} addTriggerNonce={libAddNonce} />
      )}
      <div
        className="gb-scaffold-resizer"
        role="separator"
        aria-orientation="vertical"
        title="드래그해 너비 조절 (더블클릭: 기본 너비)"
        onMouseDown={startResize}
        onDoubleClick={() => {
          setSidebarWidth(DEFAULT_SCAFFOLD_WIDTH);
          try {
            window.localStorage.setItem(SCAFFOLD_WIDTH_KEY, String(DEFAULT_SCAFFOLD_WIDTH));
          } catch {
            /* ignore */
          }
        }}
      />
    </aside>
  );
});
