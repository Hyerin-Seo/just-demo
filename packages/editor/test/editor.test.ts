import { describe, expect, it } from "vitest";
import { EditorSelection, EditorState, type Extension } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, foldable } from "@codemirror/language";
import {
  buildLivePreviewDecorations,
  deleteParagraph,
  editorHost,
  headingFoldRange,
  insertMarkdownLink,
  linkifyPaste,
  listFoldRange,
  obsidianSyntax,
  renderMarkdown,
  runOn,
  setHeading,
  toggleBold,
  toggleCheckbox,
  toggleComment,
  wikiDisplayText,
  wrapSelectionWith,
  markdownFolding,
} from "../src";

const md = (): Extension => markdown({ base: markdownLanguage, extensions: [obsidianSyntax] });

function state(doc: string, sel: number | [number, number] = 0, extra: Extension[] = []) {
  const s = EditorState.create({
    doc,
    selection: typeof sel === "number" ? EditorSelection.cursor(sel) : EditorSelection.range(sel[0], sel[1]),
    extensions: [md(), EditorState.allowMultipleSelections.of(true), ...extra],
  });
  ensureSyntaxTree(s, s.doc.length, 5000);
  return s;
}

describe("formatting commands", () => {
  it("bold wraps the selection, and toggles off again", () => {
    let s = runOn(state("make this bold", [5, 9]), toggleBold);
    expect(s.doc.toString()).toBe("make **this** bold");
    expect(s.sliceDoc(s.selection.main.from, s.selection.main.to)).toBe("this");
    s = runOn(s, toggleBold);
    expect(s.doc.toString()).toBe("make this bold");
  });

  it("bold with a cursor inside a word wraps the word; on empty space inserts a pair", () => {
    expect(runOn(state("one word", 6), toggleBold).doc.toString()).toBe("one **word**");
    const s = runOn(state("x ", 2), toggleBold);
    expect(s.doc.toString()).toBe("x ****");
    expect(s.selection.main.head).toBe(4);
  });

  it("Ctrl+/ comments with %%", () => {
    expect(runOn(state("secret", [0, 6]), toggleComment).doc.toString()).toBe("%%secret%%");
  });

  it("Ctrl+K inserts a markdown link around the selection", () => {
    const s = runOn(state("see docs", [4, 8]), insertMarkdownLink);
    expect(s.doc.toString()).toBe("see [docs]()");
    expect(s.selection.main.head).toBe(11);
  });

  it("Ctrl+Enter cycles plain → task → done", () => {
    let s = runOn(state("buy milk"), toggleCheckbox);
    expect(s.doc.toString()).toBe("- [ ] buy milk");
    s = runOn(s, toggleCheckbox);
    expect(s.doc.toString()).toBe("- [x] buy milk");
    s = runOn(s, toggleCheckbox);
    expect(s.doc.toString()).toBe("- [ ] buy milk");
    expect(runOn(state("- item"), toggleCheckbox).doc.toString()).toBe("- [ ] item");
  });

  it("sets heading levels and deletes paragraphs", () => {
    expect(runOn(state("## Title"), setHeading(3)).doc.toString()).toBe("### Title");
    expect(runOn(state("# Title"), setHeading(0)).doc.toString()).toBe("Title");
    expect(runOn(state("a\nb\nc", 2), deleteParagraph).doc.toString()).toBe("a\nc");
  });

  it("typing a marker with a selection wraps it", () => {
    const tr = wrapSelectionWith(state("wrap me", [0, 4]), "=");
    expect(tr!.state.doc.toString()).toBe("=wrap= me");
    expect(wrapSelectionWith(state("x", 0), "*")).toBeNull();
  });

  it("pasting a URL over selected text makes a link", () => {
    const tr = linkifyPaste(state("Obsidian site", [0, 8]), "https://obsidian.md");
    expect(tr!.state.doc.toString()).toBe("[Obsidian](https://obsidian.md) site");
    expect(linkifyPaste(state("x", 0), "https://a.b")).toBeNull();
  });
});

describe("obsidian syntax", () => {
  it("parses wikilinks, embeds, highlights, tags and comments", () => {
    const s = state("[[Note|alias]] ![[img.png]] ==hi== #tag/sub %%c%% [x](y)");
    const names: string[] = [];
    ensureSyntaxTree(s, s.doc.length)!.iterate({ enter: (n) => void names.push(n.name) });
    for (const n of ["WikiLink", "Embed", "Highlight", "Hashtag", "Comment", "Link"]) expect(names).toContain(n);
  });

  it("does not treat a heading marker or code as a tag", () => {
    const s = state("# Heading\n`#notatag` text#nope");
    const names: string[] = [];
    ensureSyntaxTree(s, s.doc.length)!.iterate({ enter: (n) => void names.push(n.name) });
    expect(names).not.toContain("Hashtag");
  });

  it("formats link display text like Obsidian", () => {
    expect(wikiDisplayText("Note")).toBe("Note");
    expect(wikiDisplayText("Note#Part")).toBe("Note > Part");
    expect(wikiDisplayText("Note#Part|Shown")).toBe("Shown");
    expect(wikiDisplayText("#Local")).toBe("Local");
  });
});

