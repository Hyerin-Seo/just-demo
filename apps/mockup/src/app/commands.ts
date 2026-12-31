import { createNewOutline } from "../outline/outline-commands";
import { openVaultChooser } from "./vault-switcher";
import { toggleOutlineViewMode } from "../outline/OutlineLeaf";
import { exportOutline } from "./views";
import { foldAll, unfoldAll } from "@codemirror/language";
import { openSearchPanel } from "@codemirror/search";
import type { StateCommand } from "@codemirror/state";
import {
  insertMarkdownLink,
  insertWikiLink,
  setHeading,
  toggleBold,
  toggleBulletList,
  toggleCheckbox,
  toggleComment,
  toggleHighlight,
  toggleInlineCode,
  toggleItalic,
  toggleNumberedList,
  toggleStrikethrough,
  deleteParagraph,
} from "@just-demo/editor";
import { dirname } from "@just-demo/vault";
import { closeSuggest, isMac, notice, openConfirm, openSuggest } from "@just-demo/ui";
import {
  activeEditor,
  createNewNote,
  emptyTrash,
  explorer,
  layout,
  openFile,
  openSearch,
  resetDemo,
  setTabMode,
  settings,
  ui,
  vault,
} from "./store";

export interface Command {
  id: string;
  name: string;
  /** Obsidian default hotkeys, then browser-safe fallbacks. Format: "Mod+Shift+K". */
  hotkeys?: string[];
  run: () => void;
  /** Only listed when it can run. */
  when?: () => boolean;
}

const activeFile = () => {
  const p = layout.getActiveTab()?.view.path;
  return p ? vault.getFileByPath(p) : null;
};
const activeTabId = () => layout.getActiveTab()?.id;
const editorView = () => activeEditor.api?.getEditorView() ?? null;
const hasEditor = () => !!activeFile() && activeFile()!.extension === "md" && layout.getActiveTab()?.view.mode !== "reading";

function editorCmd(cmd: StateCommand) {
  return () => {
    const v = editorView();
    if (!v) return;
    cmd({ state: v.state, dispatch: v.dispatch });
    v.focus();
  };
}

export function openQuickSwitcher() {
  const recent = ui.get().recent;
  const files = vault.getFiles();
  const rank = (p: string) => {
    const i = recent.indexOf(p);
    return i === -1 ? 1e6 : i;
  };
  const sorted = [...files].sort((a, b) => rank(a.path) - rank(b.path) || b.stat.mtime - a.stat.mtime);
  openSuggest({
    placeholder: "Find or create a note...",
    items: sorted.map((f) => ({
      id: f.path,
      text: f.extension === "md" ? f.path.slice(0, -3) : f.path,
      aux: f.extension !== "md" ? f.extension.toUpperCase() : undefined,
    })),
    createItem: (q) => (vault.getFileByPath(q.endsWith(".md") ? q : `${q}.md`) ? null : { id: "__create__", text: q, note: "Enter to create", data: q }),
    instructions: [
      { command: "↑↓", purpose: "to navigate" },
      { command: "↵", purpose: "to open" },
      { command: isMac ? "⌘ ↵" : "ctrl ↵", purpose: "to open in new tab" },
      { command: isMac ? "⌘ ⌥ ↵" : "ctrl alt ↵", purpose: "to open to the right" },
      { command: "shift ↵", purpose: "to create" },
      { command: "esc", purpose: "to dismiss" },
    ],
    onChoose: (item, ev) => {
      if (item.id === "__create__" || (ev.shift && ev.query.trim())) {
        const name = (item.id === "__create__" ? (item.data as string) : ev.query).trim();
        const path = name.endsWith(".md") ? name : `${name}.md`;
        try {
          vault.create(path, "");
        } catch (err) {
          notice(String((err as Error).message));
          return;
        }
        openFile(path, ev.mod ? "tab" : "current");
        return;
      }
      openFile(item.id, ev.mod ? "tab" : "current");
    },
  });
}

export function openCommandPalette() {
  const cmds = commands().filter((c) => !c.when || c.when());
  openSuggest({
    placeholder: "Select a command...",
    items: cmds.map((c) => ({ id: c.id, text: c.name, aux: c.hotkeys?.[0] ? formatHotkey(c.hotkeys[0]) : undefined })),
    instructions: [
      { command: "↑↓", purpose: "to navigate" },
      { command: "↵", purpose: "to use" },
      { command: "esc", purpose: "to dismiss" },
    ],
    onChoose: (item) => cmds.find((c) => c.id === item.id)?.run(),
  });
}

