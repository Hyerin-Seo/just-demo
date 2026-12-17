import { describe, expect, it } from "vitest";
import { Vault } from "@just-demo/vault";
import { attachmentName, pastedImageStamp } from "../src/attachments";
import { embedKindFor, findSection, isEmbeddableExtension, parseEmbedSize, renderEmbedHtml, stripBlockIds } from "../src/embeds";
import { htmlToMarkdown } from "../src/html-to-markdown";
import { embedFor, linksForDraggable } from "../src/MarkdownView";
import { renderMarkdown } from "../src/render";

const NOTE = `# Title

Intro paragraph.

## Part A
A text ^a-block

- item one
- item two

^list

### Deeper
Deep text.

## Part B
B text.

> Quoted line
> second line

^quote
`;

describe("embeds: sections and blocks (Obsidian ![[Note#…]])", () => {
  it("finds a heading section up to the next heading of the same level", () => {
    const s = findSection(NOTE, "#Part A")!;
    expect(s.text).toContain("A text");
    expect(s.text).toContain("Deep text.");
    expect(s.text).not.toContain("B text.");
  });
  it("finds nested headings with #A#B", () => {
    expect(findSection(NOTE, "#Part A#Deeper")!.text).toContain("Deep text.");
  });
  it("finds a paragraph by its trailing block id", () => {
    expect(stripBlockIds(findSection(NOTE, "#^a-block")!.text).trim()).toBe("A text");
  });
  it("a standalone ^id line marks the block above it (list, quote)", () => {
    const list = findSection(NOTE, "#^list")!.text;
    expect(list).toContain("- item one");
    expect(list).toContain("- item two");
    expect(findSection(NOTE, "#^quote")!.text).toContain("> Quoted line");
  });
  it("returns null for a missing section", () => {
    expect(findSection(NOTE, "#Nope")).toBeNull();
    expect(findSection(NOTE, "#^nope")).toBeNull();
  });
  it("hides block ids from rendered text but not inside code", () => {
    const out = stripBlockIds("text ^abc\n\n^solo\n\n```\nkeep ^me\n```");
    expect(out).toContain("text");
    expect(out).not.toContain("^abc");
    expect(out).not.toContain("^solo");
    expect(out).toContain("keep ^me");
  });
});

describe("embeds: kinds and sizes", () => {
  it("maps extensions like Obsidian's accepted formats", () => {
    expect(embedKindFor("PNG")).toBe("image");
    expect(embedKindFor("avif")).toBe("image");
    expect(embedKindFor("mp3")).toBe("audio");
    expect(embedKindFor("mkv")).toBe("video");
    expect(embedKindFor("pdf")).toBe("pdf");
    expect(embedKindFor("canvas")).toBe("canvas");
    expect(embedKindFor("md")).toBe("markdown");
    expect(embedKindFor("zip")).toBe("file");
    expect(isEmbeddableExtension("pdf")).toBe(true);
    expect(isEmbeddableExtension("md")).toBe(false);
  });
  it("parses |100 and |640x480", () => {
    expect(parseEmbedSize("100")).toEqual({ width: 100, height: undefined });
    expect(parseEmbedSize("640x480")).toEqual({ width: 640, height: 480 });
    expect(parseEmbedSize("alias text")).toBeNull();
  });
  it("renders image sizes, PDF page/height and the missing-file card", () => {
    const img = renderEmbedHtml("pic.png|120", { kind: "image", src: "data:image/png;base64,AA", title: "pic.png" }, { renderNote: () => "" });
    expect(img).toContain('width="120"');
    const pdf = renderEmbedHtml("Paper.pdf#page=3&height=400", { kind: "pdf", src: "data:application/pdf;base64,AA", title: "Paper", path: "Paper.pdf" }, { renderNote: () => "" });
    expect(pdf).toContain('data-pdf-page="3"');
    expect(pdf).toContain('data-pdf-height="400"');
    const missing = renderEmbedHtml("Ghost", null, { renderNote: () => "" });
    expect(missing).toContain("is-unresolved");
    expect(missing).toContain("is not created yet. Click to create.");
  });
  it("keeps block embeds out of <p> in reading view", () => {
    const html = renderMarkdown("![[Other]]", { getEmbed: () => ({ kind: "markdown", text: "# H\n\n- a", title: "Other", path: "Other.md" }) });
    expect(html.startsWith("<p>")).toBe(false);
    expect(html).toContain("markdown-embed-content");
  });
  it("renders ```query as embedded search results", () => {
    const html = renderMarkdown("```query\nalpha\n```", {
      search: () => [{ path: "A.md", title: "A", matches: [{ text: "the alpha word", from: 4, length: 5 }] }],
    });
    expect(html).toContain("internal-query");
    expect(html).toContain("1 result");
    expect(html).toContain('<span class="search-result-file-matched-text">alpha</span>');
  });
  it("leaves host code blocks to the host", () => {
    const html = renderMarkdown("```vibe-outline\nfile: x.outline\n```", { codeBlocks: ["vibe-outline"] });
    expect(html).toContain('data-embed-type="vibe-outline"');
    expect(html).toContain("file: x.outline");
  });
});

