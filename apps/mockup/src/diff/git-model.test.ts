import { describe, expect, it } from "vitest";
import { buildCommitResult, computeWorkingChanges } from "./git-model";

describe("git-model", () => {
  it("detects M, U, and D statuses against HEAD baseline", () => {
    const base = { "a.md": "hello", "b.md": "keep", "c.md": "gone" };
    const curr = { "a.md": "hello world", "b.md": "keep", "d.md": "new file" };
    const changes = computeWorkingChanges(base, curr, new Set(["a.md"]));

    expect(changes.map((c) => [c.path, c.status, c.staged])).toEqual([
      ["a.md", "M", true],
      ["c.md", "D", false],
      ["d.md", "U", false],
    ]);
  });

  it("commits only staged files when some are staged, leaving unstaged changes intact", () => {
    const base = { "a.md": "v1", "b.md": "v1" };
    const curr = { "a.md": "v2", "b.md": "v2" };
    const res = buildCommitResult(base, curr, new Set(["a.md"]), "update a", 1000);

    expect(res.commit).not.toBeNull();
    expect(res.commit!.files).toHaveLength(1);
    expect(res.commit!.files[0].path).toBe("a.md");
    expect(res.nextBaseline).toEqual({ "a.md": "v2", "b.md": "v1" });
    expect(res.nextStaged).toEqual([]);
  });

  it("commits all working changes when nothing is staged and removes deleted files from baseline", () => {
    const base = { "old.md": "bye" };
    const curr = { "new.md": "hi" };
    const res = buildCommitResult(base, curr, new Set(), "", 2000);

    expect(res.commit).not.toBeNull();
    expect(res.commit!.files.map((f) => [f.path, f.status])).toEqual([
      ["new.md", "U"],
      ["old.md", "D"],
    ]);
    expect(res.nextBaseline).toEqual({ "new.md": "hi" });
  });
});
