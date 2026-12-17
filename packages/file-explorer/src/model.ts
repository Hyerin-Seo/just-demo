import { dirname, isSameOrDescendant, naturalCompare, type TEntry, type TFolder, type Vault } from "@just-demo/vault";

/** Obsidian's six sort orders, with its own labels. */
export const SORT_ORDERS = [
  { id: "alphabetical", label: "File name (A to Z)" },
  { id: "alphabeticalReverse", label: "File name (Z to A)" },
  { id: "byModifiedTime", label: "Modified time (new to old)" },
  { id: "byModifiedTimeReverse", label: "Modified time (old to new)" },
  { id: "byCreatedTime", label: "Created time (new to old)" },
  { id: "byCreatedTimeReverse", label: "Created time (old to new)" },
] as const;
export type SortOrder = (typeof SORT_ORDERS)[number]["id"];

/**
 * Sort one folder's children. Folders always come first and are always sorted by name
 * (Obsidian sorts folders alphabetically even in time orders; Z→A reverses them).
 */
export function sortChildren(children: TEntry[], order: SortOrder): TEntry[] {
  const folders = children.filter((c) => c.kind === "folder");
  const files = children.filter((c) => c.kind === "file");
  const byName = (a: TEntry, b: TEntry) => naturalCompare(a.name, b.name);
  folders.sort(byName);
  if (order === "alphabeticalReverse") folders.reverse();
  const fileCmp: Record<SortOrder, (a: TEntry, b: TEntry) => number> = {
    alphabetical: byName,
    alphabeticalReverse: (a, b) => -byName(a, b),
    byModifiedTime: (a, b) => mtime(b) - mtime(a) || byName(a, b),
    byModifiedTimeReverse: (a, b) => mtime(a) - mtime(b) || byName(a, b),
    byCreatedTime: (a, b) => ctime(b) - ctime(a) || byName(a, b),
    byCreatedTimeReverse: (a, b) => ctime(a) - ctime(b) || byName(a, b),
  };
  files.sort(fileCmp[order]);
  return [...folders, ...files];
}
const mtime = (e: TEntry) => (e.kind === "file" ? e.stat.mtime : 0);
const ctime = (e: TEntry) => (e.kind === "file" ? e.stat.ctime : 0);

export interface Row {
  path: string;
  name: string;
  depth: number;
  kind: "file" | "folder";
  expanded: boolean;
  hasChildren: boolean;
  entry: TEntry;
}

export interface ExplorerState {
  expanded: ReadonlySet<string>;
  selected: ReadonlySet<string>;
  /** Keyboard focus ring (Obsidian "has-focus"). */
  focused: string | null;
  /** Anchor for shift-range selection (Obsidian "activeDom"). */
  anchor: string | null;
  sortOrder: SortOrder;
  renaming: string | null;
  autoReveal: boolean;
  /** Folder path currently highlighted as a drop target ("" = vault root). */
  dropTarget: string | null;
}

export interface ExplorerPersisted {
  expanded: string[];
  sortOrder: SortOrder;
  autoReveal: boolean;
}

/**
 * Pure explorer state + behaviour, decoupled from the DOM.
 * Keyboard semantics follow Obsidian's tree view (app.js `initializeKeyboardNav`).
 */
export class ExplorerModel {
  private state: ExplorerState;
  private readonly subs = new Set<() => void>();

  constructor(
    readonly vault: Vault,
    init: Partial<ExplorerPersisted> = {},
  ) {
    this.state = {
      expanded: new Set(init.expanded ?? []),
      selected: new Set(),
      focused: null,
      anchor: null,
      sortOrder: init.sortOrder ?? "alphabetical",
      renaming: null,
      autoReveal: init.autoReveal ?? false,
      dropTarget: null,
    };
  }

  /* ---------- store plumbing ---------- */
  getState = (): ExplorerState => this.state;
  subscribe = (fn: () => void): (() => void) => {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  };
  private set(patch: Partial<ExplorerState>) {
    this.state = { ...this.state, ...patch };
    this.subs.forEach((s) => s());
  }
  persisted(): ExplorerPersisted {
    return { expanded: [...this.state.expanded], sortOrder: this.state.sortOrder, autoReveal: this.state.autoReveal };
  }