async function deleteActiveFile() {
  const f = activeFile();
  if (!f) return;
  if (settings.get().confirmDelete) {
    const res = await openConfirm({ title: "Delete file", message: `Are you sure you want to delete "${f.basename}"?`, confirmText: "Delete", warning: true });
    if (!res.ok) return;
  }
  vault.trash(f);
}

function moveActiveFile() {
  const f = activeFile();
  if (!f) return;
  openSuggest({
    placeholder: "Type a folder",
    items: vault
      .getAllFolders(true)
      .filter((d) => d.path !== dirname(f.path))
      .map((d) => ({ id: d.path, text: d.path || "/" })),
    onChoose: (item) => {
      try {
        vault.move(f, item.id);
      } catch (err) {
        notice(String((err as Error).message));
      }
    },
  });
}

let cached: Command[] | null = null;
export function commands(): Command[] {
  if (cached) return cached;
  const tabCmds: Command[] = [];
  for (let n = 1; n <= 8; n++) tabCmds.push({ id: `tab-${n}`, name: `Go to tab #${n}`, hotkeys: [`Mod+${n}`], run: () => layout.goToTab(n) });
  cached = [
    { id: "switcher", name: "Quick switcher: Open quick switcher", hotkeys: ["Mod+O"], run: openQuickSwitcher },
    { id: "palette", name: "Command palette: Open command palette", hotkeys: ["Mod+P"], run: openCommandPalette },
    { id: "new-note", name: "Create new note", hotkeys: ["Mod+N", "Alt+N"], run: () => createNewNote("current") },
    { id: "new-note-split", name: "Create new note to the right", run: () => createNewNote("split") },
    { id: "new-tab", name: "New tab", hotkeys: ["Mod+T", "Alt+T"], run: () => layout.newTab() },
    {
      id: "close-tab",
      name: "Close current tab",
      hotkeys: ["Mod+W", "Alt+W"],
      run: () => {
        const id = activeTabId();
        if (id) layout.closeTab(id);
      },
    },
    { id: "undo-close", name: "Undo close tab", hotkeys: ["Mod+Shift+T", "Alt+Shift+T"], run: () => layout.reopenClosed() },
    { id: "close-others", name: "Close all other tabs", run: () => activeTabId() && layout.closeOthers(activeTabId()!) },
    { id: "close-group", name: "Close this tab group", run: () => layout.closeAll(layout.getActiveGroup().id) },
    { id: "next-tab", name: "Go to next tab", hotkeys: ["Ctrl+Tab", "Ctrl+PageDown", "Alt+]"], run: () => layout.cycleTab(1) },
    { id: "prev-tab", name: "Go to previous tab", hotkeys: ["Ctrl+Shift+Tab", "Ctrl+PageUp", "Alt+["], run: () => layout.cycleTab(-1) },
    ...tabCmds,
    { id: "tab-last", name: "Go to last tab", hotkeys: ["Mod+9"], run: () => layout.goToTab(9) },
    { id: "back", name: "Navigate back", hotkeys: ["Mod+Alt+ArrowLeft"], run: () => activeTabId() && layout.goBack(activeTabId()!) },
    { id: "forward", name: "Navigate forward", hotkeys: ["Mod+Alt+ArrowRight"], run: () => activeTabId() && layout.goForward(activeTabId()!) },
    { id: "split-right", name: "Split right", hotkeys: ["Mod+\\"], run: () => activeTabId() && layout.splitTab(activeTabId()!, "right") },
    { id: "split-down", name: "Split down", hotkeys: ["Mod+Shift+\\"], run: () => activeTabId() && layout.splitTab(activeTabId()!, "down") },
    { id: "pin", name: "Toggle pin", run: () => activeTabId() && layout.togglePin(activeTabId()!) },
    {
      id: "reading",
      name: "Toggle reading view",
      hotkeys: ["Mod+E"],
      when: () => !!activeFile() && activeFile()!.extension === "md",
      run: () => {
        const t = layout.getActiveTab();
        if (!t) return;
        const mode = t.view.mode === "reading" ? (t.view.lastEditMode as string) ?? settings.get().defaultMode : "reading";
        layout.updateViewState(t.id, { lastEditMode: t.view.mode === "reading" ? t.view.lastEditMode : t.view.mode });
        setTabMode(t.id, mode as "live" | "source" | "reading");
      },
    },
    {
      id: "source-mode",
      name: "Toggle Live Preview/Source mode",
      when: hasEditor,
      run: () => {
        const t = layout.getActiveTab();
        if (t) setTabMode(t.id, t.view.mode === "source" ? "live" : "source");
      },
    },
    {
      id: "reveal",
      name: "Files: Reveal current file in navigation",
      when: () => !!activeFile(),
      run: () => {
        settings.set({ leftOpen: true, leftTab: "files" });
        explorer.reveal(activeFile()!.path);
        explorer.clickSelect(activeFile()!.path, {});
        setTimeout(() => (document.querySelector(".nav-files-container") as HTMLElement | null)?.focus(), 0);
      },
    },
    {
      id: "rename",
      name: "Rename file",
      hotkeys: ["F2"],
      when: () => !!activeFile(),
      run: () => {
        const el = document.querySelector(".workspace-leaf.mod-active .inline-title") as HTMLElement | null;
        if (!el) return;
        el.focus();
        const r = document.createRange();
        r.selectNodeContents(el);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(r);
      },
    },
    {
      id: "copy",
      name: "Make a copy of the current file",
      when: () => !!activeFile(),
      run: () => {
        const f = activeFile()!;
        const p = vault.getAvailablePathInFolder(dirname(f.path), f.basename, f.extension);
        vault.copy(f, p);
        openFile(p);
      },
    },
    { id: "move", name: "Move current file to another folder", when: () => !!activeFile(), run: moveActiveFile },
    { id: "delete", name: "Delete current file", when: () => !!activeFile(), run: () => void deleteActiveFile() },
    { id: "search", name: "Search: Search in all files", hotkeys: ["Mod+Shift+F"], run: () => openSearch() },
    {
      id: "find",
      name: "Search current file",
      hotkeys: ["Mod+F"],
      when: hasEditor,
      run: () => {
        const v = editorView();
        if (v) openSearchPanel(v);
      },
    },
    {
      id: "replace",
      name: "Search & replace in current file",
      hotkeys: ["Mod+H"],
      when: hasEditor,
      run: () => {
        const v = editorView();
        if (v) openSearchPanel(v);
      },
    },
    { id: "left", name: "Toggle left sidebar", run: () => settings.set({ leftOpen: !settings.get().leftOpen }) },
    { id: "right", name: "Toggle AI chat panel", run: () => settings.set({ rightOpen: !settings.get().rightOpen }) },
    { id: "gaeddong-outliner:new-outline", name: "Gaeddong Outliner: 새 아웃라인 만들기", run: () => createNewOutline() },
    {
      id: "gaeddong-outliner:toggle-view-mode",
      name: "Gaeddong Outliner: 불릿 / 보드 전환",
      when: () => layout.getActiveTab()?.view.type === "outline",
      run: () => toggleOutlineViewMode(layout.getActiveTab()!.view.path!),
    },
    {
      id: "gaeddong-outliner:export-markdown",
      name: "Gaeddong Outliner: Markdown 노트로 내보내기",
      when: () => layout.getActiveTab()?.view.type === "outline",
      run: () => exportOutline(layout.getActiveTab()!.view.path!),
    },
    { id: "bookmarks", name: "Bookmarks: Show bookmarks", run: () => settings.set({ leftOpen: true, leftTab: "bookmarks" }) },
    { id: "tab-groups", name: "Tab groups: Show tab groups", run: () => settings.set({ leftOpen: true, leftTab: "groups" }) },
    { id: "readwise-highlights", name: "Readwise: Show all highlights", run: () => settings.set({ leftOpen: true, leftTab: "highlights" }) },
    {
      id: "empty-trash",
      name: "휴지통 비우기 (Empty trash)",
      run: () => {
        const count = emptyTrash();
        notice(count > 0 ? `휴지통에서 ${count}개 항목을 영구 삭제했습니다.` : "휴지통이 이미 비어 있습니다.");
      },
    },
    { id: "bold", name: "Toggle bold", hotkeys: ["Mod+B"], when: hasEditor, run: editorCmd(toggleBold) },
    { id: "italic", name: "Toggle italics", hotkeys: ["Mod+I"], when: hasEditor, run: editorCmd(toggleItalic) },
    { id: "strike", name: "Toggle strikethrough", when: hasEditor, run: editorCmd(toggleStrikethrough) },
    { id: "highlight", name: "Toggle highlight", when: hasEditor, run: editorCmd(toggleHighlight) },
    { id: "code", name: "Toggle code", when: hasEditor, run: editorCmd(toggleInlineCode) },
    { id: "comment", name: "Toggle comment", hotkeys: ["Mod+/"], when: hasEditor, run: editorCmd(toggleComment) },
    { id: "md-link", name: "Insert Markdown link", hotkeys: ["Mod+K"], when: hasEditor, run: editorCmd(insertMarkdownLink) },
    { id: "wiki-link", name: "Add internal link", when: hasEditor, run: editorCmd(insertWikiLink) },
    { id: "checkbox", name: "Toggle checkbox status", hotkeys: ["Mod+Enter"], when: hasEditor, run: editorCmd(toggleCheckbox) },
    { id: "bullets", name: "Toggle bullet list", when: hasEditor, run: editorCmd(toggleBulletList) },
    { id: "numbers", name: "Toggle numbered list", when: hasEditor, run: editorCmd(toggleNumberedList) },
    ...[1, 2, 3, 4, 5, 6].map((n) => ({ id: `h${n}`, name: `Set as heading ${n}`, when: hasEditor, run: editorCmd(setHeading(n)) })),
    { id: "no-heading", name: "Remove heading", when: hasEditor, run: editorCmd(setHeading(0)) },
    { id: "delete-paragraph", name: "Delete paragraph", hotkeys: ["Mod+D"], when: hasEditor, run: editorCmd(deleteParagraph) },
    {
      id: "fold-all",
      name: "Fold all headings and lists",
      when: hasEditor,
      run: () => {
        const v = editorView();
        if (v) foldAll(v);
      },
    },
    {
      id: "unfold-all",
      name: "Unfold all headings and lists",
      when: hasEditor,
      run: () => {
        const v = editorView();
        if (v) unfoldAll(v);
      },
    },
    { id: "theme-dark", name: "Use dark mode", when: () => settings.get().theme !== "dark", run: () => settings.set({ theme: "dark" }) },
    { id: "theme-light", name: "Use light mode", when: () => settings.get().theme !== "light", run: () => settings.set({ theme: "light" }) },
    { id: "settings", name: "Open settings", hotkeys: ["Mod+,"], run: () => window.dispatchEvent(new CustomEvent("open-settings")) },
    { id: "open-vault", name: "Open another vault", run: openVaultChooser },
    {
      id: "reset",
      name: "Reset demo vault",
      run: async () => {
        const r = await openConfirm({ title: "Reset demo vault", message: "Throw away every change and reload the sample vault?", confirmText: "Reset", warning: true });
        if (r.ok) resetDemo();
      },
    },
  ];
  return cached;
}

