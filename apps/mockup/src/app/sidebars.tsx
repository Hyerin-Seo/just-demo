import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Bookmark,
  ChevronRight,
  FileText,
  Folder,
  FolderPlus,
  Layers,
  ListTree,
  MessageCircle,
  MessageSquare,
  Plus,
  Search as SearchIcon,
  Trash2,
  Ungroup,
  X,
} from "lucide-react";
import {
  CHROME_TAB_GROUP_COLORS,
  CHROME_TAB_GROUP_COLOR_ORDER,
} from "@just-demo/tab-layout";
import { FileExplorer } from "@just-demo/file-explorer";
import { cx, isModEvent, notice, startFileDrag } from "@just-demo/ui";
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, importAttachments } from "@just-demo/editor";
import { createNewOutline } from "../outline/outline-commands";
import { explorer, layout, openFile, openSearch, settings, ui, useLayoutState, useStore, vault, type Settings } from "./store";
import {
  bookmarksStore,
  getOpenTabsSnapshot,
  removeBookmark,
  toggleBookmark,
} from "../jenni/tab-groups-store";
import { addChatContextChip } from "../jenni/store";
import { ReadwiseNotebookPanel } from "../jenni/ReadwiseNotebookPanel";
import { TemplateLibraryPanel } from "../jenni/TemplateLibraryPanel";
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
  overrideBody,
}: {
  tabs: SideTab<T>[];
  active: string;
  onChange: (t: T) => void;
  extraHeaderAction?: ReactNode;
  overrideBody?: ReactNode;
}) {
  const cur = tabs.find((t) => t.id === active);
  return (
    <div className="workspace-tabs mod-sidebar">
      <div className="sidebar-tab-header">
        {tabs.map((t) => (
          <button key={t.id} className={cx("clickable-icon sidebar-tab", !overrideBody && cur?.id === t.id && "is-active")} aria-label={t.label} title={t.label} onClick={() => onChange(t.id)}>
            {t.icon}
          </button>
        ))}
        {extraHeaderAction}
      </div>
      <div className="sidebar-content">{overrideBody ?? (cur ?? tabs[0]).render()}</div>
    </div>
  );
}

