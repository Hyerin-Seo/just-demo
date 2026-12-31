import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Bookmark, Image as ImageIcon, FileText, FileAudio, FileVideo, ListTree, FileQuestion, Files, Command, Sun, Moon, PanelLeft, ShieldCheck, MessageCircle, Users, Globe, Highlighter, LayoutTemplate } from "lucide-react";
import { Workspace, type ViewContext, type ViewState } from "@just-demo/tab-layout";
import { DRAG_MIME } from "@just-demo/ui";
import { OverlayHost, SuggestHost, cx, type MenuItem } from "@just-demo/ui";
import { installHoverPreview } from "@just-demo/editor";
import { currentVault, explorer, layout, openLinkText, settings, useStore, vault, viewFor, webViewFor } from "./store";
import { commands, installHotkeys, openCommandPalette, openQuickSwitcher } from "./commands";
import { CUSTOM_CODE_BLOCKS, CUSTOM_EMBED_TYPES, LeafView } from "./views";
import { mountOutlineEmbed } from "../outline/outline-embed";
import { createNewOutline } from "../outline/outline-commands";
import { LeftSidebar } from "./sidebars";
import { VaultChooser, VaultProfile } from "./vault-switcher";
import { SettingsModal } from "./settings-modal";
import { RightAiPanel } from "../jenni/RightAiPanel";
import { FloatingAiChatBar } from "../jenni/FloatingAiChatBar";
import { JenniModalHost } from "../jenni/Modals";
import { CommentPopoverHost } from "../jenni/CommentOverlay";
import { HighlightPopoverHost } from "../jenni/ReadwiseHighlightPopover";
import { commentsStore } from "../jenni/comments-store";
import { jenniUi, openWebBeside, watchReadingLayout } from "../jenni/store";
import { matchLibraryOrMediaForFile } from "../jenni/doc-library-store";
import { isBookmarked, toggleBookmark } from "../jenni/tab-groups-store";

function titleOf(view: ViewState): string {
  if (view.type === "webviewer") return String(view.title || view.url || "Web Viewer");
  if (view.type === "source-reader") return String(view.title || "원문 뷰어");
  if (view.type === "empty" || !view.path) return "New tab";
  const f = vault.getFileByPath(view.path);
  if (!f) return view.path.split("/").pop() ?? view.path;
  return f.basename;
}

function iconOf(view: ViewState) {
  if (view.type === "webviewer") return <Globe />;
  if (view.type === "source-reader") return <FileText />;
  // Obsidian hides the icon of markdown and empty tabs in the main area.
  if (view.type === "markdown" || view.type === "empty") return null;
  if (view.type === "image") return <ImageIcon />;
  if (view.type === "pdf") return <FileText />;
  if (view.type === "audio") return <FileAudio />;
  if (view.type === "video") return <FileVideo />;
  if (view.type === "outline") return <ListTree />;
  return <FileQuestion />;
}

const renderLeaf = (ctx: ViewContext) => <LeafView ctx={ctx} />;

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

/* The app is split so that each part follows only what it shows: a popover or a panel switch
   does not draw the documents, the file list or the chat again. */

