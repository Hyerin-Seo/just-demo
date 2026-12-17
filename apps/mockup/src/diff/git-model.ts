export type GitFileStatus = "M" | "U" | "D";

export interface WorkingChange {
  path: string;
  status: GitFileStatus;
  staged: boolean;
  baselineContent: string;
  currentContent: string;
}

export interface CommitFileSnapshot {
  path: string;
  status: GitFileStatus;
  before: string;
  after: string;
}

export interface CommitRecord {
  id: string;
  hash: string;
  message: string;
  timestamp: number;
  files: CommitFileSnapshot[];
}

/**
 * Pure working-tree diff between HEAD baseline snapshot and current vault text files.
 * - Present in current, absent in baseline -> "U" (Untracked / new file)
 * - Present in both, content differs       -> "M" (Modified)
 * - Present in baseline, absent in current -> "D" (Deleted)
 */
export function computeWorkingChanges(
  baseline: Record<string, string>,
  current: Record<string, string>,
  stagedPaths: ReadonlySet<string>,
): WorkingChange[] {
  const allPaths = new Set<string>([...Object.keys(baseline), ...Object.keys(current)]);
  const changes: WorkingChange[] = [];

  for (const path of Array.from(allPaths).sort()) {
    const inBase = Object.prototype.hasOwnProperty.call(baseline, path);
    const inCurr = Object.prototype.hasOwnProperty.call(current, path);

    if (!inBase && inCurr) {
      changes.push({
        path,
        status: "U",
        staged: stagedPaths.has(path),
        baselineContent: "",
        currentContent: current[path],
      });
    } else if (inBase && !inCurr) {
      changes.push({
        path,
        status: "D",
        staged: stagedPaths.has(path),
        baselineContent: baseline[path],
        currentContent: "",
      });
    } else if (inBase && inCurr && baseline[path] !== current[path]) {
      changes.push({
        path,
        status: "M",
        staged: stagedPaths.has(path),
        baselineContent: baseline[path],
        currentContent: current[path],
      });
    }
  }

  return changes;
}

/**
 * Apply a commit to baseline for the selected paths (staged paths, or all changed paths if none staged).
 * Returns the updated baseline, remaining staged paths, and the new CommitRecord.
 */
export function buildCommitResult(
  baseline: Record<string, string>,
  current: Record<string, string>,
  stagedPaths: ReadonlySet<string>,
  message: string,
  now = Date.now(),
): {
  nextBaseline: Record<string, string>;
  nextStaged: string[];
  commit: CommitRecord | null;
} {
  const allChanges = computeWorkingChanges(baseline, current, stagedPaths);
  if (allChanges.length === 0) {
    return { nextBaseline: { ...baseline }, nextStaged: [], commit: null };
  }

  const stagedChanges = allChanges.filter((c) => c.staged);
  const toCommit = stagedChanges.length > 0 ? stagedChanges : allChanges;
  const committedSet = new Set(toCommit.map((c) => c.path));

  const nextBaseline: Record<string, string> = { ...baseline };
  const files: CommitFileSnapshot[] = [];

  for (const c of toCommit) {
    files.push({
      path: c.path,
      status: c.status,
      before: c.baselineContent,
      after: c.currentContent,
    });
    if (c.status === "D") {
      delete nextBaseline[c.path];
    } else {
      nextBaseline[c.path] = c.currentContent;
    }
  }

  const nextStaged = Array.from(stagedPaths).filter((p) => !committedSet.has(p));
  const hash = Math.abs((now * 2654435761) | 0)
    .toString(16)
    .padStart(7, "0")
    .slice(0, 7);

  const trimmed = message.trim() || `${files.length}개 파일 변경 저장`;
  return {
    nextBaseline,
    nextStaged,
    commit: {
      id: `commit-${now}-${hash}`,
      hash,
      message: trimmed,
      timestamp: now,
      files,
    },
  };
}
