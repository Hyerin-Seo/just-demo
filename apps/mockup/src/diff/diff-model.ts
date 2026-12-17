export interface DiffHunk {
  id: string;
  /** 0-based start line in original (inclusive). */
  origStart: number;
  /** 0-based end line in original (exclusive). */
  origEnd: number;
  /** 0-based start line in proposed (inclusive). */
  propStart: number;
  /** 0-based end line in proposed (exclusive). */
  propEnd: number;
  removedLines: string[];
  addedLines: string[];
}

export interface DiffStats {
  added: number;
  removed: number;
  hunks: number;
}

type Op = { kind: "eq" | "del" | "add"; origIdx: number; propIdx: number; text: string };

function diffLines(orig: string[], prop: string[]): Op[] {
  const n = orig.length;
  const m = prop.length;

  let prefix = 0;
  while (prefix < n && prefix < m && orig[prefix] === prop[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && orig[n - 1 - suffix] === prop[m - 1 - suffix]) suffix++;

  const a = orig.slice(prefix, n - suffix);
  const b = prop.slice(prefix, m - suffix);
  const an = a.length;
  const bm = b.length;

  const ops: Op[] = [];
  for (let i = 0; i < prefix; i++) ops.push({ kind: "eq", origIdx: i, propIdx: i, text: orig[i] });

  if (an === 0) {
    for (let j = 0; j < bm; j++) ops.push({ kind: "add", origIdx: prefix, propIdx: prefix + j, text: b[j] });
  } else if (bm === 0) {
    for (let i = 0; i < an; i++) ops.push({ kind: "del", origIdx: prefix + i, propIdx: prefix, text: a[i] });
  } else {
    const stride = bm + 1;
    const dp = new Int32Array((an + 1) * stride);
    for (let i = an - 1; i >= 0; i--) {
      const row = i * stride;
      const nextRow = (i + 1) * stride;
      for (let j = bm - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[row + j] = dp[nextRow + j + 1] + 1;
        } else {
          const down = dp[nextRow + j];
          const right = dp[row + j + 1];
          dp[row + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < an && j < bm) {
      if (a[i] === b[j]) {
        ops.push({ kind: "eq", origIdx: prefix + i, propIdx: prefix + j, text: a[i] });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
        ops.push({ kind: "del", origIdx: prefix + i, propIdx: prefix + j, text: a[i] });
        i++;
      } else {
        ops.push({ kind: "add", origIdx: prefix + i, propIdx: prefix + j, text: b[j] });
        j++;
      }
    }
    while (i < an) {
      ops.push({ kind: "del", origIdx: prefix + i, propIdx: prefix + j, text: a[i] });
      i++;
    }
    while (j < bm) {
      ops.push({ kind: "add", origIdx: prefix + i, propIdx: prefix + j, text: b[j] });
      j++;
    }
  }

  for (let k = 0; k < suffix; k++) {
    const oi = n - suffix + k;
    const pi = m - suffix + k;
    ops.push({ kind: "eq", origIdx: oi, propIdx: pi, text: orig[oi] });
  }

  return ops;
}

export function splitLines(text: string): string[] {
  if (text === "") return [];
  return text.replace(/\r\n/g, "\n").split("\n");
}

export function computeHunks(original: string, proposed: string): DiffHunk[] {
  if (original === proposed) return [];
  const origLines = splitLines(original);
  const propLines = splitLines(proposed);
  const ops = diffLines(origLines, propLines);

  const hunks: DiffHunk[] = [];
  let idx = 0;
  let hunkSeq = 0;

  while (idx < ops.length) {
    if (ops[idx].kind === "eq") {
      idx++;
      continue;
    }

    const removedLines: string[] = [];
    const addedLines: string[] = [];
    let origStart = ops[idx].origIdx;
    let origEnd = origStart;
    let propStart = ops[idx].propIdx;
    let propEnd = propStart;
    let hasOrig = false;
    let hasProp = false;

    while (idx < ops.length && ops[idx].kind !== "eq") {
      const op = ops[idx];
      if (op.kind === "del") {
        if (!hasOrig) {
          origStart = op.origIdx;
          hasOrig = true;
        }
        origEnd = op.origIdx + 1;
        removedLines.push(op.text);
      } else {
        if (!hasProp) {
          propStart = op.propIdx;
          hasProp = true;
        }
        propEnd = op.propIdx + 1;
        addedLines.push(op.text);
      }
      idx++;
    }

    if (!hasOrig) origEnd = origStart;
    if (!hasProp) propEnd = propStart;

    hunks.push({
      id: `hunk-${hunkSeq++}-${origStart}-${propStart}`,
      origStart,
      origEnd,
      propStart,
      propEnd,
      removedLines,
      addedLines,
    });
  }

  return hunks;
}

export function diffStats(original: string, proposed: string): DiffStats {
  const hunks = computeHunks(original, proposed);
  let added = 0;
  let removed = 0;
  for (const h of hunks) {
    added += h.addedLines.length;
    removed += h.removedLines.length;
  }
  return { added, removed, hunks: hunks.length };
}

export function applyHunkDecision(
  original: string,
  proposed: string,
  hunkId: string,
  decision: "accept" | "reject",
): { original: string; proposed: string; applied: boolean } {
  const hunks = computeHunks(original, proposed);
  const hunk = hunks.find((h) => h.id === hunkId);
  if (!hunk) return { original, proposed, applied: false };

  const origLines = splitLines(original);
  const propLines = splitLines(proposed);

  if (decision === "accept") {
    const nextOrig = [...origLines.slice(0, hunk.origStart), ...hunk.addedLines, ...origLines.slice(hunk.origEnd)];
    return { original: nextOrig.join("\n"), proposed, applied: true };
  }

  const nextProp = [...propLines.slice(0, hunk.propStart), ...hunk.removedLines, ...propLines.slice(hunk.propEnd)];
  return { original, proposed: nextProp.join("\n"), applied: true };
}