describe("folding", () => {
  const doc = "# A\ntext\n## B\nmore\n# C\n- item\n  - child\n  - child2\n- next";
  it("folds a heading section up to the next same-or-higher heading", () => {
    const s = state(doc);
    expect(headingFoldRange(s, 0)).toEqual({ from: 3, to: s.doc.line(4).to });
    expect(headingFoldRange(s, s.doc.line(3).from)).toEqual({ from: s.doc.line(3).to, to: s.doc.line(4).to });
  });
  it("folds list children by indentation", () => {
    const s = state(doc);
    expect(listFoldRange(s, s.doc.line(6).from)).toEqual({ from: s.doc.line(6).to, to: s.doc.line(8).to });
    expect(listFoldRange(s, s.doc.line(9).from)).toBeNull();
  });
  it("registers as a CodeMirror fold service", () => {
    const s = state(doc, 0, [markdownFolding]);
    expect(foldable(s, 0, 3)).not.toBeNull();
  });
});

describe("live preview reveal rules", () => {
  const host = editorHost.of({ isResolved: (t) => t !== "Missing", getEmbed: () => null, openLink: () => {} });
  const hiddenRanges = (s: EditorState) => {
    const out: string[] = [];
    buildLivePreviewDecorations(s).between(0, s.doc.length, (from, to, d) => {
      if ((d.spec as { widget?: unknown }).widget === undefined && d.spec.class === undefined && !d.spec.attributes && to > from) out.push(s.sliceDoc(from, to));
    });
    return out;
  };
  const classes = (s: EditorState) => {
    const out: string[] = [];
    buildLivePreviewDecorations(s).between(0, s.doc.length, (_f, _t, d) => {
      if (d.spec.class) out.push(d.spec.class as string);
    });
    return out;
  };

  it("hides bold markers unless the cursor touches the bold text", () => {
    const doc = "a **b** c";
    expect(hiddenRanges(state(doc, 0, [host]))).toEqual(["**", "**"]);
    expect(hiddenRanges(state(doc, 4, [host]))).toEqual([]);
  });

  it("hides heading marks unless the cursor is on that line", () => {
    const doc = "## Title\nbody";
    expect(hiddenRanges(state(doc, 10, [host]))).toEqual(["## "]);
    expect(hiddenRanges(state(doc, 5, [host]))).toEqual([]);
    expect(classes(state(doc, 10, [host]))).toContain("HyperMD-header HyperMD-header-2");
  });

  it("shows only the alias of an aliased wikilink, and marks unresolved links", () => {
    const s = state("x [[Note|Shown]] [[Missing]]\nend", 30, [host]);
    expect(hiddenRanges(s)).toEqual(["[[Note|", "]]", "[[", "]]"]);
    expect(classes(s).some((c) => c.includes("is-unresolved"))).toBe(true);
  });

  it("renders tasks as checkboxes and marks done lines", () => {
    const s = state("- [x] done\n- [ ] todo\n\nend", 22, [host]);
    expect(classes(s)).toEqual(expect.arrayContaining([expect.stringContaining("HyperMD-task-line is-checked")]));
  });

  it("replaces front matter with a properties widget until the cursor enters it", () => {
    const doc = "---\ntags: a\n---\nbody";
    let widgets = 0;
    buildLivePreviewDecorations(state(doc, doc.length, [host])).between(0, doc.length, (_f, _t, d) => {
      if ((d.spec as { block?: boolean }).block) widgets++;
    });
    expect(widgets).toBe(1);
    expect(classes(state(doc, 5, [host]))).toContain("cm-frontmatter-line");
  });
});

describe("reading view renderer", () => {
  it("renders wikilinks, unresolved links, tags, highlights, tasks, callouts and properties", () => {
    const html = renderMarkdown(
      "---\ntags:\n  - demo\n---\n[[Note|alias]] [[Missing]] #topic ==hot== %%hidden%%\n\n- [x] done\n\n> [!warning] Careful\n> body",
      { isResolved: (t) => t === "Note" },
    );
    expect(html).toContain('class="internal-link" data-href="Note"');
    expect(html).toContain(">alias<");
    expect(html).toContain('class="internal-link is-unresolved" data-href="Missing"');
    expect(html).toContain('data-tag="topic"');
    expect(html).toContain("<mark>hot</mark>");
    expect(html).not.toContain("hidden");
    expect(html).toContain('class="task-list-item is-checked"');
    expect(html).toContain('data-callout="warning"');
    expect(html).toContain("Careful");
    expect(html).toContain("metadata-container");
  });

  it("transcludes embeds with a depth limit", () => {
    const html = renderMarkdown("![[Other]]", {
      getEmbed: () => ({ kind: "markdown", text: "embedded **text** ![[Other]]", title: "Other", path: "Other.md" }),
    });
    expect(html).toContain("markdown-embed");
    expect(html).toContain("<strong>text</strong>");
    expect((html.match(/markdown-embed-title/g) ?? []).length).toBe(2);
  });
});
