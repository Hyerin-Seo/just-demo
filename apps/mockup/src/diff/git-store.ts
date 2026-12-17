import { notice } from "@just-demo/ui";
import { createStore, openFile, vault } from "../app/store";
import {
  buildCommitResult,
  computeWorkingChanges,
  type CommitRecord,
  type GitFileStatus,
  type WorkingChange,
} from "./git-model";

const TEXT_EXTENSIONS = new Set(["md", "outline", "txt", "json", "canvas", "css", "js", "ts"]);

export interface WorkingDiffTarget {
  kind: "working" | "commit";
  path: string;
  title: string;
  before: string;
  after: string;
  status: GitFileStatus;
}

export interface GitState {
  baseline: Record<string, string>;
  stagedPaths: string[];
  commits: CommitRecord[];
  /** Incremented whenever vault text changes so subscribers recompute working changes. */
  vaultTick: number;
  /** Currently opened read-only/working diff comparison target per file path. */
  workingDiffFor: Record<string, WorkingDiffTarget>;
}

/** Snapshot all text files currently in the vault. */
export function snapshotVaultText(): Record<string, string> {
  const snap: Record<string, string> = {};
  for (const f of vault.getFiles()) {
    if (TEXT_EXTENSIONS.has(f.extension.toLowerCase())) {
      snap[f.path] = vault.read(f);
    }
  }
  return snap;
}

export const gitStore = createStore<GitState>(
  {
    baseline: snapshotVaultText(),
    stagedPaths: [],
    commits: [],
    vaultTick: 0,
    workingDiffFor: {},
  },
  "git-working-tree",
);

// If persisted baseline was empty (e.g. fresh vault), seed it from current vault.
if (Object.keys(gitStore.get().baseline).length === 0) {
  gitStore.set({ baseline: snapshotVaultText() });
}

// Track every real vault create/modify/delete/rename in real time!
vault.subscribe(() => {
  const cur = gitStore.get();
  // Clean up staged paths that no longer differ
  const currentSnap = snapshotVaultText();
  const changes = computeWorkingChanges(cur.baseline, currentSnap, new Set(cur.stagedPaths));
  const changedSet = new Set(changes.map((c) => c.path));
  const nextStaged = cur.stagedPaths.filter((p) => changedSet.has(p));

  // Keep any open working diff synced with live edits
  let nextWorkingDiff = cur.workingDiffFor;
  let diffTouched = false;
  for (const [p, target] of Object.entries(cur.workingDiffFor)) {
    if (target.kind !== "working") continue;
    const match = changes.find((c) => c.path === p);
    if (!match) {
      if (!diffTouched) {
        nextWorkingDiff = { ...cur.workingDiffFor };
        diffTouched = true;
      }
      delete nextWorkingDiff[p];
    } else if (match.currentContent !== target.after || match.baselineContent !== target.before) {
      if (!diffTouched) {
        nextWorkingDiff = { ...cur.workingDiffFor };
        diffTouched = true;
      }
      nextWorkingDiff[p] = {
        ...target,
        before: match.baselineContent,
        after: match.currentContent,
        status: match.status,
      };
    }
  }

  gitStore.set({
    vaultTick: cur.vaultTick + 1,
    stagedPaths: nextStaged,
    workingDiffFor: nextWorkingDiff,
  });
});

export function getWorkingChanges(state: GitState = gitStore.get()): WorkingChange[] {
  const current = snapshotVaultText();
  return computeWorkingChanges(state.baseline, current, new Set(state.stagedPaths));
}

export function getStatusMap(
  state: GitState = gitStore.get(),
  aiProposalPaths?: ReadonlySet<string>,
): Map<string, GitFileStatus> {
  const map = new Map<string, GitFileStatus>();
  for (const c of getWorkingChanges(state)) {
    map.set(c.path, c.status);
  }
  if (aiProposalPaths) {
    for (const p of aiProposalPaths) {
      if (!map.has(p)) map.set(p, "M");
    }
  }
  return map;
}

export function stageFile(path: string) {
  const cur = gitStore.get();
  if (cur.stagedPaths.includes(path)) return;
  gitStore.set({ stagedPaths: [...cur.stagedPaths, path] });
}

