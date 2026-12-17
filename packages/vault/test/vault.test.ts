import { describe, expect, it } from "vitest";
import { Vault, isVaultError, normalizePath, parseFrontMatter, parseLinks, type VaultEvent } from "../src";

function makeVault() {
  let t = 1000;
  const v = new Vault({ name: "Test", clock: () => ++t });
  v.createFolder("Projects/Alpha");
  v.createFolder("Archive");
  v.create("Projects/Alpha/Plan.md", "# Plan\nSee [[Spec]] and [[Spec#Goals|goals]].\n");
  v.create("Projects/Alpha/Spec.md", "---\ntags:\n  - spec\nstatus: draft\n---\n# Spec\n## Goals\nLink back to [[Plan]].\n");
  v.create("Home.md", "Start at [[Projects/Alpha/Plan]] or [md](Projects/Alpha/Spec.md).\n![[diagram.png]]\n");
  v.create("diagram.png", "PNG");
  return v;
}

describe("paths", () => {
  it("normalises separators and refuses traversal", () => {
    expect(normalizePath("/a\\b//c/")).toBe("a/b/c");
    expect(() => normalizePath("a/../../x")).toThrowError(/escapes/);
  });
});

describe("create / read / modify", () => {
  it("creates parents, reads back, and refuses duplicates", () => {
    const v = makeVault();
    expect(v.read("Projects/Alpha/Plan.md")).toContain("# Plan");
    try {
      v.create("Home.md", "x");
      expect.unreachable();
    } catch (e) {
      expect(isVaultError(e, "FS_FILE_EXISTS")).toBe(true);
    }
  });

  it("rejects names Obsidian rejects (brackets, colon, leading dot)", () => {
    const v = makeVault();
    for (const bad of ["a[1].md", "a:b.md", ".hidden.md", "x|y.md"]) {
      expect(() => v.create(bad)).toThrow();
    }
  });

  it("folder vs file type strictness", () => {
    const v = makeVault();
    expect(() => v.read("Projects")).toThrowError(/folder/i);
    expect(() => v.create("Home.md/child.md")).toThrow();
  });

  it("emits create / modify events and bumps version", () => {
    const v = makeVault();
    const events: VaultEvent["type"][] = [];
    v.subscribe((e) => events.push(e.type));
    const before = v.version;
    const f = v.create("New.md", "a");
    v.modify(f, "b");
    v.modify(f, "b"); // no-op
    expect(events).toEqual(["create", "modify"]);
    expect(v.version).toBe(before + 2);
  });

  it("numbers untitled files like Obsidian", () => {
    const v = makeVault();
    expect(v.getAvailablePathInFolder("", "Untitled", "md")).toBe("Untitled.md");
    v.create("Untitled.md");
    expect(v.getAvailablePathInFolder("", "Untitled", "md")).toBe("Untitled 1.md");
    v.create("Untitled 1.md");
    expect(v.getAvailablePathInFolder("", "Untitled", "md")).toBe("Untitled 2.md");
  });
});