const Ribbon = memo(function Ribbon() {
  const theme = useStore(settings, (s) => s.theme);
  const leftOpen = useStore(settings, (s) => s.leftOpen);
  const leftTab = useStore(settings, (s) => s.leftTab);
  const rightOpen = useStore(settings, (s) => s.rightOpen);
  const mode = useStore(jenniUi, (j) => j.rightPanelMode);
  const openCommentCount = useStore(commentsStore, (c) => c.threads.filter((t) => !t.resolved).length);
  return (
    <div className="workspace-ribbon side-dock-ribbon mod-left">
      <button className="clickable-icon sidebar-toggle-button" aria-label={leftOpen ? "Collapse" : "Expand"} title={leftOpen ? "Collapse" : "Expand"} onClick={() => settings.set({ leftOpen: !leftOpen })}>
        <PanelLeft />
      </button>
      <div className="side-dock-actions">
        <button className="clickable-icon side-dock-ribbon-action" aria-label="Open quick switcher" title="Open quick switcher" onClick={openQuickSwitcher}>
          <Files />
        </button>
        <button className="clickable-icon side-dock-ribbon-action" aria-label="새 아웃라인" title="새 아웃라인" onClick={() => createNewOutline()}>
          <ListTree />
        </button>
        <button className="clickable-icon side-dock-ribbon-action" aria-label="Open command palette" title="Open command palette" onClick={openCommandPalette}>
          <Command />
        </button>
        <button
          className={cx("clickable-icon side-dock-ribbon-action", leftOpen && leftTab === "highlights" && "is-active")}
          aria-label="수집함 (하이라이트)"
          title="수집함 (하이라이트)"
          onClick={() => {
            if (leftOpen && leftTab === "highlights") {
              settings.set({ leftTab: "files" });
            } else {
              settings.set({ leftOpen: true, leftTab: "highlights" });
            }
          }}
        >
          <Highlighter />
        </button>
        <button
          className={cx("clickable-icon side-dock-ribbon-action", leftOpen && leftTab === "templates" && "is-active")}
          aria-label="컴포넌트 템플릿"
          title="컴포넌트 템플릿"
          onClick={() => {
            if (leftOpen && leftTab === "templates") {
              settings.set({ leftTab: "files" });
            } else {
              settings.set({ leftOpen: true, leftTab: "templates" });
            }
          }}
        >
          <LayoutTemplate />
        </button>
        <button
          className={cx("clickable-icon side-dock-ribbon-action gb-ribbon-comment-btn", rightOpen && mode === "comments" && "is-active")}
          aria-label="코멘트"
          title="코멘트 (Comments)"
          onClick={() => {
            if (rightOpen && mode === "comments") {
              settings.set({ rightOpen: false });
            } else {
              settings.set({ rightOpen: true });
              jenniUi.set({ rightPanelMode: "comments" });
            }
          }}
        >
          <MessageCircle />
          {openCommentCount > 0 && <span className="gb-ribbon-badge">{openCommentCount}</span>}
        </button>
        <button
          className={cx("clickable-icon side-dock-ribbon-action", rightOpen && mode === "review" && "is-active")}
          aria-label="검토"
          title="검토"
          onClick={() => {
            if (rightOpen && mode === "review") {
              jenniUi.set({ rightPanelMode: "chat" });
            } else {
              settings.set({ rightOpen: true });
              jenniUi.set({ rightPanelMode: "review" });
            }
          }}
        >
          <ShieldCheck />
        </button>
        <button
          className="clickable-icon side-dock-ribbon-action"
          aria-label="공유"
          title="공유"
          onClick={() => jenniUi.set({ shareModalOpen: true })}
        >
          <Users />
        </button>
      </div>
      <div className="side-dock-settings">
        <button className="clickable-icon side-dock-ribbon-action" aria-label="Toggle theme" title="Toggle light/dark" onClick={() => settings.set({ theme: theme === "dark" ? "light" : "dark" })}>
          {theme === "dark" ? <Sun /> : <Moon />}
        </button>
      </div>
    </div>
  );
});