  /* ---------- rows ---------- */
  rows(): Row[] {
    const out: Row[] = [];
    const walk = (folder: TFolder, depth: number) => {
      for (const child of sortChildren(this.vault.listChildren(folder), this.state.sortOrder)) {
        const isFolder = child.kind === "folder";
        const expanded = isFolder && this.state.expanded.has(child.path);
        out.push({
          path: child.path,
          // Obsidian labels every file by its basename; non-markdown files get an extension badge.
          name: child.kind === "file" ? child.basename : child.name,
          depth,
          kind: child.kind,
          expanded,
          hasChildren: isFolder && this.vault.listChildren(child as TFolder).length > 0,
          entry: child,
        });
        if (expanded) walk(child as TFolder, depth + 1);
      }
    };
    walk(this.vault.getRoot(), 0);
    return out;
  }

  /* ---------- folding ---------- */
  isExpanded(path: string) {
    return this.state.expanded.has(path);
  }
  setExpanded(path: string, expanded: boolean) {
    const next = new Set(this.state.expanded);
    if (expanded) next.add(path);
    else next.delete(path);
    this.set({ expanded: next });
  }
  toggle(path: string) {
    this.setExpanded(path, !this.state.expanded.has(path));
  }
  collapseAll() {
    this.set({ expanded: new Set() });
  }
  expandAll() {
    this.set({ expanded: new Set(this.vault.getAllFolders().map((f) => f.path)) });
  }
  /** True when every folder is collapsed — drives the toolbar's collapse/expand toggle. */
  isAllCollapsed(): boolean {
    return this.vault.getAllFolders().every((f) => !this.state.expanded.has(f.path));
  }
  /** Expand every ancestor so `path` is visible ("Reveal file in navigation"). */
  reveal(path: string, focus = true) {
    const next = new Set(this.state.expanded);
    let dir = dirname(path);
    while (dir) {
      next.add(dir);
      dir = dirname(dir);
    }
    this.set({ expanded: next, ...(focus ? { focused: path } : {}) });
  }

  /* ---------- selection (mouse) ---------- */
  /**
   * Obsidian: Alt+click toggles one item, Shift+click selects the range from the anchor,
   * a plain click clears the multi-selection (and the caller opens the file).
   * Returns true when the click was consumed as a selection gesture.
   */
  clickSelect(path: string, mods: { alt?: boolean; shift?: boolean }): boolean {
    if (mods.alt && !mods.shift) {
      const next = new Set(this.state.selected);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      this.set({ selected: next, focused: path, anchor: path });
      return true;
    }
    if (mods.shift) {
      const rows = this.rows();
      const from = this.state.anchor ?? this.state.focused ?? path;
      const a = rows.findIndex((r) => r.path === from);
      const b = rows.findIndex((r) => r.path === path);
      const next = new Set(this.state.selected);
      if (a === -1 || b === -1) next.add(path);
      else for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(rows[i].path);
      this.set({ selected: next, focused: path });
      return true;
    }
    this.set({ selected: new Set(), focused: path, anchor: path });
    return false;
  }
  clearSelection() {
    this.set({ selected: new Set(), focused: null });
  }
  setFocused(path: string | null) {
    this.set({ focused: path });
  }
  /** Items an action (delete, drag) applies to: the selection if `path` is in it, else just `path`. */
  targetsFor(path: string): string[] {
    const sel = this.state.selected;
    if (sel.has(path) && sel.size > 1) return pruneNested([...sel]);
    return [path];
  }

