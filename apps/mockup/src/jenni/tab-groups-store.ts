import {
  CHROME_TAB_GROUP_COLORS,
  type ChromeTabGroupColor,
  type LayoutModel,
} from "@just-demo/tab-layout";
import { layout, vault } from "../app/store";
import { CITATION_TEST_MD_PATH, OUTLINE_TEST_PATH } from "./citation-test-seed";

function makeStore<T extends object>(initial: T) {
  let value: T = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (patch: Partial<T>) => {
      value = { ...value, ...patch };
      subs.forEach((s) => s());
    },
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

/* ------------------------------------------------------------------ */
/* 1. Bookmarks (책갈피 / 즐겨찾기) — Obsidian-style persistent store   */
/* ------------------------------------------------------------------ */

const BOOKMARKS_KEY = "just-demo:bookmarks:v1";

export interface BookmarksState {
  paths: string[];
}

function loadBookmarks(): string[] {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string");
    }
  } catch {
    /* ignore */
  }
  // Seed 2 helpful default bookmarks on first visit (never touch `vault` at module init time to avoid circular TDZ)
  return [CITATION_TEST_MD_PATH, OUTLINE_TEST_PATH];
}

function saveBookmarks(paths: string[]) {
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(paths));
  } catch {
    /* ignore */
  }
}

export const bookmarksStore = makeStore<BookmarksState>({
  paths: loadBookmarks(),
});

export function isBookmarked(path: string): boolean {
  return bookmarksStore.get().paths.includes(path);
}

export function toggleBookmark(path: string): boolean {
  const cur = bookmarksStore.get().paths;
  const exists = cur.includes(path);
  const next = exists ? cur.filter((p) => p !== path) : [path, ...cur];
  bookmarksStore.set({ paths: next });
  saveBookmarks(next);
  return !exists;
}

export function removeBookmark(path: string) {
  const cur = bookmarksStore.get().paths;
  if (!cur.includes(path)) return;
  const next = cur.filter((p) => p !== path);
  bookmarksStore.set({ paths: next });
  saveBookmarks(next);
}

/* ------------------------------------------------------------------ */
/* 2. AI Composer ↔ Tab Groups Context Store (VibeDocStudio spec)      */
/* ------------------------------------------------------------------ */

export type AiTabContextMode = "active-group" | "manual" | "off";

export interface AiTabContextState {
  mode: AiTabContextMode;
  selectedPaths: string[];
}

export const aiTabContextStore = makeStore<AiTabContextState>({
  mode: "active-group",
  selectedPaths: [],
});

export interface OpenTabSummary {
  tabId: string;
  path: string;
  title: string;
  active: boolean;
  tabGroupId?: string;
}

export interface OpenTabGroupSummary {
  id: string;
  title: string;
  color: ChromeTabGroupColor;
  hex: string;
  active: boolean;
  collapsed: boolean;
  tabs: OpenTabSummary[];
}

export interface OpenTabsSnapshot {
  groups: OpenTabGroupSummary[];
  ungrouped: OpenTabSummary[];
  allTabs: OpenTabSummary[];
  activeTabPath: string | null;
  activeTabGroupId: string | null;
}

export function getOpenTabsSnapshot(model: LayoutModel = layout): OpenTabsSnapshot {
  const activeTab = model.getActiveTab();
  const activeTabPath = activeTab?.view.path ?? null;
  const activeTabGroupId = activeTab?.tabGroupId ?? null;
  const tabGroups = model.getTabGroups();

  const groupBuckets = new Map<string, OpenTabSummary[]>();
  const ungrouped: OpenTabSummary[] = [];

  for (const pane of model.getGroups()) {
    for (const tab of pane.tabs) {
      const p = tab.view.path;
      if (!p) continue;
      const file = vault.getFileByPath(p);
      const title = file ? (file.extension === "md" ? file.basename : file.name) : p.split("/").pop() ?? p;
      const summary: OpenTabSummary = {
        tabId: tab.id,
        path: p,
        title,
        active: tab.id === activeTab?.id,
        tabGroupId: tab.tabGroupId,
      };
      if (tab.tabGroupId && tabGroups[tab.tabGroupId]) {
        const list = groupBuckets.get(tab.tabGroupId) ?? [];
        list.push(summary);
        groupBuckets.set(tab.tabGroupId, list);
      } else {
        ungrouped.push(summary);
      }
    }
  }

  const groups: OpenTabGroupSummary[] = [];
  for (const [id, meta] of Object.entries(tabGroups)) {
    const tabs = groupBuckets.get(id) ?? [];
    if (tabs.length === 0) continue;
    groups.push({
      id,
      title: meta.title.trim() || "이름 없는 그룹",
      color: meta.color,
      hex: CHROME_TAB_GROUP_COLORS[meta.color]?.hex ?? "#7c3aed",
      active: id === activeTabGroupId,
      collapsed: meta.collapsed,
      tabs,
    });
  }

  const allTabs = [...groups.flatMap((g) => g.tabs), ...ungrouped];
  return { groups, ungrouped, allTabs, activeTabPath, activeTabGroupId };
}

export function resolveSelectedAiTabPaths(
  snapshot: OpenTabsSnapshot = getOpenTabsSnapshot(),
  state: AiTabContextState = aiTabContextStore.get(),
): string[] {
  if (state.mode === "off") return [];
  if (state.mode === "active-group") {
    if (snapshot.activeTabGroupId) {
      const activeGroup = snapshot.groups.find((g) => g.id === snapshot.activeTabGroupId);
      if (activeGroup) return [...new Set(activeGroup.tabs.map((t) => t.path))];
    }
    return snapshot.activeTabPath ? [snapshot.activeTabPath] : [];
  }
  // Manual mode: keep only currently open paths
  const openSet = new Set<string>([
    ...snapshot.groups.flatMap((g) => g.tabs.map((t) => t.path)),
    ...snapshot.ungrouped.map((t) => t.path),
  ]);
  return state.selectedPaths.filter((p) => openSet.has(p));
}

export function setAiTabContextMode(mode: AiTabContextMode, seedPaths?: string[]) {
  aiTabContextStore.set({
    mode,
    selectedPaths:
      mode === "manual"
        ? [...new Set(seedPaths ?? aiTabContextStore.get().selectedPaths)]
        : aiTabContextStore.get().selectedPaths,
  });
}

export function toggleAiTabPath(path: string, checked: boolean, currentSelected: string[]) {
  const next = checked
    ? [...new Set([...currentSelected, path])]
    : currentSelected.filter((p) => p !== path);
  aiTabContextStore.set({ mode: "manual", selectedPaths: next });
}

export function toggleAiTabPaths(paths: string[], checked: boolean, currentSelected: string[]) {
  const set = new Set(currentSelected);
  for (const p of paths) {
    if (checked) set.add(p);
    else set.delete(p);
  }
  aiTabContextStore.set({ mode: "manual", selectedPaths: [...set] });
}