export const LeftSidebar = memo(function LeftSidebar() {
  const activeTab = useStore(settings, (s) => s.leftTab);
  const confirmDelete = useStore(settings, (s) => s.confirmDelete);
  const activePath = useActivePath();
  const probe = useFileTreeProbe();
  const overrideBody =
    activeTab === "highlights" ? (
      <ReadwiseNotebookPanel onClose={() => settings.set({ leftTab: "files" })} />
    ) : activeTab === "templates" ? (
      <TemplateLibraryPanel />
    ) : undefined;
  return (
    <>
      <SidebarTabs<Exclude<Settings["leftTab"], "highlights" | "templates">>
        active={activeTab}
        onChange={(leftTab) => settings.set({ leftTab })}
        overrideBody={overrideBody}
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
          { id: "bookmarks", label: "책갈피", icon: <Bookmark />, render: () => <BookmarksPane /> },
          { id: "groups", label: "그룹탭", icon: <Layers />, render: () => <TabGroupsPane /> },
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
/* Bookmarks (책갈피 / 즐겨찾기 — Obsidian spec)                       */
/* ------------------------------------------------------------------ */

function BookmarksPane() {
  useVaultVersion();
  const bm = useStore(bookmarksStore);
  const activePath = useActivePath();
  const activeIsBookmarked = Boolean(activePath && bm.paths.includes(activePath));

  return (
    <div className="bm-pane">
      <div className="bm-pane-head">
        <span className="bm-pane-title">책갈피</span>
        <button
          type="button"
          className="clickable-icon bm-pane-add-btn"
          disabled={!activePath}
          title={activeIsBookmarked ? "현재 파일 책갈피 해제" : "현재 파일 책갈피 추가"}
          onClick={() => {
            if (!activePath) return;
            const added = toggleBookmark(activePath);
            const name = activePath.split("/").pop() ?? activePath;
            notice(added ? `"${name}"을(를) 책갈피에 추가했습니다.` : `"${name}" 책갈피를 해제했습니다.`);
          }}
        >
          {activeIsBookmarked ? <X size={13} /> : <Plus size={14} />}
          <span>{activeIsBookmarked ? "해제" : "현재 추가"}</span>
        </button>
      </div>
      <div className="pane-list bm-pane-list">
        {bm.paths.length === 0 && (
          <div className="pane-empty">
            저장된 책갈피가 없습니다.
            <div className="bm-empty-hint">상단 &apos;현재 추가&apos; 버튼이나 탭 우클릭으로 자주 쓰는 문서를 즐겨찾기하세요.</div>
          </div>
        )}
        {bm.paths.map((p) => {
          const file = vault.getFileByPath(p);
          const name = file ? (file.extension === "md" ? file.basename : file.name) : p.split("/").pop() ?? p;
          const folder = p.includes("/") ? p.split("/").slice(0, -1).join("/") : "";
          const isActive = p === activePath;
          return (
            <div
              key={p}
              className={cx("tree-item-self is-clickable bm-row", isActive && "is-active")}
              onClick={(e) => openFile(p, isModEvent(e) ? "tab" : "current")}
              onAuxClick={(e) => e.button === 1 && openFile(p, "tab")}
            >
              <Bookmark size={13} className="bm-row-ico" />
              <div className="tree-item-inner bm-row-copy">
                <div className="bm-row-name">{name}</div>
                {folder && <div className="bm-row-folder">{folder}</div>}
              </div>
              <button
                type="button"
                className="bm-row-del"
                title="책갈피에서 제거"
                aria-label="책갈피에서 제거"
                onClick={(e) => {
                  e.stopPropagation();
                  removeBookmark(p);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tab Groups (그룹탭 관리 — VibeDocStudio spec)                       */
/* ------------------------------------------------------------------ */

function TabGroupsPane() {
  useLayoutState();
  const snapshot = getOpenTabsSnapshot(layout);
  const activeTab = layout.getActiveTab();
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [colorPickerId, setColorPickerId] = useState<string | null>(null);

  return (
    <div className="bm-pane tg-pane">
      <div className="bm-pane-head">
        <span className="bm-pane-title">그룹탭</span>
        <button
          type="button"
          className="clickable-icon bm-pane-add-btn"
          disabled={!activeTab}
          title="현재 활성 탭으로 새 그룹 만들기"
          onClick={() => {
            if (!activeTab) return;
            const id = layout.createTabGroup([activeTab.id]);
            if (id) notice("현재 탭으로 새 그룹을 만들었습니다.");
          }}
        >
          <FolderPlus size={13} />
          <span>새 그룹</span>
        </button>
      </div>

      <div className="pane-list tg-pane-list">
        {snapshot.groups.length === 0 && (
          <div className="pane-empty">
            열린 그룹탭이 없습니다.
            <div className="bm-empty-hint">
              상단 &apos;새 그룹&apos;을 누르거나, 탭을 다른 탭 중앙에 드래그해 겹치면 그룹이 만들어집니다.
            </div>
          </div>
        )}

        {snapshot.groups.map((g) => (
          <div key={g.id} className={cx("tg-card", g.active && "is-active")}>
            <div className="tg-card-head">
              <button
                type="button"
                className="tg-dot-btn"
                style={{ background: g.hex }}
                title="그룹 색상 변경"
                onClick={() => setColorPickerId((cur) => (cur === g.id ? null : g.id))}
              />
              {editingGroupId === g.id ? (
                <input
                  type="text"
                  className="tg-rename-input"
                  defaultValue={g.title}
                  autoFocus
                  onBlur={(e) => {
                    layout.renameTabGroup(g.id, e.target.value);
                    setEditingGroupId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      layout.renameTabGroup(g.id, e.currentTarget.value);
                      setEditingGroupId(null);
                    } else if (e.key === "Escape") {
                      setEditingGroupId(null);
                    }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="tg-card-title"
                  title="더블클릭해 그룹 이름 변경"
                  onDoubleClick={() => setEditingGroupId(g.id)}
                  onClick={() => layout.toggleTabGroupCollapsed(g.id)}
                >
                  <span>{g.title}</span>
                  <span className="tg-card-count">{g.tabs.length}</span>
                </button>
              )}
              <div className="tg-card-actions">
                <button
                  type="button"
                  className="tg-ico-btn"
                  title="이 그룹 탭 전체를 AI 채팅 컨텍스트에 첨부"
                  onClick={() => {
                    addChatContextChip({
                      kind: "quote",
                      label: `그룹: ${g.title} (${g.tabs.length})`,
                      detail: g.tabs.map((t) => `- ${t.title} (${t.path})`).join("\n"),
                    });
                    notice(`"${g.title}" 그룹(${g.tabs.length}개 탭)을 AI 채팅에 첨부했습니다.`);
                  }}
                >
                  <MessageCircle size={12} />
                </button>
                <button
                  type="button"
                  className="tg-ico-btn"
                  title="그룹 해제 (탭은 유지)"
                  onClick={() => layout.ungroupTabGroup(g.id)}
                >
                  <Ungroup size={12} />
                </button>
                <button
                  type="button"
                  className="tg-ico-btn is-danger"
                  title="그룹 및 소속 탭 모두 닫기"
                  onClick={() => layout.closeTabGroup(g.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            {colorPickerId === g.id && (
              <div className="tg-color-bar">
                {CHROME_TAB_GROUP_COLOR_ORDER.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={cx("tg-color-dot", g.color === c && "is-active")}
                    style={{ background: CHROME_TAB_GROUP_COLORS[c].hex }}
                    title={CHROME_TAB_GROUP_COLORS[c].label}
                    onClick={() => {
                      layout.recolorTabGroup(g.id, c);
                      setColorPickerId(null);
                    }}
                  />
                ))}
              </div>
            )}

            <div className="tg-member-list">
              {g.tabs.map((t) => (
                <div
                  key={t.tabId}
                  className={cx("tree-item-self is-clickable tg-member-row", t.active && "is-active")}
                  onClick={() => layout.activateTab(t.tabId)}
                >
                  <FileText size={12} className="tg-member-ico" />
                  <span className="tg-member-title">{t.title}</span>
                  <button
                    type="button"
                    className="bm-row-del"
                    title="그룹에서 빼기"
                    onClick={(e) => {
                      e.stopPropagation();
                      layout.removeTabFromGroup(t.tabId);
                    }}
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}

        {snapshot.ungrouped.length > 0 && (
          <div className="tg-ungrouped">
            <div className="tg-section-label">그룹 외 열린 탭 ({snapshot.ungrouped.length})</div>
            {snapshot.ungrouped.map((t) => (
              <div
                key={t.tabId}
                className={cx("tree-item-self is-clickable tg-member-row", t.active && "is-active")}
                onClick={() => layout.activateTab(t.tabId)}
              >
                <FileText size={12} className="tg-member-ico" />
                <span className="tg-member-title">{t.title}</span>
                <button
                  type="button"
                  className="tg-quick-add"
                  title={snapshot.groups.length > 0 ? `"${snapshot.groups[0].title}" 그룹에 추가` : "새 그룹에 추가"}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (snapshot.groups.length > 0) {
                      layout.addTabToGroup(t.tabId, snapshot.groups[0].id);
                    } else {
                      layout.createTabGroup([t.tabId]);
                    }
                  }}
                >
                  <Plus size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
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
