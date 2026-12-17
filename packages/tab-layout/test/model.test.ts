import { describe, expect, it } from "vitest";
import { LayoutModel, allGroups, type LayoutNode, type ViewState } from "../src/model";

function ids() {
  let n = 0;
  return (p: string) => `${p}${++n}`;
}
const md = (path: string): ViewState => ({ type: "markdown", path });
const shape = (n: LayoutNode): unknown =>
  n.kind === "tabs" ? n.tabs.map((t) => t.view.path ?? t.view.type) : { [n.direction]: n.children.map(shape) };

describe("opening files", () => {
  it("starts with one empty tab, and 'current' replaces it", () => {
    const m = new LayoutModel(null, ids());
    expect(shape(m.getState().root)).toEqual(["empty"]);
    m.open(md("a.md"));
    expect(shape(m.getState().root)).toEqual(["a.md"]);
    // empty → file does not create history
    expect(m.canGoBack(m.getActiveTab()!.id)).toBe(false);
  });

  it("'tab' inserts right after the active tab; pinned tabs never get replaced", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "tab");
    m.activateTab(m.getActiveGroup().tabs[0].id);
    m.open(md("c.md"), "tab");
    expect(shape(m.getState().root)).toEqual(["a.md", "c.md", "b.md"]);
    m.togglePin(m.getActiveTab()!.id);
    m.open(md("d.md"));
    expect(shape(m.getState().root)).toEqual(["a.md", "c.md", "d.md", "b.md"]);
  });

  it("per-tab back/forward history", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"));
    m.open(md("c.md"));
    const id = m.getActiveTab()!.id;
    m.goBack(id);
    m.goBack(id);
    expect(m.getActiveTab()!.view.path).toBe("a.md");
    m.goForward(id);
    expect(m.getActiveTab()!.view.path).toBe("b.md");
    m.open(md("x.md")); // new navigation clears forward
    expect(m.canGoForward(id)).toBe(false);
    // Another tab keeps its own history.
    m.open(md("z.md"), "tab");
    expect(m.canGoBack(m.getActiveTab()!.id)).toBe(false);
  });
});

describe("closing", () => {
  it("closing the right pane's last tab removes the split; the left pane takes 100%", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "split-right");
    expect(shape(m.getState().root)).toEqual({ row: [["a.md"], ["b.md"]] });
    m.closeTab(m.getActiveTab()!.id);
    expect(m.getState().root.kind).toBe("tabs");
    expect(shape(m.getState().root)).toEqual(["a.md"]);
  });

  it("closing the very last tab leaves an empty New tab", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.closeTab(m.getActiveTab()!.id);
    expect(shape(m.getState().root)).toEqual(["empty"]);
  });

  it("after a close the most recently used tab becomes active", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "tab");
    m.open(md("c.md"), "tab");
    const [a, , c] = m.getActiveGroup().tabs;
    m.activateTab(a.id);
    m.activateTab(c.id);
    m.closeTab(c.id);
    expect(m.getActiveTab()!.view.path).toBe("a.md");
  });

  it("pinned tabs survive close others / close to the right / close all, and ignore plain close", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "tab");
    m.open(md("c.md"), "tab");
    m.open(md("d.md"), "tab");
    const [a, b, c] = m.getActiveGroup().tabs;
    m.togglePin(c.id);
    m.closeOthers(b.id);
    expect(shape(m.getState().root)).toEqual(["b.md", "c.md"]);
    m.closeToRight(a.id); // a is gone already; no-op
    m.closeTab(c.id);
    expect(shape(m.getState().root)).toEqual(["b.md", "c.md"]);
    m.closeAll(m.getActiveGroup().id);
    expect(shape(m.getState().root)).toEqual(["c.md"]);
  });

  it("Ctrl+Shift+T reopens closed tabs in place, with their history", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "tab");
    m.open(md("c.md"));
    m.open(md("d.md"), "tab");
    const closing = m.getActiveGroup().tabs[1];
    m.closeTab(closing.id);
    expect(shape(m.getState().root)).toEqual(["a.md", "d.md"]);
    m.reopenClosed();
    expect(shape(m.getState().root)).toEqual(["a.md", "c.md", "d.md"]);
    expect(m.getActiveTab()!.back.map((v) => v.path)).toEqual(["b.md"]);
  });
});

describe("splits", () => {
  it("nests splits in both directions and flattens same-direction splits", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "split-right");
    m.open(md("c.md"), "split-right");
    expect(shape(m.getState().root)).toEqual({ row: [["a.md"], ["b.md"], ["c.md"]] });
    m.open(md("d.md"), "split-down");
    expect(shape(m.getState().root)).toEqual({ row: [["a.md"], ["b.md"], { column: [["c.md"], ["d.md"]] }] });
    const sizes = (m.getState().root as { sizes: number[] }).sizes;
    expect(sizes.reduce((x, y) => x + y)).toBeCloseTo(1);
    expect(sizes[1]).toBeCloseTo(0.25);
  });

  it("split right duplicates the view into a new group", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.splitTab(m.getActiveTab()!.id, "down");
    expect(shape(m.getState().root)).toEqual({ column: [["a.md"], ["a.md"]] });
  });

  it("resizing clamps to a minimum and keeps the total", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "split-right");
    const root = m.getState().root as { id: string; sizes: number[] };
    m.resize(root.id, 0, 0.2);
    expect((m.getState().root as { sizes: number[] }).sizes).toEqual([0.7, 0.30000000000000004].map((x) => expect.closeTo(x)));
    m.resize(root.id, 0, 5);
    const s = (m.getState().root as { sizes: number[] }).sizes;
    expect(s[1]).toBeCloseTo(0.08);
    m.equalize(root.id);
    expect((m.getState().root as { sizes: number[] }).sizes).toEqual([0.5, 0.5]);
  });
});

