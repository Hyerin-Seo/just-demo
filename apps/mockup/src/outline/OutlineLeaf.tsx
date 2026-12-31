/**
 * An .outline file in a tab — the plugin's OutlineFileView + OutlineFileApp.
 *
 * Each tab keeps its own document store (the file's content) and editor store (zoom, focus,
 * selection). Edits go straight back to the vault; changes made elsewhere (another tab,
 * an embed) are read back in unless they are our own.
 */
import { useEffect, useMemo, useRef, useState, type FC } from "react";
import { useStore as useZustand } from "zustand";
import { findNode, generateNodeId, type OutlineNode, type ViewMode } from "@vibe/outliner/core";
import {
  OutlineBoard,
  OutlineEditorProvider,
  OutlineHeader,
  OutlineTree,
  createOutlineEditorStore,
  useOutlineView,
  type OutlineHost,
} from "@vibe/outliner/editor";
import type { TFile } from "@just-demo/vault";
import { layout, vault } from "../app/store";
import { notice } from "@just-demo/ui";
import {
  clearActiveHarvestDrag,
  harvestToLibrary,
  hasHarvestDrag,
  readHarvestDragPayload,
  saveClipImageToVault,
} from "../jenni/doc-library-store";
import { OutlineReferencesSection } from "../jenni/EditorChrome";
import { OutlineInteractiveLayer } from "../jenni/OutlineInteractiveLayer";
import { createMockupHost } from "./outline-host";
import { propagateMirrorUpdate } from "./mirror-registry";
import {
  createOutlineDocumentStore,
  describeProblem,
  readOutlineText,
  renameOutlineFile,
  writeOutlineText,
  type OutlineDocumentStore,
} from "./outline-document";
import "./outliner.css";

const OutlineBody: FC<{ forced?: ViewMode }> = ({ forced }) => {
  const { view } = useOutlineView();
  return (forced ?? view) === "board" ? <OutlineBoard /> : <OutlineTree />;
};