const tabMenuItems = (tab: { view: ViewState }): MenuItem[] => {
  const p = tab.view.path;
  if (!p) return [];
  const bookmarked = isBookmarked(p);
  return [
    {
      title: bookmarked ? "책갈피에서 제거" : "책갈피에 추가",
      icon: <Bookmark />,
      onClick: () => {
        toggleBookmark(p);
      },
    },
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

const Documents = memo(function Documents() {
  return (
    <Workspace
      model={layout}
      renderView={renderLeaf}
      getTitle={titleOf}
      getIcon={iconOf}
      tabMenuItems={tabMenuItems}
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
  );
});

export function App() {
  const theme = useStore(settings, (s) => s.theme);
  const leftOpen = useStore(settings, (s) => s.leftOpen);
  const rightOpen = useStore(settings, (s) => s.rightOpen);
  const leftWidth = useStore(settings, (s) => s.leftWidth);
  const rightWidth = useStore(settings, (s) => s.rightWidth);
  const reading = useStore(settings, (s) => !!s.readingRestore);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => installHotkeys(), []);
  useEffect(() => {
    const off = watchReadingLayout();
    return () => void off();
  }, []);
  // Safety net: clear stuck drag cursor classes if a dragged tab/file unmounts before dragend fires.
  useEffect(() => {
    const clearGrab = () => document.body.classList.remove("is-grabbing");
    clearGrab();
    window.addEventListener("dragend", clearGrab, true);
    window.addEventListener("drop", clearGrab, true);
    window.addEventListener("pointerup", clearGrab, true);
    window.addEventListener("blur", clearGrab);
    return () => {
      window.removeEventListener("dragend", clearGrab, true);
      window.removeEventListener("drop", clearGrab, true);
      window.removeEventListener("pointerup", clearGrab, true);
      window.removeEventListener("blur", clearGrab);
    };
  }, []);
  // Window title like Obsidian's "Note - Vault - Obsidian".
  useEffect(() => {
    const update = () => {
      const path = layout.getActiveTab()?.view.path;
      const note = path ? path.split("/").pop()!.replace(/\.[^.]+$/, "") : null;
      document.title = [note, currentVault.name, "Just Demo v0.1.0"].filter(Boolean).join(" - ");
    };
    update();
    const offLayout = layout.subscribe(update);
    const offVault = vault.subscribe((e) => {
      if (e.type === "rename" || e.type === "delete") update();
    });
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
        shouldPreview: (_linktext, sourcePath, file) => {
          if (jenniUi.get().activeCitation) return false;
          return !matchLibraryOrMediaForFile(file.path, sourcePath).isLibraryOrMedia;
        },
      }),
    [],
  );
  useEffect(() => {
    document.body.classList.toggle("theme-dark", theme === "dark");
    document.body.classList.toggle("theme-light", theme !== "dark");
  }, [theme]);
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

  // Intercept external http(s) links clicked inside the workspace and open them in an Obsidian-style Web Viewer split tab.
  // Hold Shift to bypass and open in a real browser tab.
  useEffect(() => {
    const onExternalLinkClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest<HTMLAnchorElement>("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href") ?? "";
      if (!/^https?:\/\//i.test(href)) return;
      if (!anchor.closest(".workspace-split.mod-root, .jenni-right-panel, .jenni-popover")) return;
      e.preventDefault();
      e.stopPropagation();
      const label = anchor.textContent?.trim();
      const view = webViewFor(anchor.href, label);
      if (!view) return;
      if (e.ctrlKey || e.metaKey) layout.open(view, "tab");
      else openWebBeside(anchor.href, label);
    };
    document.addEventListener("click", onExternalLinkClick, true);
    return () => document.removeEventListener("click", onExternalLinkClick, true);
  }, []);

  return (
    <div className="app-container" ref={rootRef}>
      <div className="horizontal-main-container">
        <div className="workspace">
          <Ribbon />

          {leftOpen && (
            <div className="workspace-split mod-horizontal mod-sidedock mod-left-split" style={{ width: leftWidth }}>
              <LeftSidebar />
              <VaultProfile onOpenSettings={openSettings} />
              <SidebarResizer side="left" />
            </div>
          )}

          <div className="workspace-split mod-vertical mod-root">
            <Documents />
            <FloatingAiChatBar />
          </div>

          {rightOpen && (
            <div className={cx("workspace-split mod-horizontal mod-sidedock mod-right-split jenni-right-split", reading && "is-reading")} style={{ width: rightWidth }}>
              <SidebarResizer side="right" />
              <RightAiPanel />
            </div>
          )}
        </div>
      </div>
      <OverlayHost />
      <SuggestHost />
      <JenniModalHost />
      <CommentPopoverHost />
      <HighlightPopoverHost />
      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
      <VaultChooser />
    </div>
  );
}
