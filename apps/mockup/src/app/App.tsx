import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Image as ImageIcon, FileText, FileAudio, FileVideo, ListTree, FileQuestion, Files, Search, Command, Sun, Moon, PanelLeft, PanelRight, FilePlus2, GitBranch } from "lucide-react";
import { Workspace, type ViewState } from "@just-demo/tab-layout";
import { DRAG_MIME } from "@just-demo/ui";
import { OverlayHost, SuggestHost, cx, type MenuItem } from "@just-demo/ui";
import { installHoverPreview } from "@just-demo/editor";
import { createNewNote, currentVault, explorer, layout, openLinkText, openSearch, settings, ui, useStore, vault, viewFor } from "./store";
import { commands, installHotkeys, openCommandPalette, openQuickSwitcher } from "./commands";
import { CUSTOM_CODE_BLOCKS, CUSTOM_EMBED_TYPES, LeafView } from "./views";
import { mountOutlineEmbed } from "../outline/outline-embed";
import { createNewOutline } from "../outline/outline-commands";
import { LeftSidebar, RightSidebar } from "./sidebars";
import { VaultChooser, VaultProfile } from "./vault-switcher";
import { SettingsModal } from "./settings-modal";
import { diffStore, getModifiedPaths } from "../diff/diff-store";
import { getStatusMap, getWorkingChanges, gitStore } from "../diff/git-store";

function titleOf(view: ViewState): string {
  if (view.type === "empty" || !view.path) return "New tab";
  const f = vault.getFileByPath(view.path);
  if (!f) return view.path.split("/").pop() ?? view.path;
  return f.basename;
}

function iconOf(view: ViewState) {
  // Obsidian hides the icon of markdown and empty tabs in the main area.
  if (view.type === "markdown" || view.type === "empty") return null;
  if (view.type === "image") return <ImageIcon />;
  if (view.type === "pdf") return <FileText />;
  if (view.type === "audio") return <FileAudio />;
  if (view.type === "video") return <FileVideo />;
  if (view.type === "outline") return <ListTree />;
  return <FileQuestion />;
}

function SidebarResizer({ side }: { side: "left" | "right" }) {
  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const start = e.clientX;
    const startW = side === "left" ? settings.get().leftWidth : settings.get().rightWidth;
    document.body.classList.add("is-resizing");
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start;
      const w = Math.max(200, Math.min(700, startW + (side === "left" ? dx : -dx)));
      settings.set(side === "left" ? { leftWidth: w } : { rightWidth: w });
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      document.body.classList.remove("is-resizing");
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  return <div className={cx("workspace-leaf-resize-handle sidebar-resize-handle", `mod-${side}`)} onPointerDown={onPointerDown} />;
}

function StatusBar() {
  const { stats } = useStore(ui);
  const st = useSyncExternalStore(layout.subscribe, layout.getState);
  void st;
  const tab = layout.getActiveTab();
  const isMd = tab?.view.type === "markdown";
  const mode = (tab?.view.mode as string) ?? settings.get().defaultMode;
  const words = stats?.selection ? stats.selection.words : stats?.words ?? 0;
  const chars = stats?.selection ? stats.selection.characters : stats?.characters ?? 0;
  return (
    <div className="status-bar">
      {isMd && stats && (
        <>
          <div className="status-bar-item">{mode === "reading" ? "Reading" : mode === "source" ? "Source mode" : "Live Preview"}</div>
          <div className="status-bar-item">
            {stats.selection ? `${words} of ${stats.words} words` : `${words.toLocaleString()} words`}
          </div>
          <div className="status-bar-item">{`${chars.toLocaleString()} characters`}</div>
        </>
      )}
    </div>
  );
}