describe("rename keeps links working", () => {
  it("rewrites wikilinks (with heading and alias) and markdown links when a file is renamed", () => {
    const v = makeVault();
    const res = v.rename("Projects/Alpha/Spec.md", "Projects/Alpha/Specification.md");
    expect(res.totalLinkUpdates).toBe(3);
    expect(v.read("Projects/Alpha/Plan.md")).toContain("[[Specification]] and [[Specification#Goals|goals]]");
    expect(v.read("Home.md")).toContain("[md](Projects/Alpha/Specification.md)");
  });

  it("moves a folder with descendants and rewrites path-style links", () => {
    const v = makeVault();
    const res = v.rename("Projects/Alpha", "Archive/Alpha");
    expect(res.affected.map((a) => a.newPath).sort()).toEqual([
      "Archive/Alpha",
      "Archive/Alpha/Plan.md",
      "Archive/Alpha/Spec.md",
    ]);
    expect(v.getFileByPath("Archive/Alpha/Plan.md")).not.toBeNull();
    // A path-style link becomes the shortest unique form.
    expect(v.read("Home.md")).toContain("[[Plan]]");
    expect(v.resolveLink("Plan", "Home.md")?.path).toBe("Archive/Alpha/Plan.md");
  });

  it("refuses to move a folder into its own descendant", () => {
    const v = makeVault();
    v.createFolder("Projects/Alpha/Deep");
    try {
      v.rename("Projects", "Projects/Alpha/Deep/Projects");
      expect.unreachable();
    } catch (e) {
      expect(isVaultError(e, "FS_INVALID_MOVE")).toBe(true);
    }
  });

  it("refuses to overwrite an existing destination", () => {
    const v = makeVault();
    expect(() => v.rename("Home.md", "Projects/Alpha/Plan.md")).toThrowError(/exists/);
  });

  it("keeps the shortest link unique when basenames collide", () => {
    const v = makeVault();
    v.create("Archive/Plan.md", "old plan");
    const res = v.rename("Projects/Alpha/Plan.md", "Projects/Alpha/Plan v2.md");
    expect(res.totalLinkUpdates).toBeGreaterThan(0);
    expect(v.read("Projects/Alpha/Spec.md")).toContain("[[Plan v2]]");
  });
});

describe("delete and trash", () => {
  it("refuses to delete a non-empty folder without recursive", () => {
    const v = makeVault();
    try {
      v.delete("Projects");
      expect.unreachable();
    } catch (e) {
      expect(isVaultError(e, "FS_DIRECTORY_NOT_EMPTY")).toBe(true);
    }
    v.delete("Projects", { recursive: true });
    expect(v.getAbstractFileByPath("Projects/Alpha/Plan.md")).toBeNull();
  });

  it("moves to .trash, hides it from the user tree, and links become unresolved", () => {
    const v = makeVault();
    const trashed = v.trash("Projects/Alpha/Spec.md");
    expect(trashed).toBe(".trash/Spec.md");
    expect(v.getFiles().some((f) => f.path.startsWith(".trash"))).toBe(false);
    expect(v.listChildren().some((c) => c.name === ".trash")).toBe(false);
    expect(v.getFileByPath(".trash/Spec.md")).not.toBeNull();
    expect(v.getUnresolvedLinks("Projects/Alpha/Plan.md")).toContain("Spec");
    v.create("Projects/Alpha/Spec.md", "again");
    expect(v.trash("Projects/Alpha/Spec.md")).toBe(".trash/Spec 1.md");
  });
});

describe("metadata cache", () => {
  it("parses links but ignores code", () => {
    const links = parseLinks("[[A]] `[[B]]`\n```\n[[C]]\n```\n![[D.png]] [x](https://e.com)");
    expect(links.map((l) => l.target)).toEqual(["A", "D.png"]);
    expect(links[1].embed).toBe(true);
  });

  it("finds backlinks, headings and tags", () => {
    const v = makeVault();
    const back = v.getBacklinks("Projects/Alpha/Spec.md").map((b) => [b.source.path, b.count]);
    expect(back).toEqual([
      ["Home.md", 1],
      ["Projects/Alpha/Plan.md", 2],
    ]);
    expect(v.getHeadings("Projects/Alpha/Spec.md").map((h) => h.text)).toEqual(["Spec", "Goals"]);
    expect(v.getTags("Projects/Alpha/Spec.md").map((t) => t.tag)).toEqual(["spec"]);
  });

  it("resolves a non-markdown embed by file name", () => {
    const v = makeVault();
    expect(v.resolveLink("diagram.png", "Home.md")?.path).toBe("diagram.png");
  });
});