/** The portal for the outliner's menus and dialogs, scoped so its styles apply. */
function usePortalRoot(): () => HTMLElement {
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

interface Session {
  outline: OutlineDocumentStore;
  editor: ReturnType<typeof createOutlineEditorStore>;
  host: OutlineHost;
  /** Text we wrote last; a vault change with exactly this text is our own. */
  lastWritten: { current: string | null };
}

/**
 * Document + editor stores for one outline file, kept in step with the vault.
 * `debounceMs` > 0 batches saves (embeds use 300ms, like the plugin's useEmbedFileSync).
 */
function useOutlineSession(file: TFile, debounceMs: number): Session {
  const fileRef = useRef(file);
  fileRef.current = file;
  const getPortalRoot = usePortalRoot();
  const session = useMemo<Session>(() => {
    const outline = createOutlineDocumentStore();
    const lastWritten = { current: null as string | null };
    let timer = 0;
    const flush = () => {
      timer = 0;
      const { project } = outline.getState();
      const f = fileRef.current;
      if (!project || !vault.getFileByPath(f.path)) return;
      propagateMirrorUpdate(f.path, project.rootNodes);
      const text = writeOutlineText(project, f.basename);
      lastWritten.current = text;
      if (vault.read(f) !== text) vault.modify(f, text);
    };
    const update = (patch: {
      rootNodes?: OutlineNode[];
      defaultView?: ViewMode;
    }) => {
      const { project } = outline.getState();
      if (!project) return;
      outline.setState({
        project: { ...project, ...patch, updatedAt: Date.now() },
      });
      if (debounceMs <= 0) return flush();
      clearTimeout(timer);
      timer = window.setTimeout(flush, debounceMs);
    };
    const editor = createOutlineEditorStore({
      getRoots: () => outline.getState().project?.rootNodes ?? [],
      commitRoots: (rootNodes) => update({ rootNodes }),
      setDefaultView: (defaultView) => update({ defaultView }),
    });
    const host = createMockupHost({
      getFile: () => fileRef.current,
      getPortalRoot,
      getRoots: () => outline.getState().project?.rootNodes ?? [],
      onCommitRoots: (rootNodes) => update({ rootNodes }),
    });
    (outline as unknown as { flush: () => void }).flush = () =>
      timer && (clearTimeout(timer), flush());
    return { outline, editor, host, lastWritten };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.path]);

  // Read the file, and read it again when someone else changes it.
  useEffect(() => {
    const load = () => {
      const f = vault.getFileByPath(fileRef.current.path);
      if (!f) return;
      const text = vault.read(f);
      if (text === session.lastWritten.current) return;
      session.outline.setState(readOutlineText(text, f.basename), true);
      // A bullet we were zoomed into may be gone now.
      const { activeRootId, setZoom } = session.editor.getState();
      if (
        activeRootId &&
        !findNode(
          session.outline.getState().project?.rootNodes ?? [],
          activeRootId,
        )
      )
        setZoom(null);
    };
    load();
    const off = vault.subscribe((e) => {
      if (e.type === "modify" && e.file.path === fileRef.current.path) load();
    });
    return () => {
      off();
      (session.outline as unknown as { flush: () => void }).flush();
    };
  }, [session]);
  return session;
}

export function OutlineLeaf({
  tabId,
  path,
  zoom,
  nonce,
}: {
  tabId: string;
  path: string;
  zoom?: string | null;
  nonce?: number;
}) {
  const file = vault.getFileByPath(path)!;
  const { outline, editor, host } = useOutlineSession(file, 320);
  const { project, problem } = useZustand(outline);
  const [, force] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);

  // Zoom is part of the tab's state: it survives reloads and back/forward, like the plugin's getState().
  useEffect(() => {
    const roots = outline.getState().project?.rootNodes ?? [];
    const want = zoom ?? null;
    if (want && !findNode(roots, want)) return;
    if (editor.getState().activeRootId !== want)
      editor.getState().setZoom(want);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, nonce, project ? 1 : 0]);
  useEffect(
    () =>
      editor.subscribe((s, prev) => {
        if (s.activeRootId !== prev.activeRootId)
          layout.updateViewState(tabId, { zoom: s.activeRootId ?? null });
      }),
    [editor, tabId],
  );

  if (problem) {
    return (
      <div className="vibe-outliner">
        <div className="px-6 py-10 text-sm text-(--text-muted)">
          <p className="font-medium text-(--text-normal)">
            {describeProblem(problem)}
          </p>
          <p className="mt-1">
            파일은 그대로 두었습니다. 내용을 바꾸지 않습니다.
          </p>
        </div>
      </div>
    );
  }
  if (!project) return null;
  const handleHarvestDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!hasHarvestDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleHarvestDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const clip = readHarvestDragPayload(e.dataTransfer);
    if (!clip) return;
    e.preventDefault();
    e.stopPropagation();
    clearActiveHarvestDrag();

    const now = Date.now();
    const savedImgPath = clip.thumbnailDataUrl
      ? saveClipImageToVault(clip.thumbnailDataUrl, clip.title || "pdf-clip")
      : null;
    const cleanExcerpt = (clip.excerpt || clip.title).replace(/\s*\n+\s*/g, " ").trim();
    const citeLabel = clip.sourceRef
      ? `(${clip.sourceRef.replace(/\s*·\s*p\./i, ", p.")})`
      : "";
    const bulletText = `${cleanExcerpt}${citeLabel ? ` ${citeLabel}` : ""}`;
    const newNode: OutlineNode = {
      id: generateNodeId(),
      nodeType: "quote",
      text: bulletText,
      children: [],
      ...(savedImgPath ? { file: { target: savedImgPath } } : {}),
      createdAt: now,
      updatedAt: now,
    };

    const targetRowEl = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-node-id]");
    const targetNodeId = targetRowEl?.dataset.nodeId;
    const curProject = outline.getState().project;
    if (curProject) {
      let inserted = false;
      const insertInto = (nodes: OutlineNode[]): OutlineNode[] =>
        nodes.map((n) => {
          if (targetNodeId && n.id === targetNodeId) {
            inserted = true;
            return { ...n, isFolded: false, children: [...n.children, newNode], updatedAt: now };
          }
          if (n.children.length > 0) {
            const sub = insertInto(n.children);
            if (inserted) return { ...n, children: sub };
          }
          return n;
        });
      const nextRoots = targetNodeId ? insertInto(curProject.rootNodes) : curProject.rootNodes;
      const finalRoots = inserted ? nextRoots : [...curProject.rootNodes, newNode];
      vault.modify(file, writeOutlineText({ ...curProject, rootNodes: finalRoots, updatedAt: now }, file.basename));
    }

    harvestToLibrary(
      {
        kind: clip.kind,
        origin: "user",
        title: clip.title,
        insertText: clip.insertText,
        meta: clip.sourceRef ? `발췌 · ${clip.sourceRef}` : "발췌 하이라이트",
        excerpt: clip.excerpt,
        path: clip.path,
        url: clip.url,
        page: clip.page,
        sourceRef: clip.sourceRef,
        thumbnailDataUrl: clip.thumbnailDataUrl,
      },
      { targetDocPath: path, silent: true },
    );
    notice("발췌 내용을 아웃라인과 라이브러리에 추가했습니다.");
  };

  return (
    <div
      className="outline-view"
      ref={shellRef}
      onDragOver={handleHarvestDragOver}
      onDrop={handleHarvestDrop}
    >
      <div className="vibe-outliner">
        <OutlineEditorProvider
          store={editor}
          host={host}
          rootNodes={project.rootNodes}
          defaultView={project.defaultView}
        >
          <div className="max-w-5xl w-full mx-auto px-6 pt-4 pb-20 flex flex-col">
            <OutlineHeader
              rootTitle={file.basename}
              onUpdateRootTitle={(next) => {
                if (renameOutlineFile(vault, file, next) === "conflict")
                  force((n) => n + 1);
              }}
              rootPlaceholder="아웃라인 제목"
              zoomPlaceholder="불릿 제목"
              showViewToggle={false}
            />
            <OutlineBody />
            <OutlineReferencesSection path={path} />
          </div>
        </OutlineEditorProvider>
      </div>
      <OutlineInteractiveLayer path={path} shellRef={shellRef} />
    </div>
  );
}