  /* ---------- keyboard ---------- */
  /** ArrowUp / ArrowDown. Shift extends the selection. Returns the newly focused row. */
  moveFocus(dir: 1 | -1, shift = false): Row | null {
    const rows = this.rows();
    if (!rows.length) return null;
    const cur = rows.findIndex((r) => r.path === this.state.focused);
    const nextIdx = cur === -1 ? (dir === 1 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, cur + dir));
    const next = rows[nextIdx];
    if (shift) {
      const sel = new Set(this.state.selected);
      if (cur !== -1) sel.add(rows[cur].path);
      sel.add(next.path);
      this.set({ selected: sel, focused: next.path });
    } else this.set({ focused: next.path });
    return next;
  }

  /**
   * ArrowLeft: collapse an open folder; on a collapsed folder or a file, jump to (and collapse) the parent.
   * At top level on a file, collapse everything.
   */
  keyLeft() {
    const path = this.state.focused;
    if (path === null) return;
    const entry = this.vault.getAbstractFileByPath(path);
    if (!entry) return;
    if (entry.kind === "folder") {
      if (this.state.expanded.has(path)) return this.setExpanded(path, false);
      const parent = dirname(path);
      if (parent) this.set({ focused: parent });
      return;
    }
    const parent = dirname(path);
    if (!parent) return this.collapseAll();
    const next = new Set(this.state.expanded);
    next.delete(parent);
    this.set({ expanded: next, focused: parent });
  }

  /** ArrowRight: expand a collapsed folder, or step into an open folder's first child. */
  keyRight() {
    const path = this.state.focused;
    if (path === null) return;
    const entry = this.vault.getAbstractFileByPath(path);
    if (!entry || entry.kind !== "folder") return;
    if (!this.state.expanded.has(path)) return this.setExpanded(path, true);
    if (this.vault.listChildren(entry).length) this.moveFocus(1);
  }

  /* ---------- rename ---------- */
  startRename(path: string) {
    this.set({ renaming: path, focused: path });
  }
  cancelRename() {
    this.set({ renaming: null });
  }

  /* ---------- sort / options ---------- */
  setSortOrder(order: SortOrder) {
    this.set({ sortOrder: order });
  }
  setAutoReveal(on: boolean) {
    this.set({ autoReveal: on });
  }

  /* ---------- drag and drop ---------- */
  /** The folder a drop on `overPath` lands in: the folder itself, or a file's parent. */
  dropFolderFor(overPath: string | null): string {
    if (overPath === null || overPath === "") return "";
    const e = this.vault.getAbstractFileByPath(overPath);
    if (!e) return "";
    return e.kind === "folder" ? e.path : dirname(e.path);
  }
  /** Refuse drops into self/descendants and drops that would not move anything. */
  canDrop(sources: string[], folder: string): boolean {
    if (!sources.length) return false;
    let movesSomething = false;
    for (const s of sources) {
      const e = this.vault.getAbstractFileByPath(s);
      if (!e) return false;
      if (e.kind === "folder" && isSameOrDescendant(folder, s)) return false;
      if (dirname(s) !== folder) movesSomething = true;
    }
    return movesSomething;
  }
  setDropTarget(folder: string | null) {
    if (folder !== this.state.dropTarget) this.set({ dropTarget: folder });
  }

  /* ---------- keep state in sync with the vault ---------- */
  onRename(oldPath: string, newPath: string) {
    const map = (p: string) => (isSameOrDescendant(p, oldPath) ? newPath + p.slice(oldPath.length) : p);
    this.set({
      expanded: new Set([...this.state.expanded].map(map)),
      selected: new Set([...this.state.selected].map(map)),
      focused: this.state.focused === null ? null : map(this.state.focused),
      anchor: this.state.anchor === null ? null : map(this.state.anchor),
      renaming: null,
    });
  }
  onDelete(path: string) {
    const keep = (p: string) => !isSameOrDescendant(p, path);
    this.set({
      expanded: new Set([...this.state.expanded].filter(keep)),
      selected: new Set([...this.state.selected].filter(keep)),
      focused: this.state.focused && keep(this.state.focused) ? this.state.focused : null,
      anchor: this.state.anchor && keep(this.state.anchor) ? this.state.anchor : null,
      renaming: this.state.renaming && keep(this.state.renaming) ? this.state.renaming : null,
    });
  }
}

/** Drop paths whose ancestor is also in the list (moving the folder moves them already). */
export function pruneNested(paths: string[]): string[] {
  return paths.filter((p) => !paths.some((q) => q !== p && isSameOrDescendant(p, q)));
}

