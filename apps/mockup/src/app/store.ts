import { useCallback, useContext, useRef, useSyncExternalStore } from "react";
import { Vault, loadVault, normalizePath, type TFile } from "@just-demo/vault";
import { ExplorerModel, type ExplorerPersisted } from "@just-demo/file-explorer";
import { LayoutModel, TabVisibleContext, type LayoutState, type ViewState } from "@just-demo/tab-layout";
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, type DocStats, type MarkdownViewApi, type ViewMode } from "@just-demo/editor";
import { notice } from "@just-demo/ui";
import { buildSampleVault } from "../sample-vault";
import { DEMO_ARTICLE_CONTENT, DEMO_ARTICLE_PATH } from "../jenni/useInlineGhost";
import { OBSIDIAN_DOCS_FILES, OBSIDIAN_DOCS_HOME_PATH } from "../jenni/obsidian-docs-sample";
import {
  VIBE_DOCS_OUTLINE_CONTENT,
  VIBE_DOCS_OUTLINE_PATH,
  VIBE_DOCS_REPORT_CONTENT,
  VIBE_DOCS_REPORT_PATH,
} from "../jenni/vibe-docs-report";
import {
  CITATION_TEST_MD_CONTENT,
  CITATION_TEST_MD_PATH,
  OUTLINE_TEST_PATH,
  createOutlineTestDemoNode,
} from "../jenni/citation-test-seed";
import {
  FABRIC_TEST_MD_CONTENT,
  FABRIC_TEST_MD_PATH,
  READWISE_TEST_MD_CONTENT,
  READWISE_TEST_MD_PATH,
} from "../jenni/readwise-test-seed";
import {
  PARIS_BINARY_ASSETS,
  PARIS_BLOG_PATH,
  PARIS_BLOG_STARTER_CONTENT,
  PARIS_OUTLINE_CONTENT,
  PARIS_OUTLINE_PATH,
} from "../jenni/paris-travel-seed";
import { outlineIndexText, readOutlineText, retargetOutlineFiles, writeOutlineText } from "../outline/outline-document";
import { DEMO_VAULT_ID, resolveCurrentVault, vaultKeyPrefix } from "./vaults";
import { getPreloadedVaultSnapshot, idbDeleteVaultSnapshot, persistVaultToIdb } from "./vault-idb";

/** The vault this browser tab shows (Obsidian: one vault per window). */
export const currentVault = resolveCurrentVault();
const KEY = vaultKeyPrefix(currentVault.id);
const storage = typeof localStorage !== "undefined" ? localStorage : null;

