import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronRight, Folder, Hash, ListTree, MessageSquare, Search as SearchIcon, X } from "lucide-react";
import { FileExplorer } from "@just-demo/file-explorer";
import { cx, notice, startFileDrag } from "@just-demo/ui";
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, importAttachments } from "@just-demo/editor";
import { createNewOutline } from "../outline/outline-commands";
import { explorer, layout, openFile, openSearch, settings, ui, useStore, vault, type Settings } from "./store";
import { addChatContextChip } from "../jenni/store";
import {
  FileTreeGuideBubble,
  FileTreeProbeInlineSearch,
  ProbeMascot,
  useFileTreeProbe,
} from "../jenni/FileTreeProbe";

function useVaultVersion() {
  const versionRef = useRef(0);
  return useSyncExternalStore(
    useCallback((fn: () => void) => {
      let timer: number | null = null;
      const off = vault.subscribe((e) => {
        if (e.type !== "modify") {
          if (timer !== null) {
            window.clearTimeout(timer);
            timer = null;
          }
          versionRef.current += 1;
          fn();
          return;
        }
        // Debounce content-only modifies so typing never re-renders the sidebar on every keystroke.
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          timer = null;
          versionRef.current += 1;
          fn();
        }, 600);
      });
      return () => {
        off();
        if (timer !== null) window.clearTimeout(timer);
      };
    }, []),
    () => versionRef.current,
  );
}
function useActivePath(): string | null {
  return useSyncExternalStore(layout.subscribe, () => layout.getActiveTab()?.view.path ?? null);
}

/* ------------------------------------------------------------------ */

interface SideTab<T extends string> {
  id: T;
  label: string;
  icon: ReactNode;
  render: () => ReactNode;
}

function SidebarTabs<T extends string>({
  tabs,
  active,
  onChange,
  extraHeaderAction,
}: {
  tabs: SideTab<T>[];
  active: T;
  onChange: (t: T) => void;
  extraHeaderAction?: ReactNode;
}) {
  const cur = tabs.find((t) => t.id === active) ?? tabs[0];
  return (
    <div className="workspace-tabs mod-sidebar">
      <div className="sidebar-tab-header">
        {tabs.map((t) => (
          <button key={t.id} className={cx("clickable-icon sidebar-tab", t.id === cur.id && "is-active")} aria-label={t.label} title={t.label} onClick={() => onChange(t.id)}>
            {t.icon}
          </button>
        ))}
        {extraHeaderAction}
      </div>
      <div className="sidebar-content">{cur.render()}</div>
    </div>
  );
}

export const LeftSidebar = memo(function LeftSidebar() {
  const activeTab = useStore(settings, (s) => s.leftTab);
  const confirmDelete = useStore(settings, (s) => s.confirmDelete);
  const activePath = useActivePath();
  const probe = useFileTreeProbe();
  return (
    <>
      <SidebarTabs<Settings["leftTab"]>
        active={activeTab}
        onChange={(leftTab) => settings.set({ leftTab })}
        tabs={[
          {
            id: "files",
            label: "Files",
            icon: <Folder />,
            render: () => (
              <FileExplorer
                vault={vault}
                model={explorer}
                activePath={activePath}
                highlightedPath={probe.open && probe.stage === "tour" ? (probe.current?.path ?? null) : null}
                spotlightPaths={probe.spotlightPaths}
                onSpotlightClick={probe.jumpToCandidate}
                headerActions={
                  <button
                    type="button"
                    className={cx("clickable-icon nav-action-button vds-mascot-tab-btn", probe.open && "is-active")}
                    aria-label="작업 리마인더 가이드 (`)"
                    title="무엇을 도와드릴까요? (`)"
                    onClick={probe.toggleProbe}
                  >
                    <ProbeMascot size={18} active={probe.open} mood={probe.open ? "happy" : "idle"} />
                  </button>
                }
                topSlot={
                  probe.open ? (
                    <FileTreeProbeInlineSearch
                      query={probe.query}
                      attachedChips={probe.attachedChips}
                      onQueryChange={probe.setQuery}
                      onAddAttachedPaths={probe.addAttachedPaths}
                      onRemoveAttachedChip={probe.removeAttachedChip}
                      onSubmit={() => probe.startTour("search", probe.query.trim(), probe.attachedChips)}
                      onClose={probe.closeProbe}
                    />
                  ) : null
                }
                confirmDelete={confirmDelete}
                onConfirmDeleteChange={(confirmDelete) => settings.set({ confirmDelete })}
                onOpen={(path, mode) => openFile(path, mode)}
                isSupported={(ext) => SUPPORTED.has(ext)}
                onImportFiles={(files, folder, subfolders) => void importDropped(files, folder, subfolders)}
                folderMenuItems={(folder) => [
                  { title: "새 아웃라인", icon: <ListTree />, onClick: () => createNewOutline(folder) },
                  {
                    title: "AI 채팅 컨텍스트에 추가",
                    icon: <MessageSquare />,
                    onClick: () => {
                      const name = folder.split("/").pop() || folder;
                      addChatContextChip({ kind: "folder", label: `${name}/`, path: folder, detail: folder });
                      notice(`"${name}/" 폴더를 AI 채팅에 추가했습니다`);
                    },
                  },
                ]}
                onCreateNote={(path) => {
                  openFile(path, layout.getActiveTab()?.view.type === "empty" ? "current" : "tab", { focus: false });
                  setTimeout(() => {
                    const el = document.querySelector(".workspace-leaf.mod-active .inline-title") as HTMLElement | null;
                    if (!el) return;
                    el.focus();
                    const r = document.createRange();
                    r.selectNodeContents(el);
                    getSelection()?.removeAllRanges();
                    getSelection()?.addRange(r);
                  }, 30);
                }}
              />
            ),
          },
          { id: "search", label: "Search", icon: <SearchIcon />, render: () => <SearchPane /> },
          { id: "tags", label: "Tags", icon: <Hash />, render: () => <TagsPane /> },
        ]}
      />
      {probe.open && activeTab === "files" && (
        <FileTreeGuideBubble
          stage={probe.stage}
          mode={probe.mode}
          query={probe.query}
          attachedChips={probe.attachedChips}
          candidate={probe.current}
          index={probe.index}
          total={probe.candidates.length}
          remindCount={probe.remindCount}
          onStartTour={probe.startTour}
          onBackToAsk={probe.backToAsk}
          onQueryChange={probe.setQuery}
          onAddAttachedPaths={probe.addAttachedPaths}
          onRemoveAttachedChip={probe.removeAttachedChip}
          onStep={probe.step}
          onClose={probe.closeProbe}
        />
      )}
    </>
  );
});

