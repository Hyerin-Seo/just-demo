import {
  Fragment,
  createContext,
  memo,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type MouseEvent as RMouseEvent,
  type PointerEvent as RPointerEvent,
  type ReactNode,
} from "react";
import { ArrowLeftRight, ArrowUpDown, ChevronDown, Copy, FolderPlus, Layers, Link, Pin, PinOff, Plus, SquareSplitHorizontal, SquareSplitVertical, Trash2, Ungroup, Unlink, X } from "lucide-react";
import { cx, isModEvent, openMenu, type MenuItem } from "@just-demo/ui";
import {
  CHROME_TAB_GROUP_COLORS,
  CHROME_TAB_GROUP_COLOR_ORDER,
  LayoutModel,
  type ChromeTabGroupMeta,
  type DockZone,
  type LayoutNode,
  type Split,
  type Tab,
  type TabGroup,
  type ViewState,
} from "./model";

export const TAB_MIME = "application/x-just-demo-tab";

export interface ViewContext {
  tab: Tab;
  group: TabGroup;
  /** This tab is the visible one in its group. */
  visible: boolean;
  /** This tab is the visible one in the active group (has focus). */
  focused: boolean;
}

export interface WorkspaceProps {
  model: LayoutModel;
  /** Pass the same function every time: tabs are drawn again only when `ctx` or this function changes. */
  renderView: (ctx: ViewContext) => ReactNode;
  getTitle: (view: ViewState) => string;
  /** Icon shown in the tab header; Obsidian hides it for markdown notes. */
  getIcon?: (view: ViewState) => ReactNode | null;
  /** Extra tab context-menu items (e.g. "Reveal file in navigation"). */
  tabMenuItems?: (tab: Tab, group: TabGroup) => MenuItem[];
  acceptExternalDrag?: (types: readonly string[]) => boolean;
  onExternalDrop?: (dt: DataTransfer, target: { groupId: string; zone: DockZone; index?: number }) => void;
  /** Optional trailing controls rendered right before the tab-list chevron button. */
  headerTrailing?: (group: TabGroup) => ReactNode;
}

/**
 * False inside a tab that is behind another one. Hidden tabs stay mounted (cursor, undo and scroll survive),
 * so hooks that follow outside state should stand still while this is false and catch up when it turns true.
 */
export const TabVisibleContext = createContext(true);

interface TabLeafProps extends ViewContext {
  renderView: (ctx: ViewContext) => ReactNode;
}

const sameValues = (a: object, b: object) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
};

/** What one tab shows. A hidden tab is drawn again only when it shows something else. */
const TabLeaf = memo(
  function TabLeaf({ renderView, tab, group, visible, focused }: TabLeafProps) {
    // A tab that was never on screen (restored from the last visit) is not built until it is first shown.
    const [seen, setSeen] = useState(visible);
    if (visible && !seen) setSeen(true);
    if (!visible && !seen) return null;
    return <TabVisibleContext.Provider value={visible}>{renderView({ tab, group, visible, focused })}</TabVisibleContext.Provider>;
  },
  (a, b) =>
    a.visible === b.visible &&
    a.focused === b.focused &&
    a.renderView === b.renderView &&
    (b.visible ? a.tab === b.tab && a.group === b.group : sameValues(a.tab.view, b.tab.view)),
);

interface DropPreview {
  rect: { left: number; top: number; width: number; height: number };
  groupId: string;
  zone: DockZone;
  index?: number;
  /** Chrome-style center merge onto an existing tab */
  mergeTargetTabId?: string;
}