export function App() {
  const s = useStore(settings);
  const git = useStore(gitStore);
  const diff = useStore(diffStore);
  const statusMap = getStatusMap(git, getModifiedPaths(diff));
  const scmCount = getWorkingChanges(git).length;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const tabTitleOf = (view: ViewState): string => {
    const base = titleOf(view);
    if (!view.path) return base;
    const st = statusMap.get(view.path);
    return st ? `${base} ${st}` : base;
  };

  useEffect(() => installHotkeys(), []);
  // Window title like Obsidian's "Note - Vault - Obsidian".
  useEffect(() => {
    const update = () => {
      const path = layout.getActiveTab()?.view.path;
      const note = path ? path.split("/").pop()!.replace(/\.[^.]+$/, "") : null;
      document.title = [note, currentVault.name, "Just Demo v0.1.0"].filter(Boolean).join(" - ");
    };
    update();
    const offLayout = layout.subscribe(update);
    const offVault = vault.subscribe(update);
    return () => {
      offLayout();
      offVault();
    };
  }, []);
  useEffect(
    () =>
      installHoverPreview(vault, {
        openLink: (t, src, o) => openLinkText(t, src, o.newTab),
        customEmbedTypes: CUSTOM_EMBED_TYPES,
        customCodeBlocks: CUSTOM_CODE_BLOCKS,
        mountCustomEmbed: mountOutlineEmbed,
      }),
    [],
  );
  useEffect(() => {
    document.body.classList.toggle("theme-dark", s.theme === "dark");
    document.body.classList.toggle("theme-light", s.theme !== "dark");
  }, [s.theme]);
  useEffect(() => {
    const onOpen = () => setSettingsOpen(true);
    const onRun = (e: Event) => commands().find((c) => c.id === (e as CustomEvent<string>).detail)?.run();
    window.addEventListener("open-settings", onOpen);
    window.addEventListener("run-command", onRun);
    return () => {
      window.removeEventListener("open-settings", onOpen);
      window.removeEventListener("run-command", onRun);
    };
  }, []);

  // Keep the explorer's "auto-reveal" in step with the active file.
  useEffect(
    () =>
      layout.subscribe(() => {
        const p = layout.getActiveTab()?.view.path;
        if (p && explorer.getState().autoReveal) explorer.reveal(p);
      }),
    [],
  );

  const tabMenuItems = (tab: { view: ViewState }): MenuItem[] => {
    const p = tab.view.path;
    if (!p) return [];
    return [
      {
        title: "Reveal file in navigation",
        icon: <PanelLeft />,
        onClick: () => {
          settings.set({ leftOpen: true, leftTab: "files" });
          explorer.reveal(p);
          explorer.clickSelect(p, {});
        },
      },
    ];
  };

  return (
    <div className="app-container" ref={rootRef}>
      <div className="horizontal-main-container">
        <div className="workspace">
          <div className="workspace-ribbon side-dock-ribbon mod-left">
            <button className="clickable-icon sidebar-toggle-button" aria-label={s.leftOpen ? "Collapse" : "Expand"} title={s.leftOpen ? "Collapse" : "Expand"} onClick={() => settings.set({ leftOpen: !s.leftOpen })}>
              <PanelLeft />
            </button>
            <div className="side-dock-actions">
              <button className="clickable-icon side-dock-ribbon-action" aria-label="Open quick switcher" title="Open quick switcher" onClick={openQuickSwitcher}>
                <Files />
              </button>
              <button className="clickable-icon side-dock-ribbon-action" aria-label="Search" title="Search" onClick={() => openSearch()}>
                <Search />
              </button>
              <button className="clickable-icon side-dock-ribbon-action" aria-label="Create new note" title="Create new note" onClick={() => createNewNote("current")}>
                <FilePlus2 />
              </button>
              <button className="clickable-icon side-dock-ribbon-action" aria-label="새 아웃라인" title="새 아웃라인" onClick={() => createNewOutline()}>
                <ListTree />
              </button>
              <button
                className="clickable-icon side-dock-ribbon-action scm-ribbon-btn"
                aria-label="Source Control"
                title={`Source Control (${scmCount})`}
                onClick={() => settings.set({ leftOpen: true, leftTab: "scm" })}
              >
                <GitBranch />
                {scmCount > 0 && <span className="scm-ribbon-badge">{scmCount}</span>}
              </button>
              <button className="clickable-icon side-dock-ribbon-action" aria-label="Open command palette" title="Open command palette" onClick={openCommandPalette}>
                <Command />
              </button>
            </div>
            <div className="side-dock-settings">
              <button className="clickable-icon side-dock-ribbon-action" aria-label="Toggle theme" title="Toggle light/dark" onClick={() => settings.set({ theme: s.theme === "dark" ? "light" : "dark" })}>
                {s.theme === "dark" ? <Sun /> : <Moon />}
              </button>
            </div>
          </div>

          {s.leftOpen && (
            <div className="workspace-split mod-horizontal mod-sidedock mod-left-split" style={{ width: s.leftWidth }}>
              <LeftSidebar />
              <VaultProfile onOpenSettings={() => setSettingsOpen(true)} />
              <SidebarResizer side="left" />
            </div>
          )}

          <div className="workspace-split mod-vertical mod-root">
            <Workspace
              model={layout}
              renderView={(ctx) => <LeafView ctx={ctx} />}
              getTitle={tabTitleOf}
              getIcon={iconOf}
              tabMenuItems={(tab) => tabMenuItems(tab)}
              acceptExternalDrag={(types) => types.includes(DRAG_MIME)}
              onExternalDrop={(dt, target) => {
                let paths: string[] = [];
                try {
                  paths = JSON.parse(dt.getData(DRAG_MIME));
                } catch {
                  return;
                }
                const files = paths.map((p) => vault.getFileByPath(p)).filter((f): f is NonNullable<typeof f> => !!f);
                if (!files.length) return;
                // Dropped on the body of a tab (not its header strip): Obsidian opens the file in that tab.
                if (target.zone === "center" && target.index === undefined) {
                  const g = layout.getGroups().find((gg) => gg.id === target.groupId);
                  const tab = g?.tabs.find((t) => t.id === g.activeTabId);
                  if (tab && !tab.pinned) {
                    layout.setTabView(tab.id, viewFor(files[0]));
                    layout.activateTab(tab.id);
                    files.shift();
                    if (!files.length) return;
                  }
                }
                let index = target.index;
                let group = target.groupId;
                let zone = target.zone;
                for (const f of files) {
                  const id = layout.openAt(viewFor(f), group, zone, index);
                  // Following files go into the same (possibly newly created) group, after the first.
                  const g = layout.getGroups().find((gg) => gg.tabs.some((t) => t.id === id))!;
                  group = g.id;
                  zone = "center";
                  index = g.tabs.findIndex((t) => t.id === id) + 1;
                }
              }}
            />
          </div>

          {s.rightOpen && (
            <div className="workspace-split mod-horizontal mod-sidedock mod-right-split" style={{ width: s.rightWidth }}>
              <SidebarResizer side="right" />
              <RightSidebar />
            </div>
          )}
          <div className="workspace-ribbon side-dock-ribbon mod-right">
            <button className="clickable-icon sidebar-toggle-button" aria-label={s.rightOpen ? "Collapse" : "Expand"} title={s.rightOpen ? "Collapse" : "Expand"} onClick={() => settings.set({ rightOpen: !s.rightOpen })}>
              <PanelRight />
            </button>
          </div>
        </div>
      </div>
      <StatusBar />
      <OverlayHost />
      <SuggestHost />
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      <VaultChooser />
    </div>
  );
}
