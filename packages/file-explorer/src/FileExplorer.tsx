import { memo, useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";
import {
  ArrowUpNarrowWide,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Crosshair,
  FilePlus2,
  FolderInput,
  FolderPlus,
  Link,
  PanelRight,
  Pencil,
  SquarePen,
  SquareSplitHorizontal,
  Trash2,
  LocateFixed,
  X,
} from "lucide-react";
import { basename, dirname, isSameOrDescendant, joinPath, type TFile, type Vault } from "@just-demo/vault";
import { DRAG_MIME, cx, dragManager, isModEvent, isOsFileDrag, notice, openConfirm, openMenu, openSuggest, startFileDrag, type MenuItem } from "@just-demo/ui";
import { ExplorerModel, SORT_ORDERS, type Row } from "./model";

/** dataTransfer type used for internal drags (also understood by the tab layout and editor). */
export { DRAG_MIME };

export type OpenMode = "current" | "tab" | "split";

export interface FileExplorerProps {
  vault: Vault;
  model: ExplorerModel;
  /** Path of the file shown in the active tab, highlighted with "is-active". */
  activePath: string | null;
  onOpen: (path: string, mode: OpenMode) => void;
  /** Called after "New note" creates a file. Defaults to opening it in the current tab. */
  onCreateNote?: (path: string) => void;
  /** Ask before deleting (Obsidian's "Confirm file deletion" setting). Default true. */
  confirmDelete?: boolean;
  onConfirmDeleteChange?: (confirm: boolean) => void;
  /** Extensions the app can open; others are dimmed ("is-unsupported"), as in Obsidian. */
  isSupported?: (extension: string) => boolean;
  /**
   * Files dragged in from the operating system onto a folder (or the empty area = vault root).
   * Obsidian copies them into that folder.
   */
  /**
   * Files dropped from the desktop. A dropped folder is copied with its contents, as in Obsidian:
   * `subfolders[i]` is where `files[i]` sat inside it ("Photos/2024"), "" for loose files.
   */
  onImportFiles?: (files: File[], folderPath: string, subfolders: string[]) => void;
  /** Extra items for a folder's menu (plugins add "New …" entries here, e.g. "새 아웃라인"). */
  folderMenuItems?: (folderPath: string) => MenuItem[];
  /** Optional extra action buttons rendered at the end of `.nav-buttons-container`. */
  headerActions?: React.ReactNode;
  /** Optional slot rendered directly below the header/zoom bar and above the file tree. */
  topSlot?: React.ReactNode;
  /** Optional path highlighted by an external guide/probe (adds `.is-probe-target`). */
  highlightedPath?: string | null;
  /** Optional set of candidate paths spotlighted by Probe (non-matching rows are dimmed). */
  spotlightPaths?: ReadonlySet<string> | null;
  /** Called when clicking a spotlighted candidate row; return true to intercept default open/toggle. */
  onSpotlightClick?: (path: string) => boolean;
}

/** Follow the list of files. New contents of a file only matter when the list is sorted by modified time. */
function useVault(vault: Vault, model: ExplorerModel) {
  const version = useRef(0);
  return useSyncExternalStore(
    useCallback(
      (fn: () => void) =>
        vault.subscribe((e) => {
          if (e.type === "modify" && !model.getState().sortOrder.startsWith("byModified")) return;
          version.current++;
          fn();
        }),
      [vault, model],
    ),
    () => version.current,
  );
}

export function FileExplorer(props: FileExplorerProps) {
  const { vault, model, activePath, onOpen } = props;
  useVault(vault, model);
  const state = useSyncExternalStore(model.subscribe, model.getState);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragSources = useRef<string[]>([]);
  const expandTimer = useRef<{ path: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const rows = model.rows();

  /* keep model in sync with vault renames/deletes */
  useEffect(
    () =>
      vault.subscribe((e) => {
        if (e.type === "rename") model.onRename(e.oldPath, e.file.path);
        if (e.type === "delete") model.onDelete(e.path);
      }),
    [vault, model],
  );

  /* auto-reveal the active file */
  useEffect(() => {
    if (state.autoReveal && activePath && vault.getAbstractFileByPath(activePath)) model.reveal(activePath, false);
  }, [state.autoReveal, activePath, vault, model]);
  useEffect(() => {
    if (!state.autoReveal || !activePath) return;
    containerRef.current?.querySelector(`[data-path="${cssEscape(activePath)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [state.autoReveal, activePath, rows.length]);

  /* keep the keyboard focus row visible */
  useEffect(() => {
    if (state.focused === null) return;
    containerRef.current?.querySelector(`[data-path="${cssEscape(state.focused)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [state.focused]);

  /* ---------------- actions ---------------- */

  const targetFolderForNew = (): string => {
    const f = state.focused ?? activePath;
    if (!f) return state.zoomRoot;
    if (state.zoomRoot && !isSameOrDescendant(f, state.zoomRoot)) return state.zoomRoot;
    const e = vault.getAbstractFileByPath(f);
    if (!e) return state.zoomRoot;
    return e.kind === "folder" ? e.path : dirname(e.path);
  };

  const newNote = (folder = targetFolderForNew()) => {
    const path = vault.getAvailablePathInFolder(folder, "Untitled", "md");
    const file = vault.create(path, "");
    if (folder) model.reveal(file.path, true);
    (props.onCreateNote ?? ((p: string) => onOpen(p, "current")))(file.path);
  };

  const newFolder = (folder = targetFolderForNew()) => {
    const path = vault.getAvailablePathInFolder(folder, "Untitled", "");
    vault.createFolder(path);
    model.reveal(path, true);
    model.startRename(path);
  };

  const duplicate = (path: string) => {
    const f = vault.getFileByPath(path);
    if (!f) return;
    const copyPath = vault.getAvailablePathInFolder(dirname(f.path), f.basename, f.extension);
    vault.copy(f, copyPath);
    onOpen(copyPath, "current");
  };

  const remove = async (paths: string[]) => {
    const existing = paths.filter((p) => vault.getAbstractFileByPath(p));
    if (!existing.length) return;
    if (props.confirmDelete !== false) {
      const label =
        existing.length === 1
          ? `Are you sure you want to delete "${displayName(existing[0])}"?`
          : `Are you sure you want to delete these ${existing.length} files?`;
      const res = await openConfirm({
        title: existing.length === 1 ? (vault.getFolderByPath(existing[0]) ? "Delete folder" : "Delete file") : "Delete files",
        message: (
          <>
            <p style={{ margin: 0 }}>{label}</p>
            <p style={{ margin: "8px 0 0", color: "var(--text-muted)" }}>It will be moved to the vault's trash, the hidden ".trash" folder.</p>
          </>
        ),
        confirmText: "Delete",
        warning: true,
        checkbox: "Don't ask again",
      });
      if (!res.ok) return;
      if (res.checked) props.onConfirmDeleteChange?.(false);
    }
    for (const p of existing) {
      try {
        vault.trash(p);
      } catch (err) {
        notice(String((err as Error).message));
      }
    }
    model.clearSelection();
  };

  const moveTo = (paths: string[]) => {
    const folders = vault.getAllFolders(true).filter((f) => paths.every((p) => model.canDrop([p], f.path)));
    openSuggest({
      placeholder: "Type a folder",
      items: folders.map((f) => ({ id: f.path, text: f.path === "" ? "/" : f.path })),
      instructions: [
        { command: "↑↓", purpose: "to navigate" },
        { command: "↵", purpose: "to move" },
        { command: "esc", purpose: "to dismiss" },
      ],
      onChoose: (item) => doMove(paths, item.id),
    });
  };

  const doMove = (paths: string[], folder: string) => {
    for (const p of paths) {
      try {
        vault.move(p, folder);
      } catch (err) {
        notice(String((err as Error).message));
      }
    }
    if (folder) model.reveal(joinPath(folder, basename(paths[0])), false);
  };

  const commitRename = (path: string, value: string) => {
    const entry = vault.getAbstractFileByPath(path);
    model.cancelRename();
    if (!entry) return;
    const trimmed = value.trim();
    // The field holds the basename; the extension is kept (Obsidian behaviour).
    const newName = entry.kind === "file" && entry.extension ? `${trimmed}.${entry.extension}` : trimmed;
    if (!trimmed || newName === entry.name) return;
    try {
      vault.rename(entry, joinPath(dirname(entry.path), newName));
    } catch (err) {
      notice(String((err as Error).message));
    }
  };

  const displayName = (path: string) => {
    const e = vault.getAbstractFileByPath(path);
    return e && e.kind === "file" ? (e.extension === "md" ? e.basename : e.name) : basename(path);
  };

  /* ---------------- menus ---------------- */

  const showContextMenu = (ev: MouseEvent, row: Row | null) => {
    ev.preventDefault();
    ev.stopPropagation();
    const at = { x: ev.clientX, y: ev.clientY };
    if (!row) {
      const rootDir = state.zoomRoot;
      openMenu(at, [
        { title: "New note", icon: <SquarePen />, onClick: () => newNote(rootDir) },
        { title: "New folder", icon: <FolderPlus />, onClick: () => newFolder(rootDir) },
        ...(props.folderMenuItems?.(rootDir) ?? []),
        ...(rootDir ? [{ separator: true as const }, { title: "Zoom out", icon: <X />, onClick: () => model.setZoomRoot("") }] : []),
      ]);
      return;
    }
    const targets = model.targetsFor(row.path);
    if (targets.length > 1) {
      openMenu(at, [
        { title: `Move ${targets.length} files to...`, icon: <FolderInput />, onClick: () => moveTo(targets) },
        { separator: true },
        { title: `Delete ${targets.length} files`, icon: <Trash2 />, warning: true, onClick: () => void remove(targets) },
      ]);
      return;
    }
    const items: MenuItem[] = [];
    if (row.kind === "file") {
      items.push(
        { title: "Open in new tab", icon: <FilePlus2 />, onClick: () => onOpen(row.path, "tab") },
        { title: "Open to the right", icon: <SquareSplitHorizontal />, onClick: () => onOpen(row.path, "split") },
        { separator: true },
        { title: "Make a copy", icon: <Copy />, onClick: () => duplicate(row.path) },
        { title: "Move file to...", icon: <FolderInput />, onClick: () => moveTo([row.path]) },
      );
    } else {
      items.push(
        { title: "Zoom in", icon: <Crosshair />, onClick: () => model.setZoomRoot(row.path) },
        { separator: true },
        { title: "New note", icon: <SquarePen />, onClick: () => newNote(row.path) },
        { title: "New folder", icon: <FolderPlus />, onClick: () => newFolder(row.path) },
        ...(props.folderMenuItems?.(row.path) ?? []),
        { separator: true },
        { title: "Move folder to...", icon: <FolderInput />, onClick: () => moveTo([row.path]) },
      );
    }
    items.push(
      { separator: true },
      {
        title: "Copy path",
        icon: <Link />,
        onClick: () => {
          void navigator.clipboard?.writeText(row.path);
          notice("Path copied to clipboard");
        },
      },
      ...(row.kind === "file"
        ? ([{ title: "Reveal in active pane", icon: <PanelRight />, onClick: () => onOpen(row.path, "current") }] as MenuItem[])
        : []),
      { separator: true },
      { title: "Rename...", icon: <Pencil />, onClick: () => model.startRename(row.path) },
      { title: "Delete", icon: <Trash2 />, warning: true, onClick: () => void remove([row.path]) },
    );
    model.setFocused(row.path);
    openMenu(at, items);
  };

  const showSortMenu = (ev: MouseEvent) => {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const groups: MenuItem[] = [];
    SORT_ORDERS.forEach((o, i) => {
      if (i > 0 && i % 2 === 0) groups.push({ separator: true });
      groups.push({ title: o.label, checked: state.sortOrder === o.id, onClick: () => model.setSortOrder(o.id) });
    });
    openMenu({ x: r.left, y: r.bottom + 4 }, groups);
  };

  /* ---------------- row events ---------------- */

  const onRowClick = (ev: MouseEvent, row: Row) => {
    containerRef.current?.focus({ preventScroll: true });
    if (state.renaming === row.path) return;
    if (!isModEvent(ev) && !ev.altKey && !ev.shiftKey && props.spotlightPaths?.has(row.path)) {
      if (props.onSpotlightClick?.(row.path)) return;
    }
    if (!isModEvent(ev) && model.clickSelect(row.path, { alt: ev.altKey, shift: ev.shiftKey })) return;
    if (row.kind === "folder") {
      if (isModEvent(ev)) return;
      model.toggle(row.path);
      return;
    }
    model.clickSelect(row.path, {});
    onOpen(row.path, isModEvent(ev) ? (ev.altKey ? "split" : "tab") : "current");
  };

  const onAuxClick = (ev: MouseEvent, row: Row) => {
    if (ev.button === 1 && row.kind === "file") {
      ev.preventDefault();
      onOpen(row.path, "tab");
    }
  };

  /* ---------------- keyboard ---------------- */

  const onKeyDown = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (state.renaming) return;
    const mod = isModEvent(ev);
    switch (ev.key) {
      case "ArrowDown":
      case "ArrowUp": {
        ev.preventDefault();
        const row = model.moveFocus(ev.key === "ArrowDown" ? 1 : -1, ev.shiftKey);
        if (mod && row && row.kind === "file") onOpen(row.path, "current");
        return;
      }
      case "ArrowLeft":
        ev.preventDefault();
        model.keyLeft();
        return;
      case "ArrowRight":
        ev.preventDefault();
        model.keyRight();
        return;
      case "Enter":
      case " ": {
        const f = state.focused;
        if (!f) return;
        ev.preventDefault();
        const e = vault.getAbstractFileByPath(f);
        if (!e) return;
        if (e.kind === "folder") model.toggle(f);
        else onOpen(f, mod ? "tab" : "current");
        return;
      }
      case "F2":
        if (state.focused) {
          ev.preventDefault();
          model.startRename(state.focused);
        }
        return;
      case "Delete":
        if (state.focused || state.selected.size) {
          ev.preventDefault();
          const targets = state.selected.size ? [...state.selected] : [state.focused!];
          void remove(targets);
        }
        return;
      case "Escape":
        model.clearSelection();
        return;
    }
  };

  /* ---------------- drag and drop ---------------- */

  const onDragStart = (ev: DragEvent, row: Row) => {
    const sources = model.targetsFor(row.path);
    dragSources.current = sources;
    startFileDrag(ev.nativeEvent, sources, vault.name);
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    ghost.textContent = sources.length > 1 ? `${sources.length} files` : displayName(row.path);
    document.body.appendChild(ghost);
    ev.dataTransfer.setDragImage(ghost, -8, -8);
    setTimeout(() => ghost.remove(), 0);
    document.body.classList.add("is-grabbing");
  };

  const clearDragState = () => {
    model.setDropTarget(null);
    if (expandTimer.current) clearTimeout(expandTimer.current.timer);
    expandTimer.current = null;
  };

  const onDragEnd = () => {
    dragSources.current = [];
    clearDragState();
    document.body.classList.remove("is-grabbing");
  };

  /** Paths of an in-app file drag (from the explorer, search results, backlinks…). */
  const movingPaths = (): string[] => {
    const d = dragManager.draggable;
    if (d?.type === "file") return [d.path];
    if (d?.type === "files") return d.paths;
    return dragSources.current;
  };

  const onDragOver = (ev: DragEvent, overPath: string | null) => {
    const osFiles = isOsFileDrag(ev.dataTransfer) && !!props.onImportFiles;
    if (!osFiles && !ev.dataTransfer.types.includes(DRAG_MIME)) return;
    ev.stopPropagation();
    const folder = model.dropFolderFor(overPath);
    if (!osFiles && !model.canDrop(movingPaths(), folder)) {
      ev.dataTransfer.dropEffect = "none";
      model.setDropTarget(null);
      return;
    }
    ev.preventDefault();
    ev.dataTransfer.dropEffect = osFiles ? "copy" : "move";
    model.setDropTarget(folder);
    // Hovering a collapsed folder opens it after a pause (Obsidian: 750 ms).
    if (overPath && vault.getFolderByPath(overPath) && !model.isExpanded(overPath)) {
      if (expandTimer.current?.path !== overPath) {
        if (expandTimer.current) clearTimeout(expandTimer.current.timer);
        expandTimer.current = { path: overPath, timer: setTimeout(() => model.setExpanded(overPath, true), 750) };
      }
    } else if (expandTimer.current && expandTimer.current.path !== overPath) {
      clearTimeout(expandTimer.current.timer);
      expandTimer.current = null;
    }
  };

  const onDrop = (ev: DragEvent, overPath: string | null) => {
    if (isOsFileDrag(ev.dataTransfer) && props.onImportFiles) {
      ev.preventDefault();
      ev.stopPropagation();
      const folder = model.dropFolderFor(overPath);
      clearDragState();
      // Entries must be taken during the drop event; reading them can happen afterwards.
      const entries = [...ev.dataTransfer.items].map((i) => i.webkitGetAsEntry?.() ?? null);
      const loose = [...ev.dataTransfer.files];
      const onImport = props.onImportFiles;
      if (!entries.some((e) => e?.isDirectory)) {
        if (loose.length) onImport(loose, folder, loose.map(() => ""));
        return;
      }
      void readDroppedEntries(entries).then(({ files, subfolders }) => files.length && onImport(files, folder, subfolders));
      return;
    }
    if (!ev.dataTransfer.types.includes(DRAG_MIME)) return;
    ev.preventDefault();
    ev.stopPropagation();
    let sources: string[] = [];
    try {
      sources = JSON.parse(ev.dataTransfer.getData(DRAG_MIME));
    } catch {
      sources = dragSources.current;
    }
    const folder = model.dropFolderFor(overPath);
    clearDragState();
    if (model.canDrop(sources, folder)) doMove(sources, folder);
  };

  /* ---------------- render ---------------- */

  const onZoomIn = (folderPath: string) => {
    model.setZoomRoot(folderPath);
  };

  // Rows keep one stable object of handlers, so a row is drawn again only when it looks different.
  const latest = useRef<RowHandlers>(null!);
  latest.current = { onRowClick, onAuxClick, showContextMenu, onDragStart, onDragEnd, onDragOver, onDrop, onZoomIn };

  const renderRow = (row: Row, children: React.ReactNode) => {
    const isFolder = row.kind === "folder";
    const entry = row.entry;
    const ext = entry.kind === "file" ? (entry as TFile).extension : "";
    const isRenaming = state.renaming === row.path;
    const isSpotlightCandidate = Boolean(props.spotlightPaths?.has(row.path));
    const isSpotlightAncestor =
      isFolder &&
      !isSpotlightCandidate &&
      Boolean(props.spotlightPaths && [...props.spotlightPaths].some((p) => isSameOrDescendant(p, row.path)));
    const selfClass = cx(
      "tree-item-self",
      "is-clickable",
      isFolder ? "nav-folder-title mod-collapsible" : "nav-file-title",
      !isFolder && props.isSupported && !props.isSupported(ext) && "is-unsupported",
      row.path === activePath && "is-active",
      props.highlightedPath === row.path && "is-probe-target",
      isSpotlightCandidate && "is-probe-candidate",
      isSpotlightAncestor && "is-probe-ancestor",
      state.selected.has(row.path) && "is-selected",
      state.focused === row.path && "has-focus",
      isRenaming && "is-being-renamed",
      isFolder && state.dropTarget === row.path && "is-being-dragged-over",
      dragSources.current.includes(row.path) && document.body.classList.contains("is-grabbing") && "is-being-dragged",
    );
    return (
      <div
        key={row.path}
        className={cx("tree-item", isFolder ? "nav-folder" : "nav-file", isFolder && !row.expanded && "is-collapsed", isFolder && state.dropTarget === row.path && "is-being-dragged-over")}
      >
        <RowSelf
          row={row}
          ext={ext}
          className={selfClass}
          handlers={latest}
          rename={
            isRenaming ? (
              <RenameInput
                initial={row.name}
                onCommit={(v) => commitRename(row.path, v)}
                onCancel={() => {
                  model.cancelRename();
                  containerRef.current?.focus({ preventScroll: true });
                }}
              />
            ) : null
          }
        />
        {isFolder && row.expanded && <div className="tree-item-children nav-folder-children">{children}</div>}
      </div>
    );
  };

  // Build nested DOM from the flat row list so indentation guides are real borders (like Obsidian).
  const renderLevel = (start: number, depth: number): [React.ReactNode[], number] => {
    const nodes: React.ReactNode[] = [];
    let i = start;
    while (i < rows.length && rows[i].depth === depth) {
      const row = rows[i];
      i++;
      let kids: React.ReactNode[] = [];
      if (row.kind === "folder" && row.expanded) [kids, i] = renderLevel(i, depth + 1);
      nodes.push(renderRow(row, kids));
    }
    return [nodes, i];
  };
  const [tree] = renderLevel(0, 0);
  const allCollapsed = model.isAllCollapsed();

  return (
    <div
      className={cx(
        "file-explorer workspace-leaf-content",
        props.spotlightPaths && props.spotlightPaths.size > 0 && "has-probe-spotlight",
      )}
      data-type="file-explorer"
    >
      <div className="nav-header">
        <div className="nav-buttons-container">
          <button className="clickable-icon nav-action-button" aria-label="New note" title="New note" onClick={() => newNote()}>
            <SquarePen />
          </button>
          <button className="clickable-icon nav-action-button" aria-label="New folder" title="New folder" onClick={() => newFolder()}>
            <FolderPlus />
          </button>
          <button className="clickable-icon nav-action-button" aria-label="Change sort order" title="Change sort order" onClick={showSortMenu}>
            <ArrowUpNarrowWide />
          </button>
          <button
            className={cx("clickable-icon nav-action-button", state.autoReveal && "is-active")}
            aria-label="Auto-reveal current file"
            title="Auto-reveal current file"
            onClick={() => model.setAutoReveal(!state.autoReveal)}
          >
            <LocateFixed />
          </button>
          <button
            className="clickable-icon nav-action-button"
            aria-label={allCollapsed ? "Expand all" : "Collapse all"}
            title={allCollapsed ? "Expand all" : "Collapse all"}
            onClick={() => (allCollapsed ? model.expandAll() : model.collapseAll())}
          >
            {allCollapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
          </button>
          {props.headerActions}
        </div>
      </div>
      {state.zoomRoot && (
        <div className="nav-zoom-bar" aria-label="폴더 포커스 경로">
          <div className="nav-zoom-crumbs">
            <button
              type="button"
              className="nav-zoom-crumb"
              title="전체 볼트 보기"
              onClick={() => model.setZoomRoot("")}
            >
              전체
            </button>
            {state.zoomRoot.split("/").map((seg, i, arr) => {
              const segPath = arr.slice(0, i + 1).join("/");
              const isCurrent = i === arr.length - 1;
              return (
                <span key={segPath} className="nav-zoom-crumb-wrap">
                  <ChevronRight size={11} className="nav-zoom-sep" />
                  <button
                    type="button"
                    className={cx("nav-zoom-crumb", isCurrent && "is-current")}
                    title={segPath}
                    onClick={() => {
                      if (!isCurrent) model.setZoomRoot(segPath);
                    }}
                  >
                    {seg}
                  </button>
                </span>
              );
            })}
          </div>
          <button
            type="button"
            className="nav-zoom-exit"
            aria-label="전체 보기"
            title="전체 폴더로 줌아웃"
            onClick={() => model.setZoomRoot("")}
          >
            <X size={12} />
          </button>
        </div>
      )}
      {props.topSlot}
      <div
        ref={containerRef}
        className={cx("nav-files-container", state.dropTarget === state.zoomRoot && "is-being-dragged-over")}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onClick={(e) => {
          if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("nav-folder")) model.clearSelection();
        }}
        onContextMenu={(e) => showContextMenu(e, null)}
        onDragOver={(e) => onDragOver(e, "")}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) clearDragState();
        }}
        onDrop={(e) => onDrop(e, "")}
      >
        <div className="tree-item nav-folder mod-root">{tree}</div>
        {rows.length === 0 && <div className="pane-empty">No files</div>}
      </div>
    </div>
  );
}

interface RowHandlers {
  onRowClick: (e: MouseEvent, row: Row) => void;
  onAuxClick: (e: MouseEvent, row: Row) => void;
  showContextMenu: (e: MouseEvent, row: Row | null) => void;
  onDragStart: (e: DragEvent, row: Row) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent, overPath: string) => void;
  onDrop: (e: DragEvent, overPath: string) => void;
  onZoomIn: (folderPath: string) => void;
}

const RowSelf = memo(
  function RowSelf({ row, ext, className, handlers, rename }: { row: Row; ext: string; className: string; handlers: { current: RowHandlers }; rename: React.ReactNode }) {
    const isFolder = row.kind === "folder";
    return (
      <div
        className={className}
        data-path={row.path}
        draggable={!rename}
        onClick={(e) => handlers.current.onRowClick(e, row)}
        onAuxClick={(e) => handlers.current.onAuxClick(e, row)}
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onContextMenu={(e) => handlers.current.showContextMenu(e, row)}
        onDragStart={(e) => handlers.current.onDragStart(e, row)}
        onDragEnd={() => handlers.current.onDragEnd()}
        onDragOver={(e) => handlers.current.onDragOver(e, row.path)}
        onDrop={(e) => handlers.current.onDrop(e, row.path)}
      >
        {isFolder && (
          <div className={cx("tree-item-icon collapse-icon", !row.expanded && "is-collapsed")}>
            <ChevronRight className="svg-icon right-triangle" />
          </div>
        )}
        {rename ?? <div className={cx("tree-item-inner", isFolder ? "nav-folder-title-content" : "nav-file-title-content")}>{row.name}</div>}
        {isFolder && !rename && (
          <button
            type="button"
            className="nav-folder-zoom-btn"
            aria-label="이 폴더로 줌인"
            title="이 폴더로 줌인"
            onClick={(e) => {
              e.stopPropagation();
              handlers.current.onZoomIn(row.path);
            }}
          >
            <Crosshair size={12} />
          </button>
        )}
        {!isFolder && ext !== "md" && ext && <div className="nav-file-tag">{ext}</div>}
      </div>
    );
  },
  (a, b) =>
    a.className === b.className &&
    a.ext === b.ext &&
    a.rename === b.rename &&
    a.row.entry === b.row.entry &&
    a.row.path === b.row.path &&
    a.row.name === b.row.name &&
    a.row.depth === b.row.depth &&
    a.row.expanded === b.row.expanded &&
    a.row.hasChildren === b.row.hasChildren,
);

function RenameInput(props: { initial: string; onCommit: (v: string) => void; onCancel: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = props.initial;
    el.focus();
    const [a, b] = [0, props.initial.length];
    const range = document.createRange();
    const text = el.firstChild;
    if (text) {
      range.setStart(text, a);
      range.setEnd(text, b);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  }, []);
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit) props.onCommit(ref.current?.textContent ?? props.initial);
    else props.onCancel();
  };
  return (
    <div
      ref={ref}
      className="tree-item-inner nav-file-title-content is-being-renamed"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
    />
  );
}

function cssEscape(s: string) {
  return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(s) : s.replace(/"/g, '\\"');
}


/** Walk dropped files and folders (File and Directory Entries API), keeping each file's folder inside the drop. */
async function readDroppedEntries(entries: Array<FileSystemEntry | null>): Promise<{ files: File[]; subfolders: string[] }> {
  const files: File[] = [];
  const subfolders: string[] = [];
  const walk = async (entry: FileSystemEntry, dir: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File | null>((res) => (entry as FileSystemFileEntry).file(res, () => res(null)));
      if (file) {
        files.push(file);
        subfolders.push(dir);
      }
      return;
    }
    if (!entry.isDirectory || entry.name.startsWith(".")) return;
    const sub = dir ? `${dir}/${entry.name}` : entry.name;
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries returns at most 100 entries at a time: read until empty.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res) => reader.readEntries(res, () => res([])));
      if (!batch.length) break;
      for (const child of batch) await walk(child, sub);
    }
  };
  for (const e of entries) if (e) await walk(e, "");
  return { files, subfolders };
}