function load<T>(name: string): T | null {
  try {
    const raw = storage?.getItem(KEY + name);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
function save(name: string, value: unknown) {
  try {
    storage?.setItem(KEY + name, JSON.stringify(value));
  } catch {
    /* ignore quota */
  }
}

/* ------------------------------------------------------------------ */
/* tiny store                                                          */
/* ------------------------------------------------------------------ */

export function createStore<T extends object>(initial: T, persistAs?: string) {
  let value: T = persistAs ? { ...initial, ...(load<Partial<T>>(persistAs) ?? {}) } : initial;
  const subs = new Set<() => void>();
  const store = {
    get: () => value,
    set: (patch: Partial<T>) => {
      value = { ...value, ...patch };
      if (persistAs) save(persistAs, value);
      subs.forEach((s) => s());
    },
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
  return store;
}

const noop = () => {};

/**
 * `useSyncExternalStore` that stands still inside a hidden tab and catches up when the tab is shown.
 * `get` must return the same value until something changes; `subscribe` must be a stable function.
 */
export function useLive<T>(subscribe: (fn: () => void) => () => void, get: () => T): T {
  const live = useContext(TabVisibleContext);
  const last = useRef<{ value: T } | null>(null);
  const sub = useCallback((fn: () => void) => (live ? subscribe(fn) : noop), [live, subscribe]);
  const value = useSyncExternalStore(sub, () => (live || !last.current ? get() : last.current.value));
  last.current = { value };
  return value;
}

/** Follow a store, or with `select` only one value of it (the component is then drawn again only when that value changes). */
export function useStore<T extends object>(store: { get: () => T; subscribe: (fn: () => void) => () => void }): T;
export function useStore<T extends object, V>(store: { get: () => T; subscribe: (fn: () => void) => () => void }, select: (state: T) => V): V;
export function useStore<T extends object, V>(store: { get: () => T; subscribe: (fn: () => void) => () => void }, select?: (state: T) => V): T | V {
  return useLive<T | V>(store.subscribe, () => (select ? select(store.get()) : store.get()));
}

/** Follow the tab layout. */
export const useLayoutState = (): LayoutState => useLive(layout.subscribe, layout.getState);

/* ------------------------------------------------------------------ */
/* settings / ui state                                                 */
/* ------------------------------------------------------------------ */

export interface Settings {
  theme: "light" | "dark";
  readableLineWidth: boolean;
  showInlineTitle: boolean;
  defaultMode: Exclude<ViewMode, "reading">;
  confirmDelete: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  leftTab: "files" | "search" | "bookmarks" | "groups" | "highlights" | "templates";
  /** Settings → Editor → "Convert pasted HTML to Markdown". */
  autoConvertHtml: boolean;
  /** Settings → Files and links → "Default location for new attachments" ("/", "./", "./sub" or a folder). */
  attachmentFolderPath: string;
  /** Outliner settings: how big an attached file looks, per kind (image, pdf…). */
  outlineFileDisplay: Record<string, "title" | "small" | "large">;
  /** While a source is open beside the document: what was folded away, to bring back when it closes. */
  readingRestore: { leftOpen: boolean; scaffoldTabIds: string[] } | null;
}

const prefersDark = typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches;

export const settings = createStore<Settings>(
  {
    theme: prefersDark ? "dark" : "light",
    readableLineWidth: true,
    showInlineTitle: true,
    defaultMode: "live",
    confirmDelete: true,
    leftOpen: true,
    rightOpen: true,
    leftWidth: 300,
    rightWidth: 420,
    leftTab: "files",
    autoConvertHtml: true,
    attachmentFolderPath: "/",
    outlineFileDisplay: {},
    readingRestore: null,
  },
  "settings",
);

export const ui = createStore<{
  stats: DocStats | null;
  cursorLine: number;
  searchQuery: string;
  searchFocus: number;
  recent: string[];
}>({ stats: null, cursorLine: 0, searchQuery: "", searchFocus: 0, recent: load<string[]>("recent") ?? [] });

/** Per-tab one-shot requests (focus the editor, scroll to a line). */
export const tabRequests = createStore<{ focus: Record<string, number>; reveal: Record<string, { line: number; nonce: number }> }>({
  focus: {},
  reveal: {},
});
let nonce = 0;
function requestFocus(tabId: string) {
  tabRequests.set({ focus: { ...tabRequests.get().focus, [tabId]: ++nonce } });
}
function requestReveal(tabId: string, line: number) {
  tabRequests.set({ reveal: { ...tabRequests.get().reveal, [tabId]: { line, nonce: ++nonce } } });
}

/** API of the editor in the focused tab (outline, editor commands). */
export const activeEditor: { api: MarkdownViewApi | null } = { api: null };

/* ------------------------------------------------------------------ */
/* vault / explorer / layout                                           */
/* ------------------------------------------------------------------ */

const initialSnapshot = getPreloadedVaultSnapshot(KEY + "vault");
export let vault: Vault = initialSnapshot
  ? Vault.fromSnapshot(initialSnapshot)
  : (loadVault(storage ?? memoryStorage(), KEY + "vault") ??
    (currentVault.id === DEMO_VAULT_ID ? buildSampleVault() : new Vault({ name: currentVault.name })));
vault.name = currentVault.name;
vault.registerTextExtractor("outline", outlineIndexText);
let warnedQuota = false;
let stopPersist = persistVaultToIdb(vault, KEY + "vault", 600, () => {
  if (warnedQuota) return;
  warnedQuota = true;
  notice("IndexedDB 저장 중 오류가 발생했습니다. 브라우저 저장 공간을 확인해 주세요.", 8000);
});

export const explorer = new ExplorerModel(vault, load<ExplorerPersisted>("explorer") ?? { expanded: ["1. 프로젝트", "1. 프로젝트/AI 문서 어시스턴트"] });
explorer.subscribe(() => save("explorer", explorer.persisted()));

export const layout = new LayoutModel(load<LayoutState>("layout"));
layout.subscribe(() => save("layout", layout.serialize()));
/** Permanently delete all files/folders in `.trash`. Returns how many top-level items were removed. */
export function emptyTrash(): number {
  const items = vault.listTrash();
  for (const entry of items) {
    vault.delete(entry, { recursive: true });
  }
  return items.length;
}

// One-time seed helper: prevents deleted demo files from respawning on reload.
function runSeedOnce(flag: string, fn: () => void) {
  if (load<boolean>(flag)) return;
  fn();
  save(flag, true);
}

const isReturningVault = Boolean(initialSnapshot || load("layout"));

// Ensure the Jenni writing demo note exists on first visit (never respawn if user deleted it).
runSeedOnce("seed-demo-article", () => {
  if (currentVault.id === DEMO_VAULT_ID && !isReturningVault && !vault.getFileByPath(DEMO_ARTICLE_PATH)) {
    vault.create(DEMO_ARTICLE_PATH, DEMO_ARTICLE_CONTENT);
    layout.open(viewFor(vault.getFileByPath(DEMO_ARTICLE_PATH)!), "tab");
  }
});
// Ensure the Obsidian Developer Docs sample pages exist on first visit (never respawn if user deleted them).
runSeedOnce("seed-obsidian-docs", () => {
  if (currentVault.id === DEMO_VAULT_ID && !isReturningVault && !vault.getFileByPath(OBSIDIAN_DOCS_HOME_PATH)) {
    for (const [docPath, docContent] of OBSIDIAN_DOCS_FILES) {
      if (!vault.getFileByPath(docPath)) vault.create(docPath, docContent);
    }
    const docsHome = vault.getFileByPath(OBSIDIAN_DOCS_HOME_PATH);
    if (docsHome) layout.open(viewFor(docsHome), "tab");
  }
});
// Ensure the VibeDocStudio Docs implementation report + master .outline scaffold exist once.
runSeedOnce("seed-vibe-docs", () => {
  if (currentVault.id === DEMO_VAULT_ID && !isReturningVault) {
    if (!vault.getFileByPath(VIBE_DOCS_OUTLINE_PATH)) {
      vault.create(VIBE_DOCS_OUTLINE_PATH, VIBE_DOCS_OUTLINE_CONTENT);
    }
    if (!vault.getFileByPath(VIBE_DOCS_REPORT_PATH)) {
      vault.create(VIBE_DOCS_REPORT_PATH, VIBE_DOCS_REPORT_CONTENT);
      const reportFile = vault.getFileByPath(VIBE_DOCS_REPORT_PATH);
      if (reportFile) {
        layout.open(viewFor(reportFile), "tab");
        explorer.reveal(VIBE_DOCS_REPORT_PATH);
      }
    }
  }
});
// Ensure the Paris travel blog demo outline, media assets (images, PDF, MP4), and starter note exist once.
runSeedOnce("seed-paris-travel", () => {
  if (currentVault.id !== DEMO_VAULT_ID) return;
  for (const [assetPath, assetData] of PARIS_BINARY_ASSETS) {
    if (!vault.getFileByPath(assetPath)) {
      vault.create(assetPath, assetData);
    }
  }
  const existingParisOutline = vault.getFileByPath(PARIS_OUTLINE_PATH);
  if (!existingParisOutline) {
    vault.create(PARIS_OUTLINE_PATH, PARIS_OUTLINE_CONTENT);
  } else {
    const raw = vault.read(existingParisOutline);
    if (raw.includes("핵심 아이디어와 생각의 흐름을 여기에 작성하세요")) {
      vault.modify(existingParisOutline, PARIS_OUTLINE_CONTENT);
    }
  }
  if (!vault.getFileByPath(PARIS_BLOG_PATH)) {
    vault.create(PARIS_BLOG_PATH, PARIS_BLOG_STARTER_CONTENT);
  }
});
// Ensure the NotebookLM Footnote & Source Citation test sandbox page exists once and opens right away.
const hasCitationTestTab = layout
  .getGroups()
  .some((g) => g.tabs.some((t) => t.view.path === CITATION_TEST_MD_PATH));
if (currentVault.id === DEMO_VAULT_ID && hasCitationTestTab && !vault.getFileByPath(CITATION_TEST_MD_PATH)) {
  vault.create(CITATION_TEST_MD_PATH, CITATION_TEST_MD_CONTENT);
}
runSeedOnce("seed-citation-test-v3", () => {
  if (currentVault.id !== DEMO_VAULT_ID) return;
  if (!vault.getFileByPath(CITATION_TEST_MD_PATH)) {
    vault.create(CITATION_TEST_MD_PATH, CITATION_TEST_MD_CONTENT);
  }
  const testFile = vault.getFileByPath(CITATION_TEST_MD_PATH);
  if (testFile) {
    const alreadyOpen = layout.getGroups().some((g) => g.tabs.some((t) => t.view.path === CITATION_TEST_MD_PATH));
    if (!alreadyOpen) layout.open(viewFor(testFile), "tab");
    explorer.reveal(CITATION_TEST_MD_PATH);
  }
});

// Ensure the Fabric Self-Organizing AI test page exists once and opens right away.
const hasFabricTestTab = layout
  .getGroups()
  .some((g) => g.tabs.some((t) => t.view.path === FABRIC_TEST_MD_PATH));
if (currentVault.id === DEMO_VAULT_ID && hasFabricTestTab && !vault.getFileByPath(FABRIC_TEST_MD_PATH)) {
  vault.create(FABRIC_TEST_MD_PATH, FABRIC_TEST_MD_CONTENT);
}
runSeedOnce("seed-fabric-test-v1", () => {
  if (currentVault.id !== DEMO_VAULT_ID) return;
  if (!vault.getFileByPath(FABRIC_TEST_MD_PATH)) {
    vault.create(FABRIC_TEST_MD_PATH, FABRIC_TEST_MD_CONTENT);
  }
  const fbFile = vault.getFileByPath(FABRIC_TEST_MD_PATH);
  if (fbFile) {
    const alreadyOpen = layout.getGroups().some((g) => g.tabs.some((t) => t.view.path === FABRIC_TEST_MD_PATH));
    if (!alreadyOpen) layout.open(viewFor(fbFile), "tab");
    explorer.reveal(FABRIC_TEST_MD_PATH);
  }
});
const hasReadwiseTestTab = layout
  .getGroups()
  .some((g) => g.tabs.some((t) => t.view.path === READWISE_TEST_MD_PATH));
if (currentVault.id === DEMO_VAULT_ID && hasReadwiseTestTab && !vault.getFileByPath(READWISE_TEST_MD_PATH)) {
  vault.create(READWISE_TEST_MD_PATH, READWISE_TEST_MD_CONTENT);
}
runSeedOnce("seed-readwise-test-v1", () => {
  if (currentVault.id !== DEMO_VAULT_ID) return;
  if (!vault.getFileByPath(READWISE_TEST_MD_PATH)) {
    vault.create(READWISE_TEST_MD_PATH, READWISE_TEST_MD_CONTENT);
  }
  const rwFile = vault.getFileByPath(READWISE_TEST_MD_PATH);
  if (rwFile) {
    const alreadyOpen = layout.getGroups().some((g) => g.tabs.some((t) => t.view.path === READWISE_TEST_MD_PATH));
    if (!alreadyOpen) layout.open(viewFor(rwFile), "tab");
    explorer.reveal(READWISE_TEST_MD_PATH);
  }
});

// Seed footnote & comment demo bullets into `3. 자료/아웃라인 테스트.outline` once (preserving user's existing bullets).
runSeedOnce("seed-outline-test-demo-v1", () => {
  if (currentVault.id !== DEMO_VAULT_ID) return;
  const f = vault.getFileByPath(OUTLINE_TEST_PATH);
  if (!f) return;
  const { project } = readOutlineText(vault.read(f), f.basename);
  if (!project) return;
  if (!project.rootNodes.some((n) => n.id === "ol-cit-test-root")) {
    const nextProject = {
      ...project,
      rootNodes: [...project.rootNodes, createOutlineTestDemoNode()],
      updatedAt: Date.now(),
    };
    vault.modify(f, writeOutlineText(nextProject, f.basename));
  }
});
if (!load<boolean>("trash-emptied-20261223")) {
  emptyTrash();
  save("trash-emptied-20261223", true);
}
if (!load("layout")) {
  const demo = vault.getFileByPath(DEMO_ARTICLE_PATH) ?? vault.getFileByPath("Welcome.md");
  if (demo) layout.open(viewFor(demo), "current");
}

function wireVault(v: Vault) {
  return v.subscribe((e) => {
    if (e.type === "rename") {
      layout.renamePath(e.oldPath, e.file.path);
      // Files attached to outline bullets follow the rename (a folder rename moves everything inside).
      const moved = e.file.path;
      const moves = v
        .getFiles()
        .filter((f) => f.path === moved || f.path.startsWith(moved + "/"))
        .map((f) => ({ file: f, oldPath: e.oldPath + f.path.slice(moved.length) }));
      queueMicrotask(() => retargetOutlineFiles(v, moves));
      const map = (p: string) => (p === e.oldPath ? e.file.path : p.startsWith(e.oldPath + "/") ? e.file.path + p.slice(e.oldPath.length) : p);
      setRecent(ui.get().recent.map(map));
    }
    if (e.type === "delete") {
      layout.removePath(e.path);
      setRecent(ui.get().recent.filter((p) => p !== e.path && !p.startsWith(e.path + "/")));
    }
  });
}
wireVault(vault);

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

/** Wipe local changes and reload the original demo vault. */
export async function resetDemo() {
  stopPersist();
  for (const k of [
    "vault",
    "layout",
    "explorer",
    "recent",
    "seed-demo-article",
    "seed-obsidian-docs",
    "seed-vibe-docs",
    "seed-paris-travel",
    "seed-citation-test-v3",
    "trash-emptied-20261223",
  ]) {
    storage?.removeItem(KEY + k);
  }
  await idbDeleteVaultSnapshot(KEY + "vault");
  location.reload();
}

/* ------------------------------------------------------------------ */
/* opening files                                                       */
/* ------------------------------------------------------------------ */

const IMAGE: readonly string[] = IMAGE_EXTENSIONS;

export function viewTypeFor(file: TFile): string {
  if (file.extension === "md") return "markdown";
  if (IMAGE.includes(file.extension)) return "image";
  if (file.extension === "pdf") return "pdf";
  if (file.extension === "outline") return "outline";
  if (AUDIO_EXTENSIONS.includes(file.extension)) return "audio";
  if (VIDEO_EXTENSIONS.includes(file.extension)) return "video";
  return file.extension || "unknown";
}

export function viewFor(file: TFile, mode?: ViewMode): ViewState {
  return { type: viewTypeFor(file), path: file.path, ...(file.extension === "md" ? { mode: mode ?? settings.get().defaultMode } : {}) };
}

function setRecent(list: string[]) {
  const uniq = [...new Set(list)].slice(0, 30);
  ui.set({ recent: uniq });
  save("recent", uniq);
}

export type OpenHow = "current" | "tab" | "split" | "split-down";

/** Something shown next to the document (a source, web page or file), not the document being written. */
export const isReferenceView = (v: ViewState) => v.type === "source-reader" || v.beside === true;

export const visibleTabs = () => {
  const activeGroupId = layout.getActiveGroup().id;
  return [...layout.getGroups()]
    .sort((a, b) => Number(b.id === activeGroupId) - Number(a.id === activeGroupId))
    .flatMap((g) => g.tabs.filter((t) => t.id === g.activeTabId));
};

/** The document being written, even while the source next to it has the focus or covers it. */
export function getWritingTab() {
  const docs = visibleTabs().filter((t) => !isReferenceView(t.view));
  const isEditableDoc = (t: (typeof docs)[number]) => t.view.type === "markdown" || t.view.type === "outline";
  const active = layout.getActiveTab();
  if (active && isEditableDoc(active) && !isReferenceView(active.view)) return active;
  return (
    docs.find(isEditableDoc) ??
    docs[0] ??
    layout.getGroups().flatMap((g) => g.tabs).find((t) => isEditableDoc(t) && !isReferenceView(t.view)) ??
    null
  );
}

/** View state of an external URL in the Obsidian-style Web Viewer. */
export function webViewFor(url: string, label?: string): ViewState | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let title = label?.trim() || "";
  if (!title || title.length > 32) {
    try {
      title = new URL(normalized).hostname.replace(/^www\./, "");
    } catch {
      title = normalized;
    }
  }
  return { type: "webviewer", url: normalized, title };
}

export function openFile(path: string, how: OpenHow = "current", opts: { focus?: boolean; line?: number; state?: Record<string, unknown> } = {}): string | null {
  const file = vault.getFileByPath(path);
  if (!file) return null;
  // Obsidian rule: always open in the currently active split group (left or right).
  const active = layout.getActiveTab();
  const keepMode = how === "current" && active && !active.pinned && typeof active.view.mode === "string" ? (active.view.mode as ViewMode) : undefined;
  const view = { ...viewFor(file, keepMode), ...opts.state };
  let tabId: string;
  if (how === "split") {
    const groups = layout.getGroups();
    if (groups.length >= 2) {
      // Reuse an existing split group instead of proliferating 3rd/4th columns.
      const writing = getWritingTab();
      const writingGroupId = writing ? groups.find((g) => g.tabs.some((t) => t.id === writing.id))?.id : undefined;
      const activeGroupId = layout.getActiveGroup().id;
      const targetGroup =
        groups.find((g) => g.id !== (writingGroupId ?? activeGroupId)) ??
        groups.find((g) => g.id !== activeGroupId) ??
        groups[1];
      const existing = targetGroup.tabs.find((t) => t.view.path === path);
      if (existing) {
        layout.updateViewState(existing.id, view);
        layout.activateTab(existing.id);
        tabId = existing.id;
      } else {
        tabId = layout.openAt(view, targetGroup.id, "center");
      }
    } else {
      tabId = layout.open(view, "split-right");
    }
  } else {
    const mode = how === "split-down" ? "split-down" : how;
    tabId = layout.open(view, mode);
  }
  setRecent([path, ...ui.get().recent]);
  if (opts.line !== undefined) requestReveal(tabId, opts.line);
  if (opts.focus !== false) requestFocus(tabId);
  return tabId;
}

/** Follow a link the way Obsidian does: resolve, jump to #heading, or create the missing note. */
export function openLinkText(linktext: string, sourcePath: string, newTab: boolean) {
  const hash = linktext.indexOf("#");
  const target = hash === -1 ? linktext : linktext.slice(0, hash);
  const sub = hash === -1 ? "" : linktext.slice(hash + 1).replace(/^\^/, "");
  let file = target ? vault.resolveLink(target, sourcePath) : vault.getFileByPath(sourcePath);
  if (!file) {
    const path = normalizePath(/\.[a-z0-9]+$/i.test(target) ? target : `${target}.md`);
    try {
      file = vault.create(path, "");
      notice(`Created "${file.basename}"`);
    } catch (err) {
      notice(String((err as Error).message));
      return;
    }
  }
  let line: number | undefined;
  const rawSub = hash === -1 ? "" : linktext.slice(hash + 1);
  if (rawSub.startsWith("^") && file.extension === "md") {
    line = blockLine(vault.read(file), rawSub.slice(1));
  } else if (sub && file.extension === "md") {
    const last = sub.split("#").pop()!.toLowerCase();
    line = vault.getHeadings(file).find((h) => h.text.toLowerCase() === last)?.line;
  }
  // [[file.pdf#page=3]] opens that page; [[x.outline#nodeId]] zooms into that bullet.
  const state: Record<string, unknown> = { nonce: Date.now() };
  if (file.extension === "pdf") {
    const q = new URLSearchParams(rawSub);
    state.page = Number(q.get("page")) || 1;
    state.selection = q.get("selection");
  }
  if (file.extension === "outline") state.zoom = rawSub || null;
  const sameTab = !newTab && file.path === sourcePath && layout.getActiveTab()?.view.path === sourcePath;
  if (sameTab && line !== undefined) {
    activeEditor.api?.scrollToLine(line);
    return;
  }
  const active = layout.getActiveTab();
  if (!newTab && active?.view.path === file.path && file.extension !== "md") {
    layout.updateViewState(active.id, state);
    return;
  }
  openFile(file.path, newTab ? "tab" : "current", { line, state: file.extension === "md" ? undefined : state });
}

/** 0-based line of block `^id` (a standalone `^id` line marks the block above it). */
export function blockLine(text: string, id: string): number | undefined {
  const lines = text.split("\n");
  const re = new RegExp(`(^|\\s)\\^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`);
  const i = lines.findIndex((l) => re.test(l));
  if (i === -1) return undefined;
  if (lines[i].trim() !== `^${id}`) return i;
  let j = i - 1;
  while (j > 0 && !lines[j].trim()) j--;
  // Back to the first line of that paragraph / list.
  while (j > 0 && lines[j - 1].trim()) j--;
  return Math.max(0, j);
}

export function createNewNote(how: OpenHow = "current", folder = "") {
  const path = vault.getAvailablePathInFolder(folder, "Untitled", "md");
  const file = vault.create(path, "");
  const active = layout.getActiveTab();
  const where = how === "current" && active && active.view.type !== "empty" ? "tab" : how;
  const tabId = openFile(file.path, where, { focus: false });
  // Obsidian focuses the inline title with the name selected.
  setTimeout(() => {
    const leaf = document.querySelector(".workspace-leaf.mod-active .inline-title") as HTMLElement | null;
    if (!leaf) return;
    leaf.focus();
    const range = document.createRange();
    range.selectNodeContents(leaf);
    const sel = getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, 30);
  return tabId;
}

export function setTabMode(tabId: string, mode: ViewMode) {
  layout.updateViewState(tabId, { mode });
  requestFocus(tabId);
}

export function openSearch(query?: string) {
  settings.set({ leftOpen: true, leftTab: "search" });
  ui.set({ searchQuery: query ?? ui.get().searchQuery, searchFocus: ui.get().searchFocus + 1 });
}
