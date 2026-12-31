/**
 * Obsidian-style workspace: a binary-ish split tree whose leaves are tab groups.
 * Pure state + operations so behaviour can be tested without a DOM.
 *
 * Direction naming: "row" = children side by side (Obsidian "Split right" / vertical split),
 * "column" = children stacked (Obsidian "Split down" / horizontal split).
 */

export interface ViewState {
  type: string; // "markdown" | "empty" | "image" | ...
  path?: string;
  [key: string]: unknown;
}

export type ChromeTabGroupColor =
  | "purple"
  | "blue"
  | "cyan"
  | "green"
  | "yellow"
  | "orange"
  | "pink"
  | "red";

export const CHROME_TAB_GROUP_COLOR_ORDER: readonly ChromeTabGroupColor[] = [
  "purple",
  "blue",
  "cyan",
  "green",
  "yellow",
  "orange",
  "pink",
  "red",
];

export const CHROME_TAB_GROUP_COLORS: Readonly<
  Record<ChromeTabGroupColor, { readonly hex: string; readonly bg: string; readonly label: string }>
> = {
  purple: { hex: "#7c3aed", bg: "rgba(124, 58, 237, 0.14)", label: "보라" },
  blue: { hex: "#2563eb", bg: "rgba(37, 99, 235, 0.14)", label: "파랑" },
  cyan: { hex: "#0891b2", bg: "rgba(8, 145, 178, 0.14)", label: "청록" },
  green: { hex: "#16a34a", bg: "rgba(22, 163, 74, 0.14)", label: "초록" },
  yellow: { hex: "#ca8a04", bg: "rgba(202, 138, 4, 0.15)", label: "노랑" },
  orange: { hex: "#ea580c", bg: "rgba(234, 88, 12, 0.14)", label: "주황" },
  pink: { hex: "#db2777", bg: "rgba(219, 39, 119, 0.14)", label: "분홍" },
  red: { hex: "#dc2626", bg: "rgba(220, 38, 38, 0.14)", label: "빨강" },
};

export interface ChromeTabGroupMeta {
  id: string;
  title: string;
  color: ChromeTabGroupColor;
  collapsed: boolean;
}

export interface Tab {
  id: string;
  view: ViewState;
  pinned: boolean;
  back: ViewState[];
  forward: ViewState[];
  /** Tabs sharing a link group follow each other's navigation ("Link with tab…"). */
  linkGroup?: string | null;
  /** Chrome-style colored Tab Group id (optional). */
  tabGroupId?: string;
}

export interface TabGroup {
  kind: "tabs";
  id: string;
  tabs: Tab[];
  activeTabId: string | null;
}

export interface Split {
  kind: "split";
  id: string;
  direction: "row" | "column";
  children: LayoutNode[];
  /** Fractions that sum to 1. */
  sizes: number[];
}

export type LayoutNode = TabGroup | Split;
export type DockZone = "center" | "left" | "right" | "top" | "bottom";
export type OpenMode = "current" | "tab" | "split-right" | "split-down";

export interface ClosedTab {
  view: ViewState;
  pinned: boolean;
  back: ViewState[];
  forward: ViewState[];
  groupId: string;
  index: number;
}

export interface LayoutState {
  root: LayoutNode;
  activeGroupId: string;
  /** Most-recently-activated tab ids, newest last — used to pick the tab shown after a close. */
  recent: string[];
  closed: ClosedTab[];
  /** Chrome-style colored Tab Groups metadata keyed by group id. */
  tabGroups?: Record<string, ChromeTabGroupMeta>;
}

export const EMPTY_VIEW: ViewState = { type: "empty" };
const MIN_SIZE = 0.08;
const MAX_CLOSED = 30;
const MAX_HISTORY = 50;