export function Workspace(props: WorkspaceProps) {
  const state = useSyncExternalStore(props.model.subscribe, props.model.getState);
  const [drop, setDrop] = useState<DropPreview | null>(null);
  const draggingTab = useRef<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const isOurDrag = (e: DragEvent) =>
    e.dataTransfer.types.includes(TAB_MIME) || (!!props.acceptExternalDrag && props.acceptExternalDrag(e.dataTransfer.types));

  const onDragOverGroup = (e: DragEvent, group: TabGroup, area: "header" | "content") => {
    if (!isOurDrag(e)) return;
    // Files dragged over editor text are left to the editor (it inserts a link), like Obsidian.
    // Holding Alt drops the file into the tab itself (opens it there), anywhere in the tab.
    const overEditor = !e.dataTransfer.types.includes(TAB_MIME) && area === "content" && !!(e.target as HTMLElement).closest(".cm-editor");
    if (overEditor && !e.altKey) {
      setDrop(null);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = e.dataTransfer.types.includes(TAB_MIME) ? "move" : "copy";
    const groupEl = (e.currentTarget as HTMLElement).closest(".workspace-tabs") as HTMLElement;
    if (area === "header") {
      const headers = Array.from(groupEl.querySelectorAll<HTMLElement>(".workspace-tab-header[data-tab-id]"));
      const isTabDrag = e.dataTransfer.types.includes(TAB_MIME);
      // Chrome-style drop on middle 44% of another tab -> merge into a Tab Group!
      if (isTabDrag) {
        for (const h of headers) {
          const r = h.getBoundingClientRect();
          const targetTabId = h.dataset.tabId;
          if (targetTabId && targetTabId !== draggingTab.current && e.clientX >= r.left && e.clientX <= r.right) {
            const rx = (e.clientX - r.left) / Math.max(r.width, 1);
            if (rx >= 0.28 && rx <= 0.72) {
              setDrop({
                groupId: group.id,
                zone: "center",
                mergeTargetTabId: targetTabId,
                rect: { left: r.left, top: r.top, width: r.width, height: r.height },
              });
              return;
            }
          }
        }
      }
      let index = headers.length;
      for (let i = 0; i < headers.length; i++) {
        const r = headers[i].getBoundingClientRect();
        if (e.clientX < r.left + r.width / 2) {
          index = i;
          break;
        }
      }
      const ref = headers[Math.min(index, headers.length - 1)]?.getBoundingClientRect();
      const bar = groupEl.querySelector(".workspace-tab-header-container")!.getBoundingClientRect();
      const x = ref ? (index >= headers.length ? ref.right : ref.left) : bar.left + 12;
      setDrop({ groupId: group.id, zone: "center", index, rect: { left: x - 2, top: bar.top + 6, width: 4, height: bar.height - 10 } });
      return;
    }
    const content = groupEl.querySelector(".workspace-tab-container")!.getBoundingClientRect();
    const x = (e.clientX - content.left) / content.width;
    const y = (e.clientY - content.top) / content.height;
    const edges: Array<[DockZone, number]> = [
      ["left", x],
      ["right", 1 - x],
      ["top", y],
      ["bottom", 1 - y],
    ];
    edges.sort((a, b) => a[1] - b[1]);
    let zone: DockZone = overEditor ? "center" : edges[0][1] < 0.25 ? edges[0][0] : "center";
    // A group's only tab cannot be split off from itself — show it as a center drop instead.
    if (draggingTab.current && zone !== "center" && group.tabs.length === 1 && group.tabs[0].id === draggingTab.current) zone = "center";
    const r = { left: content.left, top: content.top, width: content.width, height: content.height };
    if (zone === "left") r.width /= 2;
    if (zone === "right") {
      r.left += r.width / 2;
      r.width /= 2;
    }
    if (zone === "top") r.height /= 2;
    if (zone === "bottom") {
      r.top += r.height / 2;
      r.height /= 2;
    }
    setDrop({ groupId: group.id, zone, rect: r });
  };

  const onDropGroup = (e: DragEvent) => {
    if (!isOurDrag(e) || !drop) return;
    e.preventDefault();
    e.stopPropagation();
    const tabId = e.dataTransfer.getData(TAB_MIME) || draggingTab.current;
    if (tabId) {
      if (drop.mergeTargetTabId) props.model.mergeTabsIntoGroup(tabId, drop.mergeTargetTabId);
      else if (drop.index !== undefined) props.model.moveTab(tabId, drop.groupId, drop.index);
      else props.model.dockTab(tabId, drop.groupId, drop.zone);
    } else props.onExternalDrop?.(e.dataTransfer, { groupId: drop.groupId, zone: drop.zone, index: drop.index });
    setDrop(null);
    draggingTab.current = null;
    document.body.classList.remove("is-grabbing");
  };

  useEffect(() => {
    const clear = () => {
      setDrop(null);
      draggingTab.current = null;
    };
    window.addEventListener("dragend", clear);
    window.addEventListener("drop", clear);
    return () => {
      window.removeEventListener("dragend", clear);
      window.removeEventListener("drop", clear);
    };
  }, []);

  const renderNode = (node: LayoutNode): ReactNode =>
    node.kind === "tabs" ? (
      <TabGroupView
        key={node.id}
        group={node}
        active={state.activeGroupId === node.id}
        props={props}
        onDragOverGroup={onDragOverGroup}
        onDropGroup={onDropGroup}
        draggingTab={draggingTab}
      />
    ) : (
      <SplitView key={node.id} split={node} model={props.model} renderChild={renderNode} />
    );

  return (
    <div
      ref={rootRef}
      className="workspace-split mod-root"
      onDragLeave={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node)) setDrop(null);
      }}
    >
      {renderNode(state.root)}
      <div
        className={cx(
          "workspace-drop-overlay",
          drop && "is-visible",
          drop?.index !== undefined && "mod-insert",
          drop?.mergeTargetTabId && "mod-merge",
        )}
        style={drop ? { transform: `translate(${drop.rect.left}px, ${drop.rect.top}px)`, width: drop.rect.width, height: drop.rect.height } : undefined}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function SplitView({ split, model, renderChild }: { split: Split; model: LayoutModel; renderChild: (n: LayoutNode) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>, index: number) => {
    e.preventDefault();
    const el = ref.current;
    if (!el) return;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const rect = el.getBoundingClientRect();
    const total = split.direction === "row" ? rect.width : rect.height;
    let last = split.direction === "row" ? e.clientX : e.clientY;
    document.body.classList.add(split.direction === "row" ? "is-resizing-col" : "is-resizing-row");
    handle.classList.add("is-active");
    const move = (ev: PointerEvent) => {
      const cur = split.direction === "row" ? ev.clientX : ev.clientY;
      model.resize(split.id, index, (cur - last) / total);
      last = cur;
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.classList.remove("is-active");
      document.body.classList.remove("is-resizing-col", "is-resizing-row");
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  };
  return (
    <div ref={ref} className={cx("workspace-split", split.direction === "row" ? "mod-vertical" : "mod-horizontal")}>
      {split.children.map((child, i) => (
        <Fragment key={child.id}>
          <div className="workspace-split-child" style={{ flex: `${split.sizes[i]} 1 0` }}>
            {renderChild(child)}
          </div>
          {i < split.children.length - 1 && (
            <div
              className="workspace-leaf-resize-handle"
              onPointerDown={(e) => onPointerDown(e, i)}
              onDoubleClick={() => model.equalize(split.id)}
              role="separator"
              aria-orientation={split.direction === "row" ? "vertical" : "horizontal"}
            >
              <button
                type="button"
                className={cx("workspace-split-swap-btn", split.direction === "row" ? "mod-row" : "mod-col")}
                title={split.direction === "row" ? "좌우 탭 위치 바꾸기" : "상하 탭 위치 바꾸기"}
                aria-label={split.direction === "row" ? "좌우 탭 위치 바꾸기" : "상하 탭 위치 바꾸기"}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  model.swapSplit(split.id, i);
                }}
              >
                {split.direction === "row" ? <ArrowLeftRight size={11} /> : <ArrowUpDown size={11} />}
              </button>
            </div>
          )}
        </Fragment>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function TabGroupView(p: {
  group: TabGroup;
  active: boolean;
  props: WorkspaceProps;
  onDragOverGroup: (e: DragEvent, g: TabGroup, area: "header" | "content") => void;
  onDropGroup: (e: DragEvent) => void;
  draggingTab: React.MutableRefObject<string | null>;
}) {
  const { group, active, props } = p;
  const { model } = props;
  const innerRef = useRef<HTMLDivElement>(null);
  const tabGroups = model.getTabGroups();
  const [groupPop, setGroupPop] = useState<{ id: string; top: number; left: number } | null>(null);
  const [chipDropId, setChipDropId] = useState<string | null>(null);
  const groupPopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!groupPop) return;
    const onDown = (ev: MouseEvent) => {
      if (groupPopRef.current?.contains(ev.target as Node)) return;
      setGroupPop(null);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setGroupPop(null);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [groupPop]);

  useEffect(() => {
    innerRef.current?.querySelector(".workspace-tab-header.is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [group.activeTabId, group.tabs.length]);

  const tabMenu = (e: RMouseEvent, tab: Tab) => {
    e.preventDefault();
    const idx = group.tabs.indexOf(tab);
    const existingGroups = Object.values(model.getTabGroups());
    const groupMenuItems: MenuItem[] = [
      {
        title: "새 그룹에 추가",
        icon: <FolderPlus />,
        onClick: () => model.createTabGroup([tab.id]),
      },
      ...(existingGroups.length > 0
        ? [
            {
              title: "기존 그룹에 추가",
              icon: <Layers />,
              submenu: existingGroups.map((cg) => ({
                title: cg.title,
                checked: tab.tabGroupId === cg.id,
                onClick: () => model.addTabToGroup(tab.id, cg.id),
              })),
            } satisfies MenuItem,
          ]
        : []),
      ...(tab.tabGroupId
        ? [
            {
              title: "그룹에서 제거",
              icon: <Ungroup />,
              onClick: () => model.removeTabFromGroup(tab.id),
            } satisfies MenuItem,
          ]
        : []),
    ];
    const items: MenuItem[] = [
      ...groupMenuItems,
      { separator: true },
      { title: "닫기", icon: <X />, onClick: () => model.closeTab(tab.id, { force: true }) },
      { title: "다른 탭 모두 닫기", disabled: group.tabs.length < 2, onClick: () => model.closeOthers(tab.id) },
      { title: "오른쪽 탭 모두 닫기", disabled: idx === group.tabs.length - 1, onClick: () => model.closeToRight(tab.id) },
      { title: "모든 탭 닫기", onClick: () => model.closeAll(group.id) },
      { separator: true },
      tab.pinned
        ? { title: "Unpin", icon: <PinOff />, onClick: () => model.togglePin(tab.id) }
        : { title: "Pin", icon: <Pin />, onClick: () => model.togglePin(tab.id) },
      { separator: true },
      { title: "Split right", icon: <SquareSplitHorizontal />, onClick: () => model.splitTab(tab.id, "right") },
      { title: "Split down", icon: <SquareSplitVertical />, onClick: () => model.splitTab(tab.id, "down") },
      { title: "Open in new tab", icon: <Copy />, onClick: () => model.duplicateTab(tab.id) },
      { separator: true },
      tab.linkGroup
        ? { title: "Unlink tab", icon: <Unlink />, onClick: () => model.unlinkTab(tab.id) }
        : {
            title: "Link with tab...",
            icon: <Link />,
            disabled: model.getGroups().length < 2,
            onClick: () => {
              // Obsidian asks you to pick the other tab; here the choices are the tabs in other groups.
              const others = model.getGroups().filter((g) => g.id !== group.id).flatMap((g) => g.tabs);
              openMenu(
                { x: e.clientX + 8, y: e.clientY + 8 },
                others.map((t) => ({ title: props.getTitle(t.view), icon: <Link />, onClick: () => model.linkTabs(tab.id, t.id) })),
              );
            },
          },
    ];
    const extra = props.tabMenuItems?.(tab, group) ?? [];
    if (extra.length) items.push({ separator: true }, ...extra);
    openMenu({ x: e.clientX, y: e.clientY }, items);
  };

  const tabListMenu = (e: RMouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const activeTab = group.tabs.find((t) => t.id === group.activeTabId) ?? group.tabs[0];
    const activeIdx = activeTab ? group.tabs.indexOf(activeTab) : -1;
    const menuItems: MenuItem[] = [
      ...group.tabs.map((t) => ({
        title: props.getTitle(t.view),
        checked: t.id === group.activeTabId,
        icon: t.pinned ? <Pin /> : undefined,
        onClick: () => model.activateTab(t.id),
      })),
      { separator: true },
      {
        title: "현재 탭 닫기",
        icon: <X />,
        disabled: !activeTab,
        onClick: () => {
          if (activeTab) model.closeTab(activeTab.id, { force: true });
        },
      },
      {
        title: "다른 탭 모두 닫기",
        disabled: !activeTab || group.tabs.length < 2,
        onClick: () => {
          if (activeTab) model.closeOthers(activeTab.id);
        },
      },
      {
        title: "오른쪽 탭 모두 닫기",
        disabled: !activeTab || activeIdx < 0 || activeIdx === group.tabs.length - 1,
        onClick: () => {
          if (activeTab) model.closeToRight(activeTab.id);
        },
      },
      {
        title: "모든 탭 닫기",
        onClick: () => model.closeAll(group.id),
      },
    ];
    openMenu({ x: r.right - 220, y: r.bottom + 4 }, menuItems);
  };

  return (
    <div
      className={cx("workspace-tabs", active && "mod-active")}
      onMouseDownCapture={() => model.activateGroup(group.id)}
      onDragOver={(e) => p.onDragOverGroup(e, group, "content")}
      onDrop={p.onDropGroup}
    >
      <div className="workspace-tab-header-container" onDragOver={(e) => p.onDragOverGroup(e, group, "header")} onDoubleClick={(e) => e.target === e.currentTarget && model.newTab(group.id)}>
        <div
          className="workspace-tab-header-container-inner"
          ref={innerRef}
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
          }}
        >
          {(() => {
            type Seg =
              | { kind: "single"; tab: Tab }
              | { kind: "cluster"; meta: ChromeTabGroupMeta; tabs: Tab[] };
            const segs: Seg[] = [];
            let i = 0;
            while (i < group.tabs.length) {
              const t = group.tabs[i];
              const meta = t.tabGroupId ? tabGroups[t.tabGroupId] : undefined;
              if (!meta) {
                segs.push({ kind: "single", tab: t });
                i++;
                continue;
              }
              const clusterTabs: Tab[] = [];
              while (i < group.tabs.length && group.tabs[i].tabGroupId === meta.id) {
                clusterTabs.push(group.tabs[i]);
                i++;
              }
              segs.push({ kind: "cluster", meta, tabs: clusterTabs });
            }

            const renderHeaderTab = (tab: Tab, groupColorHex?: string) => {
              const isActive = tab.id === group.activeTabId;
              const icon = props.getIcon?.(tab.view);
              const title = props.getTitle(tab.view);
              return (
                <div
                  key={tab.id}
                  data-tab-id={tab.id}
                  className={cx(
                    "workspace-tab-header",
                    "tappable",
                    isActive && "is-active",
                    active && isActive && "mod-active",
                    tab.pinned && "mod-pinned",
                    groupColorHex && "mod-in-group",
                  )}
                  style={groupColorHex ? ({ "--tab-group-color": groupColorHex } as React.CSSProperties) : undefined}
                  data-type={tab.view.type}
                  draggable
                  aria-label={title}
                  title={tab.view.path ?? title}
                  onMouseDown={(e) => {
                    if (e.button === 1) e.preventDefault();
                    if (e.button === 0) model.activateTab(tab.id);
                  }}
                  onAuxClick={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      model.closeTab(tab.id);
                    }
                  }}
                  onContextMenu={(e) => tabMenu(e, tab)}
                  onDragStart={(e) => {
                    p.draggingTab.current = tab.id;
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData(TAB_MIME, tab.id);
                    document.body.classList.add("is-grabbing");
                  }}
                  onDragEnd={() => {
                    p.draggingTab.current = null;
                    document.body.classList.remove("is-grabbing");
                  }}
                >
                  <div className="workspace-tab-header-inner">
                    {icon && <div className="workspace-tab-header-inner-icon">{icon}</div>}
                    <div className="workspace-tab-header-inner-title">{title}</div>
                    <div className="workspace-tab-header-status-container">
                      {tab.linkGroup && (
                        <div className="workspace-tab-header-status-icon mod-linked" aria-label="Linked tab" title="Linked tab">
                          <Link />
                        </div>
                      )}
                      {tab.pinned && (
                        <div
                          className="workspace-tab-header-status-icon mod-pinned"
                          aria-label="Unpin"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            model.togglePin(tab.id);
                          }}
                        >
                          <Pin />
                        </div>
                      )}
                    </div>
                    {!tab.pinned && (
                      <div
                        className="workspace-tab-header-inner-close-button"
                        aria-label="Close"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          model.closeTab(tab.id);
                        }}
                      >
                        <X />
                      </div>
                    )}
                  </div>
                </div>
              );
            };

            return segs.map((seg) => {
              if (seg.kind === "single") return renderHeaderTab(seg.tab);
              const { meta, tabs } = seg;
              const palette = CHROME_TAB_GROUP_COLORS[meta.color] ?? CHROME_TAB_GROUP_COLORS.purple;
              return (
                <div
                  key={`cg-${meta.id}`}
                  className={cx("workspace-tab-cluster", meta.collapsed && "is-collapsed")}
                  style={{ "--tab-group-color": palette.hex, "--tab-group-bg": palette.bg } as React.CSSProperties}
                >
                  <button
                    type="button"
                    className={cx("workspace-tab-group-chip", chipDropId === meta.id && "is-drop-target")}
                    title={`${meta.title} (${tabs.length}개 탭) — 클릭: 접기/펼치기 · 우클릭: 그룹 편집`}
                    onClick={(e) => {
                      e.stopPropagation();
                      model.toggleTabGroupCollapsed(meta.id);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const r = e.currentTarget.getBoundingClientRect();
                      setGroupPop({
                        id: meta.id,
                        top: Math.min(window.innerHeight - 240, Math.round(r.bottom + 6)),
                        left: Math.min(window.innerWidth - 250, Math.max(12, Math.round(r.left))),
                      });
                    }}
                    onDragOver={(e) => {
                      if (!e.dataTransfer.types.includes(TAB_MIME)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setChipDropId(meta.id);
                    }}
                    onDragLeave={() => setChipDropId((cur) => (cur === meta.id ? null : cur))}
                    onDrop={(e) => {
                      const draggedId = e.dataTransfer.getData(TAB_MIME) || p.draggingTab.current;
                      setChipDropId(null);
                      if (!draggedId) return;
                      e.preventDefault();
                      e.stopPropagation();
                      model.addTabToGroup(draggedId, meta.id);
                    }}
                  >
                    <span className="workspace-tab-group-dot" />
                    {meta.title && <span className="workspace-tab-group-title">{meta.title}</span>}
                    {meta.collapsed && <span className="workspace-tab-group-count">{tabs.length}</span>}
                  </button>
                  {!meta.collapsed && tabs.map((t) => renderHeaderTab(t, palette.hex))}
                </div>
              );
            });
          })()}
        </div>
        <div className="workspace-tab-header-new-tab">
          <button className="clickable-icon" aria-label="New tab" title="New tab" onClick={() => model.newTab(group.id)}>
            <Plus />
          </button>
        </div>
        <div className="workspace-tab-header-spacer" />
        {props.headerTrailing && <div className="workspace-tab-header-trailing">{props.headerTrailing(group)}</div>}
        <div className="workspace-tab-header-tab-list">
          <button className="clickable-icon" aria-label="Show tab list" title="탭 목록 및 닫기" onClick={tabListMenu}>
            <ChevronDown />
          </button>
        </div>
      </div>
      {groupPop && tabGroups[groupPop.id] && (() => {
        const meta = tabGroups[groupPop.id];
        return (
          <div
            ref={groupPopRef}
            className="workspace-tab-group-pop"
            style={{ top: groupPop.top, left: groupPop.left }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              className="workspace-tab-group-input"
              defaultValue={meta.title}
              key={meta.id}
              placeholder="그룹 이름 입력"
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => model.renameTabGroup(meta.id, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) setGroupPop(null);
              }}
            />
            <div className="workspace-tab-group-colors">
              {CHROME_TAB_GROUP_COLOR_ORDER.map((c) => {
                const pal = CHROME_TAB_GROUP_COLORS[c];
                return (
                  <button
                    key={c}
                    type="button"
                    className={cx("workspace-tab-group-swatch", meta.color === c && "is-active")}
                    style={{ background: pal.hex }}
                    title={pal.label}
                    onClick={() => model.recolorTabGroup(meta.id, c)}
                  />
                );
              })}
            </div>
            <div className="workspace-tab-group-sep" />
            <button
              type="button"
              className="workspace-tab-group-action"
              onClick={() => {
                model.openTabInGroup(meta.id);
                setGroupPop(null);
              }}
            >
              <Plus size={13} />
              <span>그룹에 새 탭 추가</span>
            </button>
            <button
              type="button"
              className="workspace-tab-group-action"
              onClick={() => {
                model.ungroupTabGroup(meta.id);
                setGroupPop(null);
              }}
            >
              <Ungroup size={13} />
              <span>그룹 해제</span>
            </button>
            <button
              type="button"
              className="workspace-tab-group-action is-danger"
              onClick={() => {
                model.closeTabGroup(meta.id);
                setGroupPop(null);
              }}
            >
              <Trash2 size={13} />
              <span>그룹 및 탭 모두 닫기</span>
            </button>
          </div>
        );
      })()}
      <div className="workspace-tab-container">
        {group.tabs.map((tab) => {
          const visible = tab.id === group.activeTabId;
          return (
            <div
              key={tab.id}
              className={cx("workspace-leaf", active && visible && "mod-active")}
              style={visible ? undefined : { display: "none" }}
              onMouseDownCapture={(e) => {
                if (!isModEvent(e as unknown as MouseEvent)) model.activateTab(tab.id);
              }}
            >
              <TabLeaf renderView={props.renderView} tab={tab} group={group} visible={visible} focused={active && visible} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
