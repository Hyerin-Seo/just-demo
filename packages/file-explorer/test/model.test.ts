import { describe, expect, it } from "vitest";
import { Vault } from "@just-demo/vault";
import { ExplorerModel, pruneNested, sortChildren } from "../src/model";

function setup() {
  let t = 0;
  const v = new Vault({ clock: () => (t += 10) });
  v.createFolder("A/B/C");
  v.createFolder("Z");
  v.create("A/note 10.md");
  v.create("A/note 2.md");
  v.create("A/B/deep.md");
  v.create("A/B/C/deeper.md");
  v.create("root.md");
  v.create("image.png");
  v.createFolder(".trash");
  return { v, m: new ExplorerModel(v) };
}
const paths = (m: ExplorerModel) => m.rows().map((r) => r.path);

describe("rows and sorting", () => {
  it("shows folders first, natural order, hides system folders and md extensions", () => {
    const { m } = setup();
    expect(paths(m)).toEqual(["A", "Z", "image.png", "root.md"]);
    expect(m.rows().find((r) => r.path === "root.md")?.name).toBe("root");
    m.setExpanded("A", true);
    expect(paths(m)).toEqual(["A", "A/B", "A/note 2.md", "A/note 10.md", "Z", "image.png", "root.md"]);
  });

  it("supports Obsidian's six sort orders", () => {
    const { v } = setup();
    const kids = v.listChildren(v.getFolderByPath("A")!);
    const names = (o: Parameters<typeof sortChildren>[1]) => sortChildren(kids, o).map((e) => e.name);
    expect(names("alphabetical")).toEqual(["B", "note 2.md", "note 10.md"]);
    expect(names("alphabeticalReverse")).toEqual(["B", "note 10.md", "note 2.md"]);
    expect(names("byCreatedTime")).toEqual(["B", "note 2.md", "note 10.md"]);
    expect(names("byCreatedTimeReverse")).toEqual(["B", "note 10.md", "note 2.md"]);
    v.modify("A/note 10.md", "changed");
    expect(names("byModifiedTime")).toEqual(["B", "note 10.md", "note 2.md"]);
    expect(names("byModifiedTimeReverse")).toEqual(["B", "note 2.md", "note 10.md"]);
  });
});

describe("folding", () => {
  it("collapse all / expand all / reveal", () => {
    const { m } = setup();
    m.expandAll();
    expect(paths(m)).toContain("A/B/C/deeper.md");
    expect(m.isAllCollapsed()).toBe(false);
    m.collapseAll();
    expect(m.isAllCollapsed()).toBe(true);
    m.reveal("A/B/C/deeper.md");
    expect(paths(m)).toContain("A/B/C/deeper.md");
    expect(m.getState().focused).toBe("A/B/C/deeper.md");
  });
});

describe("selection", () => {
  it("alt-click toggles, shift-click selects a range, plain click clears", () => {
    const { m } = setup();
    expect(m.clickSelect("A", { alt: true })).toBe(true);
    expect(m.clickSelect("root.md", { alt: true })).toBe(true);
    expect([...m.getState().selected]).toEqual(["A", "root.md"]);
    m.clickSelect("root.md", { alt: true });
    expect([...m.getState().selected]).toEqual(["A"]);
    m.clickSelect("image.png", { shift: true }); // anchor = root.md (last alt-click)
    expect([...m.getState().selected].sort()).toEqual(["A", "image.png", "root.md"]);
    expect(m.clickSelect("Z", {})).toBe(false);
    expect(m.getState().selected.size).toBe(0);
  });

  it("acts on the selection only when the clicked row is part of it, without nested duplicates", () => {
    const { m } = setup();
    m.clickSelect("A", { alt: true });
    m.clickSelect("A/note 2.md", { alt: true });
    m.clickSelect("root.md", { alt: true });
    expect(m.targetsFor("root.md").sort()).toEqual(["A", "root.md"]);
    expect(m.targetsFor("Z")).toEqual(["Z"]);
    expect(pruneNested(["A", "A/B", "Z"])).toEqual(["A", "Z"]);
  });
});

describe("keyboard (Obsidian tree semantics)", () => {
  it("arrow up/down move focus; shift extends selection", () => {
    const { m } = setup();
    m.moveFocus(1);
    expect(m.getState().focused).toBe("A");
    m.moveFocus(1, true);
    expect(m.getState().focused).toBe("Z");
    expect([...m.getState().selected]).toEqual(["A", "Z"]);
    m.moveFocus(-1);
    m.moveFocus(-1);
    expect(m.getState().focused).toBe("A");
  });

  it("right expands then steps in; left collapses then jumps to parent", () => {
    const { m } = setup();
    m.setFocused("A");
    m.keyRight();
    expect(m.isExpanded("A")).toBe(true);
    m.keyRight();
    expect(m.getState().focused).toBe("A/B");
    m.keyLeft(); // B collapsed already → jump to parent
    expect(m.getState().focused).toBe("A");
    m.keyLeft(); // collapse A
    expect(m.isExpanded("A")).toBe(false);
    m.setExpanded("A", true);
    m.setFocused("A/note 2.md");
    m.keyLeft(); // on a file → collapse parent and focus it
    expect(m.getState().focused).toBe("A");
    expect(m.isExpanded("A")).toBe(false);
  });

  it("left on a top-level file collapses everything", () => {
    const { m } = setup();
    m.expandAll();
    m.setFocused("root.md");
    m.keyLeft();
    expect(m.isAllCollapsed()).toBe(true);
  });
});

describe("drag and drop rules", () => {
  it("drops onto a file land in that file's folder", () => {
    const { m } = setup();
    expect(m.dropFolderFor("A/B/deep.md")).toBe("A/B");
    expect(m.dropFolderFor("A")).toBe("A");
    expect(m.dropFolderFor(null)).toBe("");
  });

  it("refuses dropping a folder into itself or its descendant", () => {
    const { m } = setup();
    expect(m.canDrop(["A"], "A")).toBe(false);
    expect(m.canDrop(["A"], "A/B/C")).toBe(false);
    expect(m.canDrop(["A/B"], "Z")).toBe(true);
  });

  it("refuses a drop that moves nothing (same parent)", () => {
    const { m } = setup();
    expect(m.canDrop(["A/note 2.md"], "A")).toBe(false);
    expect(m.canDrop(["A/note 2.md"], "")).toBe(true);
  });

  it("keeps expanded/selected state when the vault renames a folder", () => {
    const { v, m } = setup();
    m.expandAll();
    m.clickSelect("A/B/deep.md", { alt: true });
    v.subscribe((e) => e.type === "rename" && m.onRename(e.oldPath, e.file.path));
    v.subscribe((e) => e.type === "delete" && m.onDelete(e.path));
    v.move("A/B", "Z");
    expect(m.isExpanded("Z/B/C")).toBe(true);
    expect(m.getState().selected.has("Z/B/deep.md")).toBe(true);
    v.trash("Z/B");
    expect(m.getState().selected.size).toBe(0);
  });
});