describe("drag and drop rules", () => {
  const vault = new Vault();
  vault.create("Notes/Plan.md", "# Plan\n");
  vault.create("Files/Paper.pdf", "data:application/pdf;base64,AA");
  vault.create("Files/pic.png", "data:image/png;base64,AA");
  vault.create("Daily/Today.md", "");

  it("files dropped into a note: embeddable files are embedded, notes are linked", () => {
    expect(linksForDraggable(vault, { type: "file", path: "Files/Paper.pdf" }, "Daily/Today.md")).toEqual(["![[Paper.pdf]]"]);
    expect(linksForDraggable(vault, { type: "files", paths: ["Notes/Plan.md", "Files/pic.png"] }, "Daily/Today.md")).toEqual(["[[Plan]]", "![[pic.png]]"]);
  });
  it("headings and links keep their subpath", () => {
    expect(linksForDraggable(vault, { type: "heading", path: "Notes/Plan.md", heading: "Goals" }, "Daily/Today.md")).toEqual(["[[Plan#Goals]]"]);
    expect(linksForDraggable(vault, { type: "link", linktext: "Plan#Goals", sourcePath: "Daily/Today.md" }, "Daily/Today.md")).toEqual(["[[Plan#Goals]]"]);
    expect(linksForDraggable(vault, { type: "heading", path: "Notes/Plan.md", heading: "Goals" }, "Notes/Plan.md")).toEqual(["[[#Goals]]"]);
  });
  it("embedFor picks the viewer by file type", () => {
    expect(embedFor(vault, vault.getFileByPath("Files/Paper.pdf")!)?.kind).toBe("pdf");
    expect(embedFor(vault, vault.getFileByPath("Files/pic.png")!)?.kind).toBe("image");
    vault.create("x.outline", "{}");
    expect(embedFor(vault, vault.getFileByPath("x.outline")!, ["outline"])?.kind).toBe("custom");
  });
  it("clipboard images are named 'Pasted image YYYYMMDDHHmmss'", () => {
    const now = new Date(2026, 11, 17, 9, 5, 7);
    expect(pastedImageStamp(now)).toBe("20261217090507");
    expect(attachmentName({ name: "image.png", type: "image/png" }, { clipboard: true, now })).toEqual({ base: "Pasted image 20261217090507", ext: "png" });
    // A named file dropped from the desktop keeps its name.
    expect(attachmentName({ name: "image.png", type: "image/png" }, { now })).toEqual({ base: "image", ext: "png" });
    expect(attachmentName({ name: "Report.final.PDF", type: "application/pdf" })).toEqual({ base: "Report.final", ext: "pdf" });
  });
  it("attachment folder setting: root, same folder, subfolder, named folder", () => {
    expect(vault.getAvailablePathForAttachments("a", "png", "Daily/Today.md", "/")).toBe("a.png");
    expect(vault.getAvailablePathForAttachments("a", "png", "Daily/Today.md", "./")).toBe("Daily/a.png");
    expect(vault.getAvailablePathForAttachments("a", "png", "Daily/Today.md", "./assets")).toBe("Daily/assets/a.png");
    expect(vault.getAvailablePathForAttachments("a", "png", "Daily/Today.md", "Attachments")).toBe("Attachments/a.png");
    vault.create("Daily/a.png", "x");
    expect(vault.getAvailablePathForAttachments("A", "png", "Daily/Today.md", "./")).toBe("Daily/A 1.png");
  });
});

describe("HTML → Markdown (Convert pasted HTML to Markdown)", () => {
  it("converts headings, emphasis, links, lists and highlights", () => {
    const md = htmlToMarkdown('<h2>Title</h2><p>Some <b>bold</b>, <i>it</i>, <mark>hi</mark> and <a href="https://x.y">link</a>.</p><ul><li>one</li><li>two</li></ul><ol><li>a</li><li>b</li></ol>');
    expect(md).toContain("## Title");
    expect(md).toContain("**bold**");
    expect(md).toContain("*it*");
    expect(md).toContain("==hi==");
    expect(md).toContain("[link](https://x.y)");
    expect(md).toContain("- one\n- two");
    expect(md).toContain("1. a\n2. b");
  });
  it("drops scripts and styles", () => {
    expect(htmlToMarkdown("<style>p{}</style><script>x()</script><p>ok</p>")).toBe("ok");
  });
});