let seq = 0;
export function defaultIdGen(prefix: string): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}`;
}

function clone<T>(v: T): T {
  return structuredClone(v);
}

function sameView(a: ViewState, b: ViewState): boolean {
  return a.type === b.type && a.path === b.path;
}

/* ------------------------------------------------------------------ */
/* Tree helpers (operate on a mutable draft)                            */
/* ------------------------------------------------------------------ */

export function allGroups(node: LayoutNode): TabGroup[] {
  return node.kind === "tabs" ? [node] : node.children.flatMap(allGroups);
}

export function findGroup(node: LayoutNode, id: string): TabGroup | null {
  return allGroups(node).find((g) => g.id === id) ?? null;
}

export function findTab(node: LayoutNode, tabId: string): { group: TabGroup; tab: Tab; index: number } | null {
  for (const group of allGroups(node)) {
    const index = group.tabs.findIndex((t) => t.id === tabId);
    if (index !== -1) return { group, tab: group.tabs[index], index };
  }
  return null;
}

function findParent(node: LayoutNode, childId: string): { parent: Split; index: number } | null {
  if (node.kind === "tabs") return null;
  for (let i = 0; i < node.children.length; i++) {
    const c = node.children[i];
    if (c.id === childId) return { parent: node, index: i };
    const deep = findParent(c, childId);
    if (deep) return deep;
  }
  return null;
}

/**
 * Remove empty groups, collapse single-child splits and flatten nested splits
 * that run in the same direction. Returns the new root.
 */
function normalize(node: LayoutNode, keepGroupId: string | null): LayoutNode | null {
  if (node.kind === "tabs") return node.tabs.length || node.id === keepGroupId ? node : null;
  const kids: LayoutNode[] = [];
  const sizes: number[] = [];
  node.children.forEach((c, i) => {
    const n = normalize(c, keepGroupId);
    if (!n) return;
    if (n.kind === "split" && n.direction === node.direction) {
      n.children.forEach((cc, j) => {
        kids.push(cc);
        sizes.push(node.sizes[i] * n.sizes[j]);
      });
    } else {
      kids.push(n);
      sizes.push(node.sizes[i]);
    }
  });
  if (!kids.length) return null;
  if (kids.length === 1) return kids[0];
  const total = sizes.reduce((a, b) => a + b, 0) || 1;
  node.children = kids;
  node.sizes = sizes.map((s) => s / total);
  return node;
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

export class LayoutModel {
  private state: LayoutState;
  private readonly subs = new Set<() => void>();
  private readonly idGen: (prefix: string) => string;

  constructor(init?: LayoutState | null, idGen: (prefix: string) => string = defaultIdGen) {
    this.idGen = idGen;
    if (init && isValidState(init)) this.state = init;
    else {
      const g = this.makeGroup([this.makeTab(EMPTY_VIEW)]);
      this.state = { root: g, activeGroupId: g.id, recent: [g.tabs[0].id], closed: [] };
    }
  }

  /* ---------- store plumbing ---------- */
  getState = (): LayoutState => this.state;
  subscribe = (fn: () => void): (() => void) => {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  };
  private commit(next: LayoutState) {
    this.state = next;
    this.subs.forEach((s) => s());
  }
  /** Run a mutation on a deep copy, then normalise and publish it. */
  private mutate(fn: (draft: LayoutState) => void) {
    const draft = clone(this.state);
    fn(draft);
    const keep = allGroups(draft.root).length === 1 ? allGroups(draft.root)[0].id : null;
    let root = normalize(draft.root, keep);
    if (!root) {
      const g = this.makeGroup([this.makeTab(EMPTY_VIEW)]);
      root = g;
      draft.activeGroupId = g.id;
    }
    draft.root = root;
    // Last group emptied entirely → Obsidian keeps an empty "New tab".
    const groups = allGroups(root);
    for (const g of groups) {
      if (!g.tabs.length) {
        const t = this.makeTab(EMPTY_VIEW);
        g.tabs.push(t);
        g.activeTabId = t.id;
      }
      if (!g.tabs.some((t) => t.id === g.activeTabId)) g.activeTabId = g.tabs[0].id;
    }
    if (!groups.some((g) => g.id === draft.activeGroupId)) draft.activeGroupId = groups[0].id;
    // A link group needs at least two members.
    const linkCount = new Map<string, number>();
    for (const t of groups.flatMap((g) => g.tabs)) if (t.linkGroup) linkCount.set(t.linkGroup, (linkCount.get(t.linkGroup) ?? 0) + 1);
    for (const t of groups.flatMap((g) => g.tabs)) if (t.linkGroup && (linkCount.get(t.linkGroup) ?? 0) < 2) t.linkGroup = null;
    const liveIds = new Set(groups.flatMap((g) => g.tabs.map((t) => t.id)));
    draft.recent = draft.recent.filter((id) => liveIds.has(id)).slice(-100);
    this.normalizeTabGroupContiguity(draft);
    this.pruneEmptyTabGroups(draft);
    this.commit(draft);
  }

  private makeTab(view: ViewState, pinned = false): Tab {
    return { id: this.idGen("t"), view: clone(view), pinned, back: [], forward: [] };
  }
  private makeGroup(tabs: Tab[]): TabGroup {
    return { kind: "tabs", id: this.idGen("g"), tabs, activeTabId: tabs[0]?.id ?? null };
  }

  /* ---------- queries ---------- */
  getActiveGroup(): TabGroup {
    return findGroup(this.state.root, this.state.activeGroupId) ?? allGroups(this.state.root)[0];
  }
  getActiveTab(): Tab | null {
    const g = this.getActiveGroup();
    return g.tabs.find((t) => t.id === g.activeTabId) ?? null;
  }
  getGroups(): TabGroup[] {
    return allGroups(this.state.root);
  }
  getTab(tabId: string): Tab | null {
    return findTab(this.state.root, tabId)?.tab ?? null;
  }
  /** Every tab currently showing `path`. */
  tabsShowing(path: string): Tab[] {
    return this.getGroups().flatMap((g) => g.tabs.filter((t) => t.view.path === path));
  }

  /* ---------- activation ---------- */
  activateTab(tabId: string) {
    const hit = findTab(this.state.root, tabId);
    if (!hit) return;
    if (this.state.activeGroupId === hit.group.id && hit.group.activeTabId === tabId) return;
    this.mutate((d) => {
      const g = findGroup(d.root, hit.group.id)!;
      g.activeTabId = tabId;
      d.activeGroupId = g.id;
      d.recent = [...d.recent.filter((id) => id !== tabId), tabId];
    });
  }
  activateGroup(groupId: string) {
    if (this.state.activeGroupId === groupId) return;
    const g = findGroup(this.state.root, groupId);
    if (!g) return;
    this.mutate((d) => {
      d.activeGroupId = groupId;
      if (g.activeTabId) d.recent = [...d.recent.filter((id) => id !== g.activeTabId), g.activeTabId];
    });
  }
  /** Ctrl+Tab / Ctrl+Shift+Tab within the active group. */
  cycleTab(dir: 1 | -1) {
    const g = this.getActiveGroup();
    if (g.tabs.length < 2) return;
    const i = g.tabs.findIndex((t) => t.id === g.activeTabId);
    this.activateTab(g.tabs[(i + dir + g.tabs.length) % g.tabs.length].id);
  }
  /** Ctrl+1…8 go to tab N, Ctrl+9 goes to the last tab. */
  goToTab(n: number) {
    const g = this.getActiveGroup();
    const t = n >= 9 ? g.tabs[g.tabs.length - 1] : g.tabs[n - 1];
    if (t) this.activateTab(t.id);
  }

  /* ---------- opening ---------- */
  /**
   * Obsidian's getLeaf semantics:
   *  current → navigate the active tab (a pinned tab opens a new tab instead)
   *  tab → new tab right after the active one
   *  split-right / split-down → new tab group next to the active group
   */
  open(view: ViewState, mode: OpenMode = "current", groupId?: string): string {
    let openedId = "";
    this.mutate((d) => {
      const group = findGroup(d.root, groupId ?? d.activeGroupId) ?? allGroups(d.root)[0];
      const active = group.tabs.find((t) => t.id === group.activeTabId) ?? null;
      if (mode === "current" && active && !active.pinned) {
        const navigate = (t: Tab) => {
          if (sameView(t.view, view)) return;
          if (t.view.type !== "empty") t.back = [...t.back, t.view].slice(-MAX_HISTORY);
          t.forward = [];
          t.view = clone(view);
        };
        navigate(active);
        if (active.linkGroup)
          for (const t of allGroups(d.root).flatMap((g) => g.tabs))
            if (t !== active && t.linkGroup === active.linkGroup) navigate(t);
        openedId = active.id;
        d.activeGroupId = group.id;
      } else if (mode === "current" || mode === "tab") {
        const t = this.makeTab(view);
        let at = active ? group.tabs.indexOf(active) + 1 : group.tabs.length;
        // Never split an existing Chrome Tab Group when opening a new ungrouped tab
        if (active?.tabGroupId) {
          while (at < group.tabs.length && group.tabs[at].tabGroupId === active.tabGroupId) {
            at += 1;
          }
        }
        group.tabs.splice(at, 0, t);
        group.activeTabId = t.id;
        d.activeGroupId = group.id;
        openedId = t.id;
      } else {
        const t = this.makeTab(view);
        const g = this.makeGroup([t]);
        insertBeside(d, group.id, g, mode === "split-right" ? "right" : "bottom");
        d.activeGroupId = g.id;
        openedId = t.id;
      }
      d.recent = [...d.recent.filter((id) => id !== openedId), openedId];
    });
    return openedId;
  }

  newTab(groupId?: string): string {
    let openedId = "";
    this.mutate((d) => {
      const group = findGroup(d.root, groupId ?? d.activeGroupId) ?? allGroups(d.root)[0];
      const t = this.makeTab(EMPTY_VIEW);
      group.tabs.push(t);
      group.activeTabId = t.id;
      d.activeGroupId = group.id;
      openedId = t.id;
      d.recent = [...d.recent.filter((id) => id !== openedId), openedId];
    });
    return openedId;
  }

  /** Change what a specific tab shows (records history). */
  setTabView(tabId: string, view: ViewState) {
    this.mutate((d) => {
      const hit = findTab(d.root, tabId);
      if (!hit || sameView(hit.tab.view, view)) return;
      if (hit.tab.view.type !== "empty") hit.tab.back = [...hit.tab.back, hit.tab.view].slice(-MAX_HISTORY);
      hit.tab.forward = [];
      hit.tab.view = clone(view);
    });
  }

  /** Link two tabs so that navigating in one opens the same file in the other. */
  linkTabs(a: string, b: string) {
    if (a === b) return;
    this.mutate((d) => {
      const ta = findTab(d.root, a)?.tab;
      const tb = findTab(d.root, b)?.tab;
      if (!ta || !tb) return;
      const id = ta.linkGroup ?? tb.linkGroup ?? this.idGen("link");
      const old = [ta.linkGroup, tb.linkGroup].filter((x): x is string => !!x && x !== id);
      for (const t of allGroups(d.root).flatMap((g) => g.tabs)) if (t.linkGroup && old.includes(t.linkGroup)) t.linkGroup = id;
      ta.linkGroup = id;
      tb.linkGroup = id;
    });
  }

  unlinkTab(id: string) {
    this.mutate((d) => {
      const t = findTab(d.root, id)?.tab;
      if (t) t.linkGroup = null;
    });
  }

  /** Patch a tab's view state in place without recording history (e.g. reading/editing mode). */
  updateViewState(tabId: string, patch: Partial<ViewState>) {
    this.mutate((d) => {
      const t = findTab(d.root, tabId)?.tab;
      if (t) t.view = { ...t.view, ...patch };
    });
  }

  /* ---------- history ---------- */
  canGoBack(tabId: string) {
    return (this.getTab(tabId)?.back.length ?? 0) > 0;
  }
  canGoForward(tabId: string) {
    return (this.getTab(tabId)?.forward.length ?? 0) > 0;
  }
  goBack(tabId: string) {
    this.mutate((d) => {
      const t = findTab(d.root, tabId)?.tab;
      if (!t || !t.back.length) return;
      t.forward = [t.view, ...t.forward];
      t.view = t.back[t.back.length - 1];
      t.back = t.back.slice(0, -1);
    });
  }
  goForward(tabId: string) {
    this.mutate((d) => {
      const t = findTab(d.root, tabId)?.tab;
      if (!t || !t.forward.length) return;
      t.back = [...t.back, t.view];
      t.view = t.forward[0];
      t.forward = t.forward.slice(1);
    });
  }

  /* ---------- closing ---------- */
  /** Close a tab. Pinned tabs are only closed with force (the × is hidden for them, like Obsidian). */
  closeTab(tabId: string, opts: { force?: boolean } = {}) {
    const hit = findTab(this.state.root, tabId);
    if (!hit || (hit.tab.pinned && !opts.force)) return;
    this.mutate((d) => this.removeTabs(d, [tabId]));
  }
  closeOthers(tabId: string) {
    const hit = findTab(this.state.root, tabId);
    if (!hit) return;
    const ids = hit.group.tabs.filter((t) => t.id !== tabId && !t.pinned).map((t) => t.id);
    this.mutate((d) => {
      this.removeTabs(d, ids);
      const g = findGroup(d.root, hit.group.id);
      if (g) g.activeTabId = tabId;
    });
  }
  closeToRight(tabId: string) {
    const hit = findTab(this.state.root, tabId);
    if (!hit) return;
    const ids = hit.group.tabs.slice(hit.index + 1).filter((t) => !t.pinned).map((t) => t.id);
    this.mutate((d) => this.removeTabs(d, ids));
  }
  closeAll(groupId: string) {
    const g = findGroup(this.state.root, groupId);
    if (!g) return;
    this.mutate((d) => this.removeTabs(d, g.tabs.filter((t) => !t.pinned).map((t) => t.id)));
  }

  private removeTabs(d: LayoutState, ids: string[]) {
    for (const id of ids) {
      const hit = findTab(d.root, id);
      if (!hit) continue;
      const { group, tab, index } = hit;
      if (tab.view.type !== "empty")
        d.closed = [...d.closed, { view: tab.view, pinned: tab.pinned, back: tab.back, forward: tab.forward, groupId: group.id, index }].slice(-MAX_CLOSED);
      group.tabs.splice(index, 1);
      d.recent = d.recent.filter((r) => r !== id);
      if (group.activeTabId === id) {
        const remaining = new Set(group.tabs.map((t) => t.id));
        const mostRecent = [...d.recent].reverse().find((r) => remaining.has(r));
        group.activeTabId = mostRecent ?? group.tabs[Math.min(index, group.tabs.length - 1)]?.id ?? null;
      }
      if (!group.tabs.length && d.activeGroupId === group.id) {
        // Focus moves to the most recently used tab elsewhere.
        const mostRecent = [...d.recent].reverse().map((r) => findTab(d.root, r)).find(Boolean);
        if (mostRecent) d.activeGroupId = mostRecent.group.id;
      }
    }
  }

  /** Ctrl+Shift+T. */
  reopenClosed(): string | null {
    const last = this.state.closed[this.state.closed.length - 1];
    if (!last) return null;
    let id = "";
    this.mutate((d) => {
      d.closed = d.closed.slice(0, -1);
      const group = findGroup(d.root, last.groupId) ?? findGroup(d.root, d.activeGroupId)!;
      const t = this.makeTab(last.view, last.pinned);
      t.back = last.back;
      t.forward = last.forward;
      // Replace an empty placeholder tab if that is all the group holds.
      if (group.tabs.length === 1 && group.tabs[0].view.type === "empty") group.tabs = [];
      group.tabs.splice(Math.min(last.index, group.tabs.length), 0, t);
      group.activeTabId = t.id;
      d.activeGroupId = group.id;
      d.recent = [...d.recent, t.id];
      id = t.id;
    });
    return id;
  }

  /* ---------- pinning ---------- */
  togglePin(tabId: string) {
    this.mutate((d) => {
      const t = findTab(d.root, tabId)?.tab;
      if (t) t.pinned = !t.pinned;
    });
  }

  /* ---------- splitting / moving / docking ---------- */
  /** "Split right" / "Split down" on a tab: the same view opens in a new group beside it. */
  splitTab(tabId: string, direction: "right" | "down"): string | null {
    const hit = findTab(this.state.root, tabId);
    if (!hit) return null;
    let id = "";
    this.mutate((d) => {
      const t = this.makeTab(hit.tab.view);
      const g = this.makeGroup([t]);
      insertBeside(d, hit.group.id, g, direction === "right" ? "right" : "bottom");
      d.activeGroupId = g.id;
      d.recent = [...d.recent, t.id];
      id = t.id;
    });
    return id;
  }

  /** Duplicate a tab in the same group (Obsidian "Open in new tab" on a tab). */
  duplicateTab(tabId: string): string | null {
    const hit = findTab(this.state.root, tabId);
    if (!hit) return null;
    return this.open(hit.tab.view, "tab", hit.group.id);
  }

  /** Reorder within a group or move to another group's tab bar at `index`. */
  moveTab(tabId: string, targetGroupId: string, index: number) {
    const hit = findTab(this.state.root, tabId);
    if (!hit || !findGroup(this.state.root, targetGroupId)) return;
    this.mutate((d) => {
      const src = findTab(d.root, tabId)!;
      const target = findGroup(d.root, targetGroupId)!;
      src.group.tabs.splice(src.index, 1);
      let at = index;
      if (src.group.id === target.id && src.index < index) at -= 1;
      at = Math.max(0, Math.min(at, target.tabs.length));
      target.tabs.splice(at, 0, src.tab);
      const prevTab = target.tabs[at - 1];
      const nextTab = target.tabs[at + 1];
      if (prevTab?.tabGroupId && prevTab.tabGroupId === nextTab?.tabGroupId) {
        // Dropped strictly between two tabs of the same group → join that group (Chrome behavior)
        src.tab.tabGroupId = prevTab.tabGroupId;
      } else if (src.tab.tabGroupId) {
        const gid = src.tab.tabGroupId;
        const adjacentSame = prevTab?.tabGroupId === gid || nextTab?.tabGroupId === gid;
        const otherInPane = target.tabs.some((t) => t.id !== src.tab.id && t.tabGroupId === gid);
        if (!adjacentSame && otherInPane) {
          // Dragged out away from its group → ungroup this tab
          delete src.tab.tabGroupId;
        }
      }
      target.activeTabId = tabId;
      if (src.group.id !== target.id && src.group.activeTabId === tabId) {
        const remaining = new Set(src.group.tabs.map((t) => t.id));
        src.group.activeTabId = [...d.recent].reverse().find((r) => remaining.has(r)) ?? src.group.tabs[0]?.id ?? null;
      }
      d.activeGroupId = target.id;
      d.recent = [...d.recent.filter((r) => r !== tabId), tabId];
    });
  }

  /**
   * Drag-docking: drop a tab onto a group. "center" moves it into that group;
   * an edge creates a new group on that side of the target.
   */
  dockTab(tabId: string, targetGroupId: string, zone: DockZone) {
    const hit = findTab(this.state.root, tabId);
    const target = findGroup(this.state.root, targetGroupId);
    if (!hit || !target) return;
    if (zone === "center") {
      if (hit.group.id === targetGroupId) return this.activateTab(tabId);
      return this.moveTab(tabId, targetGroupId, target.tabs.length);
    }
    if (hit.group.id === targetGroupId && hit.group.tabs.length === 1) return; // would split a group from itself
    this.mutate((d) => {
      const src = findTab(d.root, tabId)!;
      src.group.tabs.splice(src.index, 1);
      if (src.group.activeTabId === tabId) {
        const remaining = new Set(src.group.tabs.map((t) => t.id));
        src.group.activeTabId = [...d.recent].reverse().find((r) => remaining.has(r)) ?? src.group.tabs[0]?.id ?? null;
      }
      const g = this.makeGroup([src.tab]);
      insertBeside(d, targetGroupId, g, zone);
      d.activeGroupId = g.id;
      d.recent = [...d.recent.filter((r) => r !== tabId), tabId];
    });
  }

  /** Open a view docked at a zone of a group (used for files dragged in from the explorer). */
  openAt(view: ViewState, targetGroupId: string, zone: DockZone, index?: number): string {
    if (zone === "center") {
      let id = "";
      this.mutate((d) => {
        const g = findGroup(d.root, targetGroupId) ?? findGroup(d.root, d.activeGroupId)!;
        const t = this.makeTab(view);
        if (g.tabs.length === 1 && g.tabs[0].view.type === "empty") g.tabs = [];
        g.tabs.splice(index ?? g.tabs.length, 0, t);
        g.activeTabId = t.id;
        d.activeGroupId = g.id;
        d.recent = [...d.recent, t.id];
        id = t.id;
      });
      return id;
    }
    let id = "";
    this.mutate((d) => {
      const t = this.makeTab(view);
      const g = this.makeGroup([t]);
      insertBeside(d, targetGroupId, g, zone);
      d.activeGroupId = g.id;
      d.recent = [...d.recent, t.id];
      id = t.id;
    });
    return id;
  }

  /** Drag a divider: move `deltaFraction` of the split's size from child index+1 to child index. */
  resize(splitId: string, index: number, deltaFraction: number) {
    this.mutate((d) => {
      const split = findSplit(d.root, splitId);
      if (!split || index < 0 || index >= split.sizes.length - 1) return;
      const a = split.sizes[index];
      const b = split.sizes[index + 1];
      const delta = Math.max(MIN_SIZE - a, Math.min(b - MIN_SIZE, deltaFraction));
      split.sizes[index] = a + delta;
      split.sizes[index + 1] = b - delta;
    });
  }

  /** Double-click a divider: share space evenly. */
  equalize(splitId: string) {
    this.mutate((d) => {
      const split = findSplit(d.root, splitId);
      if (split) split.sizes = split.sizes.map(() => 1 / split.sizes.length);
    });
  }

  /** One-click swap of two adjacent split panes (Left ↔ Right or Top ↕ Bottom). */
  swapSplit(splitId: string, index: number) {
    this.mutate((d) => {
      const split = findSplit(d.root, splitId);
      if (!split || index < 0 || index >= split.children.length - 1) return;
      [split.children[index], split.children[index + 1]] = [split.children[index + 1], split.children[index]];
      [split.sizes[index], split.sizes[index + 1]] = [split.sizes[index + 1], split.sizes[index]];
    });
  }

  /* ---------- keep tabs in sync with the vault ---------- */
  /** A file or folder moved: update every tab and history entry that pointed inside it. */
  renamePath(oldPath: string, newPath: string) {
    const remap = (v: ViewState): ViewState => {
      if (!v.path) return v;
      if (v.path === oldPath) return { ...v, path: newPath };
      if (v.path.startsWith(oldPath + "/")) return { ...v, path: newPath + v.path.slice(oldPath.length) };
      return v;
    };
    this.mutate((d) => {
      for (const g of allGroups(d.root))
        for (const t of g.tabs) {
          t.view = remap(t.view);
          t.back = t.back.map(remap);
          t.forward = t.forward.map(remap);
        }
      d.closed = d.closed.map((c) => ({ ...c, view: remap(c.view), back: c.back.map(remap), forward: c.forward.map(remap) }));
    });
  }

  /** A file was deleted: tabs showing it close (or fall back in their history), history entries drop. */
  removePath(path: string) {
    const gone = (v: ViewState) => !!v.path && (v.path === path || v.path.startsWith(path + "/"));
    this.mutate((d) => {
      const doomed: string[] = [];
      for (const g of allGroups(d.root))
        for (const t of g.tabs) {
          t.back = t.back.filter((v) => !gone(v));
          t.forward = t.forward.filter((v) => !gone(v));
          if (gone(t.view)) {
            if (t.back.length) t.view = t.back.pop()!;
            else doomed.push(t.id);
          }
        }
      for (const id of doomed) {
        const hit = findTab(d.root, id);
        if (!hit) continue;
        hit.group.tabs.splice(hit.index, 1);
        if (hit.group.activeTabId === id) hit.group.activeTabId = hit.group.tabs[Math.min(hit.index, hit.group.tabs.length - 1)]?.id ?? null;
      }
      d.closed = d.closed.filter((c) => !gone(c.view));
    });
  }

  /* ---------- Chrome-style Tab Groups ---------- */

  getTabGroups(): Record<string, ChromeTabGroupMeta> {
    return this.state.tabGroups ?? {};
  }

  private normalizeTabGroupContiguity(d: LayoutState) {
    if (!d.tabGroups) return;
    for (const g of allGroups(d.root)) {
      const seen = new Set<string>();
      const nextTabs: Tab[] = [];
      for (let i = 0; i < g.tabs.length; i++) {
        const t = g.tabs[i];
        const gid = t.tabGroupId && d.tabGroups[t.tabGroupId] ? t.tabGroupId : undefined;
        if (!gid) {
          if (t.tabGroupId) delete t.tabGroupId;
          nextTabs.push(t);
          continue;
        }
        if (seen.has(gid)) continue;
        seen.add(gid);
        for (const cand of g.tabs) {
          if (cand.tabGroupId === gid) nextTabs.push(cand);
        }
      }
      g.tabs = nextTabs;
    }
  }

  private pruneEmptyTabGroups(d: LayoutState) {
    if (!d.tabGroups) return;
    const used = new Set<string>();
    for (const g of allGroups(d.root)) {
      for (const t of g.tabs) {
        if (t.tabGroupId) used.add(t.tabGroupId);
      }
    }
    for (const id of Object.keys(d.tabGroups)) {
      if (!used.has(id)) delete d.tabGroups[id];
    }
  }

  createTabGroup(tabIds: string[], opts?: { title?: string; color?: ChromeTabGroupColor }): string | null {
    let createdId: string | null = null;
    this.mutate((d) => {
      const hits = tabIds
        .map((id) => findTab(d.root, id))
        .filter((h): h is NonNullable<typeof h> => Boolean(h));
      if (hits.length === 0) return;
      d.tabGroups = d.tabGroups ?? {};
      const existingCount = Object.keys(d.tabGroups).length;
      const color = opts?.color ?? CHROME_TAB_GROUP_COLOR_ORDER[existingCount % CHROME_TAB_GROUP_COLOR_ORDER.length];
      const title = opts?.title?.trim() || `그룹 ${existingCount + 1}`;
      const id = this.idGen("cg");
      d.tabGroups[id] = { id, title, color, collapsed: false };
      const anchorGroup = hits[0].group;
      const anchorIdx = hits[0].index;
      const movedTabs: Tab[] = [];
      for (const tabId of tabIds) {
        const hit = findTab(d.root, tabId);
        if (!hit) continue;
        const [tab] = hit.group.tabs.splice(hit.index, 1);
        if (hit.group.activeTabId === tab.id) {
          hit.group.activeTabId = hit.group.tabs[Math.min(hit.index, hit.group.tabs.length - 1)]?.id ?? null;
        }
        tab.tabGroupId = id;
        movedTabs.push(tab);
      }
      const insertAt = Math.min(anchorIdx, anchorGroup.tabs.length);
      anchorGroup.tabs.splice(insertAt, 0, ...movedTabs);
      anchorGroup.activeTabId = movedTabs[0]?.id ?? anchorGroup.activeTabId;
      d.activeGroupId = anchorGroup.id;
      this.pruneEmptyTabGroups(d);
      createdId = id;
    });
    return createdId;
  }

  addTabToGroup(tabId: string, tabGroupId: string) {
    this.mutate((d) => {
      const meta = d.tabGroups?.[tabGroupId];
      if (!meta) return;
      const hit = findTab(d.root, tabId);
      if (!hit) return;
      // Find the pane that already holds members of this tabGroupId
      let targetPane: TabGroup | null = null;
      let lastMemberIdx = -1;
      for (const g of allGroups(d.root)) {
        for (let i = 0; i < g.tabs.length; i++) {
          if (g.tabs[i].tabGroupId === tabGroupId) {
            targetPane = g;
            lastMemberIdx = i;
          }
        }
      }
      const [tab] = hit.group.tabs.splice(hit.index, 1);
      if (hit.group.activeTabId === tab.id) {
        hit.group.activeTabId = hit.group.tabs[Math.min(hit.index, hit.group.tabs.length - 1)]?.id ?? null;
      }
      tab.tabGroupId = tabGroupId;
      const dest = targetPane ?? hit.group;
      const insertIdx =
        targetPane && lastMemberIdx >= 0
          ? Math.min(dest === hit.group && hit.index <= lastMemberIdx ? lastMemberIdx : lastMemberIdx + 1, dest.tabs.length)
          : dest.tabs.length;
      dest.tabs.splice(insertIdx, 0, tab);
      dest.activeTabId = tab.id;
      d.activeGroupId = dest.id;
      meta.collapsed = false;
      this.pruneEmptyTabGroups(d);
    });
  }

  removeTabFromGroup(tabId: string) {
    this.mutate((d) => {
      const hit = findTab(d.root, tabId);
      if (!hit || !hit.tab.tabGroupId) return;
      delete hit.tab.tabGroupId;
      this.pruneEmptyTabGroups(d);
    });
  }

  mergeTabsIntoGroup(dragTabId: string, targetTabId: string) {
    if (dragTabId === targetTabId) return;
    const dragHit = findTab(this.state.root, dragTabId);
    const targetHit = findTab(this.state.root, targetTabId);
    if (!dragHit || !targetHit) return;
    const targetGroupId = targetHit.tab.tabGroupId;
    const dragGroupId = dragHit.tab.tabGroupId;
    if (targetGroupId && this.state.tabGroups?.[targetGroupId]) {
      this.addTabToGroup(dragTabId, targetGroupId);
      return;
    }
    if (dragGroupId && this.state.tabGroups?.[dragGroupId]) {
      this.addTabToGroup(targetTabId, dragGroupId);
      return;
    }
    this.createTabGroup([targetTabId, dragTabId]);
  }

  renameTabGroup(tabGroupId: string, title: string) {
    this.mutate((d) => {
      const meta = d.tabGroups?.[tabGroupId];
      if (!meta) return;
      meta.title = title;
    });
  }

  recolorTabGroup(tabGroupId: string, color: ChromeTabGroupColor) {
    this.mutate((d) => {
      const meta = d.tabGroups?.[tabGroupId];
      if (!meta) return;
      meta.color = color;
    });
  }

  toggleTabGroupCollapsed(tabGroupId: string) {
    this.mutate((d) => {
      const meta = d.tabGroups?.[tabGroupId];
      if (!meta) return;
      meta.collapsed = !meta.collapsed;
    });
  }

  ungroupTabGroup(tabGroupId: string) {
    this.mutate((d) => {
      for (const g of allGroups(d.root)) {
        for (const t of g.tabs) {
          if (t.tabGroupId === tabGroupId) delete t.tabGroupId;
        }
      }
      if (d.tabGroups) delete d.tabGroups[tabGroupId];
    });
  }

  closeTabGroup(tabGroupId: string) {
    this.mutate((d) => {
      for (const g of allGroups(d.root)) {
        const before = g.tabs.length;
        g.tabs = g.tabs.filter((t) => t.tabGroupId !== tabGroupId);
        if (g.tabs.length !== before && !g.tabs.some((t) => t.id === g.activeTabId)) {
          g.activeTabId = g.tabs[0]?.id ?? null;
        }
      }
      if (d.tabGroups) delete d.tabGroups[tabGroupId];
    });
  }

  openTabInGroup(tabGroupId: string, view: ViewState = EMPTY_VIEW): string | null {
    let createdTabId: string | null = null;
    this.mutate((d) => {
      const meta = d.tabGroups?.[tabGroupId];
      if (!meta) return;
      let targetPane: TabGroup | null = null;
      let lastIdx = -1;
      for (const g of allGroups(d.root)) {
        for (let i = 0; i < g.tabs.length; i++) {
          if (g.tabs[i].tabGroupId === tabGroupId) {
            targetPane = g;
            lastIdx = i;
          }
        }
      }
      const dest = targetPane ?? findGroup(d.root, d.activeGroupId) ?? allGroups(d.root)[0];
      if (!dest) return;
      const tab: Tab = { id: this.idGen("t"), view: clone(view), pinned: false, back: [], forward: [], tabGroupId };
      const at = lastIdx >= 0 ? lastIdx + 1 : dest.tabs.length;
      dest.tabs.splice(at, 0, tab);
      dest.activeTabId = tab.id;
      d.activeGroupId = dest.id;
      meta.collapsed = false;
      createdTabId = tab.id;
    });
    return createdTabId;
  }

  /* ---------- persistence ---------- */
  serialize(): LayoutState {
    return clone(this.state);
  }
}

function findSplit(node: LayoutNode, id: string): Split | null {
  if (node.kind === "tabs") return null;
  if (node.id === id) return node;
  for (const c of node.children) {
    const s = findSplit(c, id);
    if (s) return s;
  }
  return null;
}

/** Insert `group` on `side` of the node with id `targetId`, splitting it in half. */
function insertBeside(d: LayoutState, targetId: string, group: TabGroup, side: Exclude<DockZone, "center">) {
  const direction: Split["direction"] = side === "left" || side === "right" ? "row" : "column";
  const before = side === "left" || side === "top";
  const parentInfo = findParent(d.root, targetId);
  if (parentInfo && parentInfo.parent.direction === direction) {
    const { parent, index } = parentInfo;
    const half = parent.sizes[index] / 2;
    parent.sizes[index] = half;
    const at = before ? index : index + 1;
    parent.children.splice(at, 0, group);
    parent.sizes.splice(at, 0, half);
    return;
  }
  const target = parentInfo ? parentInfo.parent.children[parentInfo.index] : d.root;
  const split: Split = {
    kind: "split",
    id: `s-${group.id}`,
    direction,
    children: before ? [group, target] : [target, group],
    sizes: [0.5, 0.5],
  };
  if (parentInfo) parentInfo.parent.children[parentInfo.index] = split;
  else d.root = split;
}

function isValidState(s: LayoutState): boolean {
  try {
    return !!s && !!s.root && allGroups(s.root).length > 0 && Array.isArray(s.closed) && Array.isArray(s.recent);
  } catch {
    return false;
  }
}