/** What this mockup can open (others are dimmed, like Obsidian's unsupported files). */
const SUPPORTED = new Set(["md", "pdf", "outline", ...IMAGE_EXTENSIONS, ...AUDIO_EXTENSIONS, ...VIDEO_EXTENSIONS]);

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

function Highlight({ text, from, len }: { text: string; from: number; len: number }) {
  const start = Math.max(0, from - 40);
  return (
    <>
      {start > 0 && "…"}
      {text.slice(start, from)}
      <span className="search-result-file-matched-text">{text.slice(from, from + len)}</span>
      {text.slice(from + len, from + len + 80)}
    </>
  );
}

function SearchPane() {
  useVaultVersion();
  const st = useStore(ui);
  const inputRef = useRef<HTMLInputElement>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [st.searchFocus]);
  const results = useMemo(() => vault.search(st.searchQuery), [st.searchQuery, vault.version]);
  const total = results.reduce((n, r) => n + Math.max(1, r.matches.length), 0);
  return (
    <div className="search-pane">
      <div className="search-input-container">
        <SearchIcon className="search-input-icon" size={14} />
        <input
          ref={inputRef}
          type="search"
          placeholder="Search..."
          spellCheck={false}
          value={st.searchQuery}
          onChange={(e) => ui.set({ searchQuery: e.target.value })}
          onKeyDown={(e) => e.key === "Escape" && ui.set({ searchQuery: "" })}
        />
        {st.searchQuery && (
          <div className="search-input-clear-button" onClick={() => ui.set({ searchQuery: "" })} aria-label="Clear search">
            <X size={12} />
          </div>
        )}
      </div>
      {st.searchQuery.trim() && <div className="search-results-info">{total ? `${total} results` : "No matches found."}</div>}
      <div className="search-results-children">
        {results.map((r) => {
          const isCollapsed = collapsed.has(r.file.path);
          return (
            <div key={r.file.path} className="tree-item search-result">
              <div
                className="tree-item-self search-result-file-title is-clickable"
                draggable
                onDragStart={(e) => startFileDrag(e.nativeEvent, [r.file.path], vault.name)}
                onClick={() => {
                  const next = new Set(collapsed);
                  if (isCollapsed) next.delete(r.file.path);
                  else next.add(r.file.path);
                  setCollapsed(next);
                }}
              >
                <div className={cx("tree-item-icon collapse-icon", isCollapsed && "is-collapsed")}>
                  <ChevronRight className="svg-icon right-triangle" />
                </div>
                <div className="tree-item-inner">{r.file.extension === "md" ? r.file.basename : r.file.name}</div>
                <div className="tree-item-flair">{r.matches.length || ""}</div>
              </div>
              {!isCollapsed && (
                <div className="search-result-file-matches">
                  {r.matches.slice(0, 20).map((m, i) => (
                    <div key={i} className="search-result-file-match" onClick={(e) => openFile(r.file.path, e.ctrlKey || e.metaKey ? "tab" : "current", { line: m.line })}>
                      <Highlight text={m.text} from={m.from} len={m.length} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tags                                                                */
/* ------------------------------------------------------------------ */

function TagsPane() {
  useVaultVersion();
  const tags = [...vault.getAllTags().entries()].sort((a, b) => a[0].localeCompare(b[0]));
  return (
    <div className="pane-list">
      {tags.length === 0 && <div className="pane-empty">No tags found.</div>}
      {tags.map(([tag, count]) => (
        <div key={tag} className="tree-item-self is-clickable tag-pane-tag" onClick={() => openSearch(`#${tag}`)}>
          <div className="tree-item-inner">#{tag}</div>
          <div className="tree-item-flair">{count}</div>
        </div>
      ))}
    </div>
  );
}

/** Desktop files (and folders with their contents) dropped on the file explorer are copied in. */
async function importDropped(files: File[], folder: string, subfolders: string[]) {
  const groups = new Map<string, File[]>();
  files.forEach((f, i) => {
    const sub = subfolders[i] ?? "";
    const target = [folder, sub].filter(Boolean).join("/");
    groups.set(target, [...(groups.get(target) ?? []), f]);
  });
  let count = 0;
  for (const [target, group] of groups) {
    if (target && !vault.getAbstractFileByPath(target)) vault.createFolder(target);
    count += (await importAttachments(vault, group, { sourcePath: null, folder: target })).length;
  }
  if (count) notice(`Copied ${count} file${count === 1 ? "" : "s"} into ${folder || "the vault"}`);
}
