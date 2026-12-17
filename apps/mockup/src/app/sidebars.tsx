import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronRight, FileText, Folder, GitBranch, Hash, Link2, ListTree, Search as SearchIcon, X, CornerDownLeft } from "lucide-react";
import { FileExplorer } from "@just-demo/file-explorer";
import { dirname, parseLinks } from "@just-demo/vault";
import { cx, notice, startFileDrag } from "@just-demo/ui";
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, importAttachments } from "@just-demo/editor";
import { createNewOutline } from "../outline/outline-commands";
import { AiChatPane } from "../diff/AiChatPane";
import { SourceControlPane } from "../diff/SourceControlPane";
import { diffStore, getModifiedPaths, toggleShowChangesOnly } from "../diff/diff-store";
import { getStatusMap, getWorkingChanges, gitStore } from "../diff/git-store";
import { activeEditor, explorer, layout, openFile, openSearch, settings, ui, useStore, vault, type Settings } from "./store";

function useVaultVersion() {
  return useSyncExternalStore(
    useCallback((fn: () => void) => vault.subscribe(fn), []),
    () => vault.version,
  );
}
function useActivePath(): string | null {
  const st = useSyncExternalStore(layout.subscribe, layout.getState);
  void st;
  const t = layout.getActiveTab();
  return t?.view.path ?? null;
}

/* ------------------------------------------------------------------ */

interface SideTab<T extends string> {
  id: T;
  label: string;
  icon: ReactNode;
  render: () => ReactNode;
}

function SidebarTabs<T extends string>({ tabs, active, onChange }: { tabs: SideTab<T>[]; active: T; onChange: (t: T) => void }) {
  const cur = tabs.find((t) => t.id === active) ?? tabs[0];
  return (
    <div className="workspace-tabs mod-sidebar">
      <div className="sidebar-tab-header">
        {tabs.map((t) => (
          <button key={t.id} className={cx("clickable-icon sidebar-tab", t.id === cur.id && "is-active")} aria-label={t.label} title={t.label} onClick={() => onChange(t.id)}>
            {t.icon}
          </button>
        ))}
      </div>
      <div className="sidebar-content">{cur.render()}</div>
    </div>
  );
}

export function LeftSidebar() {
  const s = useStore(settings);
  const diff = useStore(diffStore);
  const git = useStore(gitStore);
  const aiModified = useMemo(() => getModifiedPaths(diff), [diff]);
  const fileStatuses = useMemo(() => getStatusMap(git, aiModified), [git, aiModified]);
  const scmCount = useMemo(() => getWorkingChanges(git).length, [git]);
  const activePath = useActivePath();
  useVaultVersion();
  return (
    <SidebarTabs<Settings["leftTab"]>
      active={s.leftTab}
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
              confirmDelete={s.confirmDelete}
              onConfirmDeleteChange={(confirmDelete) => settings.set({ confirmDelete })}
              onOpen={(path, mode) => openFile(path, mode)}
              isSupported={(ext) => SUPPORTED.has(ext)}
              onImportFiles={(files, folder, subfolders) => void importDropped(files, folder, subfolders)}
              folderMenuItems={(folder) => [{ title: "새 아웃라인", icon: <ListTree />, onClick: () => createNewOutline(folder) }]}
              fileStatuses={fileStatuses}
              showChangesOnly={diff.showChangesOnly}
              onToggleShowChangesOnly={toggleShowChangesOnly}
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
        {
          id: "scm",
          label: `Source Control${scmCount > 0 ? ` (${scmCount})` : ""}`,
          icon: (
            <span className="scm-tab-icon-wrap">
              <GitBranch />
              {scmCount > 0 && <span className="scm-tab-badge">{scmCount}</span>}
            </span>
          ),
          render: () => <SourceControlPane />,
        },
        { id: "search", label: "Search", icon: <SearchIcon />, render: () => <SearchPane /> },
        { id: "tags", label: "Tags", icon: <Hash />, render: () => <TagsPane /> },
      ]}
    />
  );
}

/** What this mockup can open (others are dimmed, like Obsidian's unsupported files). */
const SUPPORTED = new Set(["md", "pdf", "outline", ...IMAGE_EXTENSIONS, ...AUDIO_EXTENSIONS, ...VIDEO_EXTENSIONS]);

export function RightSidebar() {
  return <AiChatPane />;
}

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

/* ------------------------------------------------------------------ */
/* Outline                                                             */
/* ------------------------------------------------------------------ */