describe("front matter", () => {
  it("edits properties and preserves the body byte for byte", () => {
    const v = makeVault();
    const body = "# Spec\n## Goals\nLink back to [[Plan]].\n";
    v.processFrontMatter("Projects/Alpha/Spec.md", (fm) => {
      fm.status = "done";
      fm.owner = "Rin";
    });
    const text = v.read("Projects/Alpha/Spec.md");
    expect(text.endsWith(body)).toBe(true);
    expect(parseFrontMatter(text)?.data).toEqual({ tags: ["spec"], status: "done", owner: "Rin" });
    expect(text.includes("\r")).toBe(false);
  });

  it("adds front matter to a file that has none", () => {
    const v = makeVault();
    v.processFrontMatter("Home.md", (fm) => {
      fm.aliases = ["Start"];
    });
    expect(v.read("Home.md").startsWith("---\naliases:\n  - Start\n---\nStart at")).toBe(true);
  });
});

describe("snapshot", () => {
  it("round-trips through JSON", () => {
    const v = makeVault();
    const copy = Vault.fromSnapshot(JSON.parse(JSON.stringify(v.toSnapshot())));
    expect(copy.getFiles().map((f) => f.path).sort()).toEqual(v.getFiles().map((f) => f.path).sort());
    expect(copy.read("Home.md")).toBe(v.read("Home.md"));
  });

  it("readonly vault refuses writes", () => {
    const v = Vault.fromSnapshot(makeVault().toSnapshot(), { readonly: true });
    expect(() => v.create("x.md")).toThrowError(/read-only/);
  });
});

describe("search operators", () => {
  it("supports AND, -exclude, quotes, file:, path:, tag:", () => {
    const v = new Vault();
    v.create("Notes/Alpha.md", "# Alpha\nred apple pie\n#fruit");
    v.create("Notes/Beta.md", "green apple\n#fruit/green");
    v.create("Other/Gamma.md", "red car");
    const names = (q: string) => v.search(q).map((r) => r.file.basename).sort();
    expect(names("apple")).toEqual(["Alpha", "Beta"]);
    expect(names("red apple")).toEqual(["Alpha"]);
    expect(names("red -apple")).toEqual(["Gamma"]);
    expect(names('"apple pie"')).toEqual(["Alpha"]);
    expect(names("file:gam")).toEqual(["Gamma"]);
    expect(names("path:notes/")).toEqual(["Alpha", "Beta"]);
    expect(names("tag:#fruit")).toEqual(["Alpha", "Beta"]);
    expect(names("tag:fruit/green")).toEqual(["Beta"]);
    const hit = v.search("pie")[0].matches[0];
    expect(hit.text.slice(hit.from, hit.from + hit.length)).toBe("pie");
  });
});

describe("attachments", () => {
  it("follows the attachment folder setting and numbers clashes case-insensitively", () => {
    const v = new Vault();
    v.create("notes/a.md", "");
    v.create("Photo.png", "x");
    expect(v.getAvailablePathForAttachments("photo", "png", "notes/a.md", "/")).toBe("photo 1.png");
    expect(v.getAvailablePathForAttachments("photo", "png", "notes/a.md", "./")).toBe("notes/photo.png");
    expect(v.getAvailablePathForAttachments("photo", "png", "notes/a.md", "./assets")).toBe("notes/assets/photo.png");
    expect(v.getFolderByPath("notes/assets")).not.toBeNull();
    expect(v.getAvailablePathForAttachments("photo", "png", null, "Attachments")).toBe("Attachments/photo.png");
  });

  it("indexes links inside registered non-Markdown files", () => {
    const v = new Vault();
    v.create("Target.md", "");
    v.create("plan.outline", JSON.stringify({ items: ["see [[Target]] #idea"] }));
    v.registerTextExtractor("outline", (c) => (JSON.parse(c) as { items: string[] }).items.join("\n"));
    expect(v.getBacklinks("Target.md").map((b) => b.source.path)).toEqual(["plan.outline"]);
    expect(v.getAllTags().get("idea")).toBe(1);
  });
});