/* ------------------------------------------------------------------ */
/* hotkeys                                                             */
/* ------------------------------------------------------------------ */

export function eventToHotkey(e: KeyboardEvent): string {
  const parts: string[] = [];
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (mod) parts.push("Mod");
  if (isMac && e.ctrlKey) parts.push("Ctrl");
  if (!isMac && e.metaKey) parts.push("Meta");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  let key = e.key;
  if (e.code.startsWith("Digit")) key = e.code.slice(5);
  else if (e.code.startsWith("Key")) key = e.code.slice(3);
  else if (e.code === "Backslash") key = "\\";
  else if (e.code === "BracketRight") key = "]";
  else if (e.code === "BracketLeft") key = "[";
  else if (e.code === "Slash") key = "/";
  else if (e.code === "Comma") key = ",";
  else if (key.length === 1) key = key.toUpperCase();
  parts.push(key);
  return parts.join("+");
}

function normalizeHotkey(h: string): string {
  // "Ctrl+Tab" is literal Ctrl on every platform; map it to the Mod spelling on Windows/Linux.
  return !isMac ? h.replace(/^Ctrl\+/, "Mod+") : h;
}

export function formatHotkey(h: string): string {
  const parts = normalizeHotkey(h).split("+");
  return parts
    .map((p) => (p === "Mod" ? (isMac ? "⌘" : "Ctrl") : p === "Alt" ? (isMac ? "⌥" : "Alt") : p === "Shift" ? (isMac ? "⇧" : "Shift") : p.replace("Arrow", "")))
    .join(isMac ? "" : " + ");
}

export function installHotkeys(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    const combo = eventToHotkey(e);
    const target = e.target as HTMLElement | null;
    const typing = !!target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
    // Bare keys (F2) and editing shortcuts only fire outside text fields unless they carry a modifier.
    if (typing && !/^(Mod|Alt|Ctrl|Meta)\+/.test(combo)) return;
    for (const c of commands()) {
      if (!c.hotkeys?.some((h) => normalizeHotkey(h) === combo)) continue;
      if (c.when && !c.when()) continue;
      // Editor-level shortcuts are handled by CodeMirror when it has focus.
      if (typing && target?.closest(".cm-editor") && ["bold", "italic", "comment", "md-link", "checkbox", "delete-paragraph", "find", "replace"].includes(c.id)) return;
      e.preventDefault();
      e.stopPropagation();
      closeSuggest();
      c.run();
      return;
    }
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