function OutlinePane() {
  useVaultVersion();
  const path = useActivePath();
  const { cursorLine } = useStore(ui);
  const file = path ? vault.getFileByPath(path) : null;
  if (!file || file.extension !== "md") return <div className="pane-empty">No headings found.</div>;
  const headings = vault.getHeadings(file);
  if (!headings.length) return <div className="pane-empty">No headings found.</div>;
  const minLevel = Math.min(...headings.map((h) => h.level));
  let current = -1;
  headings.forEach((h, i) => {
    if (h.line <= cursorLine) current = i;
  });
  return (
    <div className="pane-list outline-pane">
      {headings.map((h, i) => (
        <div
          key={i}
          className={cx("tree-item-self is-clickable outline-heading", i === current && "is-active")}
          style={{ paddingInlineStart: 8 + (h.level - minLevel) * 16 }}
          draggable
          // Dragging a heading into a note links to it ([[Note#Heading]]), like Obsidian's outline.
          onDragStart={(e) => startFileDrag(e.nativeEvent, [file.path], vault.name, { type: "heading", path: file.path, heading: h.text })}
          onClick={() => activeEditor.api?.scrollToLine(h.line)}
        >
          <div className="tree-item-inner">{h.text}</div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Backlinks / outgoing                                                */
/* ------------------------------------------------------------------ */

function BacklinksPane() {
  useVaultVersion();
  const path = useActivePath();
  const file = path ? vault.getFileByPath(path) : null;
  if (!file) return <div className="pane-empty">No file is open.</div>;
  const back = vault.getBacklinks(file);
  const unlinked = file.extension === "md"
    ? vault
        .getMarkdownFiles()
        .filter((f) => f !== file && !back.some((b) => b.source === f))
        .map((f) => ({ f, lines: vault.read(f).split("\n").map((t, i) => ({ t, i })).filter(({ t }) => t.toLowerCase().includes(file.basename.toLowerCase()) && !/\[\[/.test(t)) }))
        .filter((x) => x.lines.length)
    : [];
  return (
    <div className="pane-list backlink-pane">
      <div className="tree-item-self backlink-heading">
        <div className="tree-item-inner">Linked mentions</div>
        <div className="tree-item-flair">{back.reduce((n, b) => n + b.count, 0)}</div>
      </div>
      {back.length === 0 && <div className="search-empty-state">No backlinks found.</div>}
      {back.map(({ source }) => {
        const lines = vault
          .read(source)
          .split("\n")
          .map((t, i) => ({ t, i }))
          .filter(({ t }) => parseLinks(t).some((l) => vault.resolveLink(l.target, source.path) === file));
        return (
          <div key={source.path} className="search-result">
            <div className="tree-item-self is-clickable search-result-file-title" draggable onDragStart={(e) => startFileDrag(e.nativeEvent, [source.path], vault.name)} onClick={() => openFile(source.path)}>
              <FileText size={14} className="backlink-file-icon" />
              <div className="tree-item-inner">{source.basename}</div>
              <div className="tree-item-flair">{lines.length}</div>
            </div>
            <div className="search-result-file-matches">
              {lines.map(({ t, i }) => (
                <div key={i} className="search-result-file-match" onClick={() => openFile(source.path, "current", { line: i })}>
                  {t}
                </div>
              ))}
            </div>
          </div>
        );
      })}
      <div className="tree-item-self backlink-heading">
        <div className="tree-item-inner">Unlinked mentions</div>
        <div className="tree-item-flair">{unlinked.reduce((n, u) => n + u.lines.length, 0)}</div>
      </div>
      {unlinked.map(({ f, lines }) => (
        <div key={f.path} className="search-result">
          <div className="tree-item-self is-clickable search-result-file-title" draggable onDragStart={(e) => startFileDrag(e.nativeEvent, [f.path], vault.name)} onClick={() => openFile(f.path)}>
            <FileText size={14} className="backlink-file-icon" />
            <div className="tree-item-inner">{f.basename}</div>
          </div>
          <div className="search-result-file-matches">
            {lines.map(({ t, i }) => (
              <div key={i} className="search-result-file-match" onClick={() => openFile(f.path, "current", { line: i })}>
                {t}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function OutgoingPane() {
  useVaultVersion();
  const path = useActivePath();
  const file = path ? vault.getFileByPath(path) : null;
  if (!file || file.extension !== "md") return <div className="pane-empty">No file is open.</div>;
  const links = vault.getLinks(file);
  const resolved = links.filter((l) => l.target && vault.resolveLink(l.target, file.path));
  const unresolved = links.filter((l) => l.target && !vault.resolveLink(l.target, file.path));
  const row = (l: (typeof links)[number], i: number, ok: boolean) => {
    const target = vault.resolveLink(l.target, file.path);
    return (
      <div key={i} className={cx("tree-item-self is-clickable", !ok && "is-unresolved")} onClick={() => (target ? openFile(target.path) : undefined)}>
        <div className="tree-item-inner">{target ? (target.extension === "md" ? target.basename : target.name) : l.target}</div>
        {target && <div className="tree-item-flair">{dirname(target.path)}</div>}
      </div>
    );
  };
  return (
    <div className="pane-list">
      <div className="tree-item-self backlink-heading">
        <div className="tree-item-inner">Links</div>
        <div className="tree-item-flair">{resolved.length}</div>
      </div>
      {resolved.map((l, i) => row(l, i, true))}
      <div className="tree-item-self backlink-heading">
        <div className="tree-item-inner">Unresolved links</div>
        <div className="tree-item-flair">{unresolved.length}</div>
      </div>
      {unresolved.map((l, i) => row(l, i, false))}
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
