import { describe, expect, it } from "vitest";
import { blockAtLine, convertBlock, deleteBlock, duplicateBlock, insertBelow, topLevelBlocks, moveBlock, toggleBlockHighlight } from "../src/blocks";

const L = (s: string) => s.split("\n");
const J = (r: { lines: string[] } | null) => r?.lines.join("\n");

describe("blockAtLine", () => {
  const doc = L(`---
tags: a
---
# Title

first line
second line

- a
\t- a1
\t- a2
- b

| x | y |
| --- | --- |
| 1 | 2 |

> quote
> more

\`\`\`js
const x = 1;

\`\`\`
---`);

  it("finds paragraphs, headings and frontmatter", () => {
    expect(blockAtLine(doc, 1)).toMatchObject({ from: 0, to: 2, kind: "frontmatter" });
    expect(blockAtLine(doc, 3)).toMatchObject({ from: 3, to: 3, kind: "heading", level: 1 });
    expect(blockAtLine(doc, 6)).toMatchObject({ from: 5, to: 6, kind: "paragraph" });
    expect(blockAtLine(doc, 4)).toBeNull();
  });
  it("takes a list item with its children as one node", () => {
    expect(blockAtLine(doc, 8)).toMatchObject({ from: 8, to: 10, kind: "bullet", indent: "" });
    expect(blockAtLine(doc, 9)).toMatchObject({ from: 9, to: 9, indent: "\t" });
    expect(blockAtLine(doc, 11)).toMatchObject({ from: 11, to: 11 });
  });
  it("finds tables, quotes, code (with blank lines inside) and rules", () => {
    expect(blockAtLine(doc, 14)).toMatchObject({ from: 13, to: 15, kind: "table" });
    expect(blockAtLine(doc, 18)).toMatchObject({ from: 17, to: 18, kind: "quote" });
    expect(blockAtLine(doc, 22)).toMatchObject({ from: 20, to: 23, kind: "code" });
    expect(blockAtLine(doc, 24)).toMatchObject({ kind: "hr" });
  });
  it("lists top-level blocks once", () => {
    expect(topLevelBlocks(doc).map((b) => b.kind)).toEqual(["frontmatter", "heading", "paragraph", "bullet", "bullet", "table", "quote", "code", "hr"]);
  });
  it("keeps a lazy continuation line in its list item", () => {
    expect(blockAtLine(L("- item\nmore text\n\npara"), 1)).toMatchObject({ from: 0, to: 1, kind: "bullet" });
  });
});

describe("moveBlock", () => {
  const doc = L("P1\n\nP2\n\nP3");
  const at = (lines: string[], i: number) => blockAtLine(lines, i)!;

  it("moves a paragraph down and keeps blank lines between blocks", () => {
    expect(J(moveBlock(doc, at(doc, 0), at(doc, 2), "after"))).toBe("P2\n\nP1\n\nP3");
  });
  it("moves a paragraph to the top", () => {
    const r = moveBlock(doc, at(doc, 4), at(doc, 0), "before")!;
    expect(r.lines.join("\n")).toBe("P3\n\nP1\n\nP2");
    expect(r.at).toBe(0);
  });
  it("does nothing when dropped onto itself", () => {
    expect(moveBlock(doc, at(doc, 2), at(doc, 2), "before")).toBeNull();
    expect(moveBlock(doc, at(doc, 2), at(doc, 2), "after")).toBeNull();
  });
  it("moves list items tight, with their children", () => {
    const list = L("- a\n\t- a1\n- b\n- c");
    expect(J(moveBlock(list, at(list, 0), at(list, 3), "after"))).toBe("- b\n- c\n- a\n\t- a1");
    expect(J(moveBlock(list, at(list, 3), at(list, 0), "before"))).toBe("- c\n- a\n\t- a1\n- b");
  });
  it("takes the indent of the item it lands next to", () => {
    const list = L("- a\n\t- a1\n- b");
    expect(J(moveBlock(list, at(list, 2), at(list, 1), "before"))).toBe("- a\n\t- b\n\t- a1");
    expect(J(moveBlock(list, at(list, 1), at(list, 2), "after"))).toBe("- a\n- b\n- a1");
  });
  it("renumbers a numbered list after a move, copy or delete", () => {
    const o = L("1. a\n2. b\n\t- b1\n3. c");
    expect(J(moveBlock(o, at(o, 1), at(o, 0), "before"))).toBe("1. b\n\t- b1\n2. a\n3. c");
    expect(J(moveBlock(o, at(o, 0), at(o, 3), "after"))).toBe("1. b\n\t- b1\n2. c\n3. a");
    expect(J(duplicateBlock(o, at(o, 0)))).toBe("1. a\n2. a\n3. b\n\t- b1\n4. c");
    expect(J(deleteBlock(o, at(o, 0)))).toBe("1. b\n\t- b1\n2. c");
  });
  it("outdents a last child dropped after its own parent", () => {
    const list = L("- a\n\t- a1\n\t- a2\n- b");
    expect(J(moveBlock(list, at(list, 2), at(list, 0), "after"))).toBe("- a\n\t- a1\n- a2\n- b");
  });
  it("refuses to drop a node inside its own children", () => {
    const list = L("- a\n\t- a1\n- b");
    expect(moveBlock(list, at(list, 0), at(list, 1), "after")).toBeNull();
  });
  it("moves a list item out of a list as a paragraph-level block", () => {
    const d = L("# H\n\n- a\n- b");
    expect(J(moveBlock(d, at(d, 3), at(d, 0), "before"))).toBe("- b\n\n# H\n\n- a");
  });
});

