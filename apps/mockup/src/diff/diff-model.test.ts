import { describe, expect, it } from "vitest";
import { applyHunkDecision, computeHunks, diffStats } from "./diff-model";

describe("diff-model", () => {
  it("returns no hunks when texts are identical", () => {
    expect(computeHunks("a\nb\nc", "a\nb\nc")).toEqual([]);
  });

  it("groups contiguous edits into separate hunks", () => {
    const orig = ["line 1", "line 2", "line 3", "line 4", "line 5"].join("\n");
    const prop = ["line 1", "line 2 edited", "line 3", "line 4", "line 5 edited", "line 6"].join("\n");
    const hunks = computeHunks(orig, prop);
    expect(hunks).toHaveLength(2);
    expect(hunks[0].removedLines).toEqual(["line 2"]);
    expect(hunks[0].addedLines).toEqual(["line 2 edited"]);
    expect(hunks[1].removedLines).toEqual(["line 5"]);
    expect(hunks[1].addedLines).toEqual(["line 5 edited", "line 6"]);
    expect(diffStats(orig, prop)).toEqual({ added: 3, removed: 2, hunks: 2 });
  });

  it("accepts a single hunk without touching other pending hunks", () => {
    const orig = ["a", "b", "c", "d"].join("\n");
    const prop = ["a", "B", "c", "D"].join("\n");
    const [first] = computeHunks(orig, prop);
    const res = applyHunkDecision(orig, prop, first.id, "accept");
    expect(res.applied).toBe(true);
    expect(res.original).toBe(["a", "B", "c", "d"].join("\n"));
    expect(computeHunks(res.original, res.proposed)).toHaveLength(1);
  });

  it("rejects a single hunk and reverts only that hunk in proposed", () => {
    const orig = ["a", "b", "c", "d"].join("\n");
    const prop = ["a", "B", "c", "D"].join("\n");
    const [first] = computeHunks(orig, prop);
    const res = applyHunkDecision(orig, prop, first.id, "reject");
    expect(res.applied).toBe(true);
    expect(res.proposed).toBe(["a", "b", "c", "D"].join("\n"));
    expect(computeHunks(res.original, res.proposed)).toHaveLength(1);
  });
});