describe("drag docking", () => {
  it("dropping on an edge creates a split; dropping in the center moves into the group", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "tab");
    m.open(md("c.md"), "tab");
    const g = m.getActiveGroup();
    const [, b, c] = g.tabs;
    m.dockTab(c.id, g.id, "right");
    expect(shape(m.getState().root)).toEqual({ row: [["a.md", "b.md"], ["c.md"]] });
    m.dockTab(b.id, m.getActiveGroup().id, "top");
    expect(shape(m.getState().root)).toEqual({ row: [["a.md"], { column: [["b.md"], ["c.md"]] }] });
    const left = allGroups(m.getState().root)[0];
    m.dockTab(b.id, left.id, "center");
    expect(shape(m.getState().root)).toEqual({ row: [["a.md", "b.md"], ["c.md"]] });
  });

  it("a group's only tab cannot be split off from itself", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    const before = JSON.stringify(m.getState().root);
    m.dockTab(m.getActiveTab()!.id, m.getActiveGroup().id, "left");
    expect(JSON.stringify(m.getState().root)).toBe(before);
  });

  it("reorders tabs within a group and moves between groups", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "tab");
    m.open(md("c.md"), "tab");
    const g = m.getActiveGroup();
    m.moveTab(g.tabs[0].id, g.id, 3);
    expect(shape(m.getState().root)).toEqual(["b.md", "c.md", "a.md"]);
    m.open(md("x.md"), "split-right");
    const right = m.getActiveGroup();
    m.moveTab(m.getGroups()[0].tabs[0].id, right.id, 0);
    expect(shape(m.getState().root)).toEqual({ row: [["c.md", "a.md"], ["b.md", "x.md"]] });
  });

  it("opening a dragged-in file at an edge or in the center", () => {
    const m = new LayoutModel(null, ids());
    const g = m.getActiveGroup();
    m.openAt(md("a.md"), g.id, "center");
    expect(shape(m.getState().root)).toEqual(["a.md"]);
    m.openAt(md("b.md"), g.id, "bottom");
    expect(shape(m.getState().root)).toEqual({ column: [["a.md"], ["b.md"]] });
  });
});

describe("keyboard navigation", () => {
  it("Ctrl+Tab cycles and Ctrl+1..9 jumps (9 = last)", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "tab");
    m.open(md("c.md"), "tab");
    m.cycleTab(1);
    expect(m.getActiveTab()!.view.path).toBe("a.md");
    m.cycleTab(-1);
    expect(m.getActiveTab()!.view.path).toBe("c.md");
    m.goToTab(2);
    expect(m.getActiveTab()!.view.path).toBe("b.md");
    m.goToTab(9);
    expect(m.getActiveTab()!.view.path).toBe("c.md");
  });
});

describe("vault sync", () => {
  it("renaming a folder updates open tabs and history", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("Old/a.md"));
    m.open(md("Old/b.md"));
    m.renamePath("Old", "New");
    expect(m.getActiveTab()!.view.path).toBe("New/b.md");
    expect(m.getActiveTab()!.back[0].path).toBe("New/a.md");
  });

  it("deleting a file falls back in history or closes the tab", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"));
    m.open(md("b.md"), "split-right");
    m.removePath("b.md");
    expect(shape(m.getState().root)).toEqual(["a.md"]);
  });

  it("serialises to JSON and restores", () => {
    const m = new LayoutModel(null, ids());
    m.open(md("a.md"));
    m.open(md("b.md"), "split-down");
    const restored = new LayoutModel(JSON.parse(JSON.stringify(m.serialize())), ids());
    expect(shape(restored.getState().root)).toEqual(shape(m.getState().root));
    expect(new LayoutModel({ bogus: true } as never, ids()).getGroups().length).toBe(1);
  });
});

describe("linked tabs", () => {
  it("navigating a linked tab opens the same file in its partner; links dissolve when one closes", () => {
    let n = 0;
    const m = new LayoutModel(null, (p) => `${p}${++n}`);
    const a = m.open({ type: "markdown", path: "A.md" }, "current");
    const b = m.open({ type: "markdown", path: "B.md" }, "split-right");
    m.linkTabs(a, b);
    m.activateTab(a);
    m.open({ type: "markdown", path: "C.md" }, "current");
    expect(m.getTab(b)!.view.path).toBe("C.md");
    expect(m.getTab(b)!.back.map((v) => v.path)).toEqual(["B.md"]);
    m.closeTab(a);
    expect(m.getTab(b)!.linkGroup ?? null).toBeNull();
  });
});