/** Bullets ↔ board for the zoomed bullet, or the file's default view (the plugin's toggleViewMode). */
export function toggleOutlineViewMode(path: string) {
  const f = vault.getFileByPath(path);
  if (!f) return;
  const state = readOutlineText(vault.read(f), f.basename);
  if (!state.project) return;
  const zoomId = (layout.getActiveTab()?.view.zoom as string | null) ?? null;
  const project = state.project;
  const zoomed = zoomId ? findNode(project.rootNodes, zoomId) : null;
  const current: ViewMode =
    zoomed?.viewMode ?? project.defaultView ?? "bullets";
  const next: ViewMode = current === "bullets" ? "board" : "bullets";
  const setMode = (nodes: OutlineNode[]): OutlineNode[] =>
    nodes.map((n) =>
      n.id === zoomed?.id
        ? { ...n, viewMode: next }
        : { ...n, children: setMode(n.children) },
    );
  const updated = zoomed
    ? { ...project, rootNodes: setMode(project.rootNodes) }
    : { ...project, defaultView: next };
  vault.modify(
    f,
    writeOutlineText({ ...updated, updatedAt: Date.now() }, f.basename),
  );
}

/** `![[x.outline]]` / `![[x.outline#id]]` and ```vibe-outline blocks — the plugin's OutlineInline. */
export function OutlineInline({
  path,
  zoomNodeId,
  viewMode,
  maxHeight = "500px",
}: {
  path: string;
  zoomNodeId?: string;
  viewMode?: ViewMode;
  maxHeight?: string;
}) {
  const file = vault.getFileByPath(path)!;
  const { outline, editor, host } = useOutlineSession(file, 300);
  const { project, problem } = useZustand(outline);
  useEffect(() => {
    if (
      zoomNodeId &&
      project &&
      findNode(project.rootNodes, zoomNodeId) &&
      !editor.getState().activeRootId
    )
      editor.getState().setZoom(zoomNodeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomNodeId, project ? 1 : 0]);
  if (problem || !project) {
    return problem ? (
      <div className="vibe-outliner">
        <div className="p-3 text-xs text-rose-400 border border-rose-950/40 rounded-lg bg-rose-950/20">
          아웃라인을 열 수 없습니다: {file.name}
        </div>
      </div>
    ) : null;
  }
  // The scope class sits on a wrapper: scoped utilities (".vibe-outliner .border") only match inside it.
  return (
    <div className="vibe-outliner">
      <div
        className="my-2 p-3 rounded-lg border border-(--background-modifier-border) bg-(--background-primary) flex flex-col min-w-0 text-left"
        style={{ maxHeight, overflowY: "auto", textAlign: "left" }}
        // Keys and clicks belong to the outliner, not to the note around it.
        onKeyDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <OutlineEditorProvider
          store={editor}
          host={host}
          rootNodes={project.rootNodes}
          defaultView={viewMode ?? project.defaultView}
        >
          <div className="flex flex-col min-w-0">
            <OutlineHeader
              rootTitle={file.basename}
              onUpdateRootTitle={(t) => void renameOutlineFile(vault, file, t)}
              rootPlaceholder="아웃라인 제목"
              zoomPlaceholder="불릿 제목"
              showViewToggle={false}
            />
            <OutlineBody forced={viewMode} />
          </div>
        </OutlineEditorProvider>
      </div>
    </div>
  );
}