export function unstageFile(path: string) {
  const cur = gitStore.get();
  gitStore.set({ stagedPaths: cur.stagedPaths.filter((p) => p !== path) });
}

export function stageAll() {
  const changes = getWorkingChanges();
  gitStore.set({ stagedPaths: changes.map((c) => c.path) });
}

export function unstageAll() {
  gitStore.set({ stagedPaths: [] });
}

/** Discard working tree changes for a single file (restore M, delete U, recreate D). */
export function discardFile(path: string) {
  const changes = getWorkingChanges();
  const target = changes.find((c) => c.path === path);
  if (!target) return;

  if (target.status === "M") {
    const f = vault.getFileByPath(path);
    if (f) vault.modify(f, target.baselineContent);
    notice(`변경 취소됨 (원본 복원): ${f?.name ?? path}`);
  } else if (target.status === "U") {
    const f = vault.getFileByPath(path);
    if (f) vault.delete(f);
    notice(`새 파일 삭제됨: ${path.split("/").pop() ?? path}`);
  } else if (target.status === "D") {
    vault.create(path, target.baselineContent);
    notice(`삭제된 파일 복원됨: ${path.split("/").pop() ?? path}`);
  }

  unstageFile(path);
  closeWorkingDiff(path);
}

export function commitChanges(message: string) {
  const cur = gitStore.get();
  const current = snapshotVaultText();
  const res = buildCommitResult(cur.baseline, current, new Set(cur.stagedPaths), message);
  if (!res.commit) {
    notice("커밋할 변경 사항이 없습니다.");
    return null;
  }

  gitStore.set({
    baseline: res.nextBaseline,
    stagedPaths: res.nextStaged,
    commits: [res.commit, ...cur.commits],
    workingDiffFor: {},
  });
  notice(`커밋 완료 (${res.commit.hash}): ${res.commit.message}`);
  return res.commit;
}

export function generateCommitMessage(): string {
  const changes = getWorkingChanges();
  if (changes.length === 0) return "";
  const staged = changes.filter((c) => c.staged);
  const target = staged.length > 0 ? staged : changes;
  const counts = { M: 0, U: 0, D: 0 };
  for (const c of target) counts[c.status]++;
  const parts: string[] = [];
  if (counts.M) parts.push(`수정 ${counts.M}`);
  if (counts.U) parts.push(`추가 ${counts.U}`);
  if (counts.D) parts.push(`삭제 ${counts.D}`);
  const first = target[0].path.split("/").pop() ?? target[0].path;
  return target.length === 1 ? `${first} (${parts.join(", ")})` : `${first} 외 ${target.length - 1}건 (${parts.join(", ")})`;
}

export function openWorkingDiff(change: WorkingChange) {
  const cur = gitStore.get();
  const fileName = change.path.split("/").pop() ?? change.path;
  const target: WorkingDiffTarget = {
    kind: "working",
    path: change.path,
    title: `${fileName} (Working Tree)`,
    before: change.baselineContent,
    after: change.currentContent,
    status: change.status,
  };
  gitStore.set({ workingDiffFor: { ...cur.workingDiffFor, [change.path]: target } });
  if (vault.getFileByPath(change.path)) {
    openFile(change.path, "current");
  }
}

export function openCommitFileDiff(commit: CommitRecord, fileSnap: CommitRecord["files"][number]) {
  const cur = gitStore.get();
  const fileName = fileSnap.path.split("/").pop() ?? fileSnap.path;
  const target: WorkingDiffTarget = {
    kind: "commit",
    path: fileSnap.path,
    title: `${fileName} (${commit.hash} · ${commit.message})`,
    before: fileSnap.before,
    after: fileSnap.after,
    status: fileSnap.status,
  };
  gitStore.set({ workingDiffFor: { ...cur.workingDiffFor, [fileSnap.path]: target } });
  if (vault.getFileByPath(fileSnap.path)) {
    openFile(fileSnap.path, "current");
  }
}

export function closeWorkingDiff(path: string) {
  const cur = gitStore.get();
  if (!cur.workingDiffFor[path]) return;
  const next = { ...cur.workingDiffFor };
  delete next[path];
  gitStore.set({ workingDiffFor: next });
}