describe("block actions", () => {
  const at = (lines: string[], i: number) => blockAtLine(lines, i)!;
  it("duplicates below", () => {
    const d = L("P1\n\nP2");
    expect(J(duplicateBlock(d, at(d, 0)))).toBe("P1\n\nP1\n\nP2");
    const l = L("- a\n- b");
    expect(J(duplicateBlock(l, at(l, 0)))).toBe("- a\n- a\n- b");
  });
  it("deletes and collapses blank lines", () => {
    const d = L("P1\n\nP2\n\nP3");
    expect(J(deleteBlock(d, at(d, 2)))).toBe("P1\n\nP3");
    expect(J(deleteBlock(d, at(d, 0)))).toBe("P2\n\nP3");
    expect(J(deleteBlock(L("only"), at(L("only"), 0)))).toBe("");
  });
  it("adds a line below for the + button", () => {
    const d = L("P1\nP1b\n\nP2");
    const r = insertBelow(d, at(d, 0), "/");
    expect(J(r)).toBe("P1\nP1b\n\n/\n\nP2");
    expect(r.at).toBe(3);
  });
  it("converts between kinds", () => {
    const p = L("hello\nworld");
    expect(J(convertBlock(p, at(p, 0), "h2"))).toBe("## hello world");
    expect(J(convertBlock(p, at(p, 0), "bullet"))).toBe("- hello\n- world");
    expect(J(convertBlock(p, at(p, 0), "ordered"))).toBe("1. hello\n2. world");
    expect(J(convertBlock(p, at(p, 0), "quote"))).toBe("> hello\n> world");
    expect(J(convertBlock(p, at(p, 0), "code"))).toBe("```\nhello\nworld\n```");
    expect(J(convertBlock(p, at(p, 0), "table"))).toBe("| hello |\n| --- |\n| world |");
    const h = L("### Title");
    expect(J(convertBlock(h, at(h, 0), "paragraph"))).toBe("Title");
    const l = L("- a\n\t- a1");
    expect(J(convertBlock(l, at(l, 0), "task"))).toBe("- [ ] a\n\t- a1");
    const c = L("```\nx\n```");
    expect(J(convertBlock(c, at(c, 0), "paragraph"))).toBe("x");
  });
  it("toggles highlight on the text, not the markers", () => {
    const l = L("- a\n\t- a1");
    const on = toggleBlockHighlight(l, at(l, 0))!;
    expect(J(on)).toBe("- ==a==\n\t- a1");
    expect(J(toggleBlockHighlight(on.lines, at(on.lines, 0)))).toBe("- a\n\t- a1");
    const h = L("## Head");
    expect(J(toggleBlockHighlight(h, at(h, 0)))).toBe("## ==Head==");
  });
});
