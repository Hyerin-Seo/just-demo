import { notice } from "@just-demo/ui";
import { createStore, layout, openFile, vault } from "../app/store";
import { applyHunkDecision, computeHunks, diffStats, type DiffHunk } from "./diff-model";

export type PermissionMode = "auto-stage" | "ask" | "plan";

export interface AttachedContext {
  path: string;
  name: string;
  ext: string;
  role: "target" | "reference";
}

export interface FileProposal {
  path: string;
  /** Baseline content before this proposal (protected original). */
  original: string;
  /** Proposed new content waiting for accept/reject. */
  proposed: string;
  summary: string;
  createdAt: number;
}

export interface HistoryEntry {
  id: string;
  path: string;
  title: string;
  added: number;
  removed: number;
  before: string;
  after: string;
  timestamp: number;
}

export interface ProgressStep {
  label: string;
  status: "done" | "running";
}

export interface ChatFileChangeSummary {
  path: string;
  name: string;
  added: number;
  removed: number;
  hunks: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  /** Markdown-like text supporting bold, inline code, headings, bullets, and [[path]] file links. */
  text: string;
  attachedRefs?: AttachedContext[];
  steps?: ProgressStep[];
  workedSeconds?: number;
  changes?: ChatFileChangeSummary[];
  feedback?: "up" | "down" | null;
  timestamp: number;
}

export interface DiffState {
  proposals: Record<string, FileProposal>;
  history: HistoryEntry[];
  messages: ChatMessage[];
  attachedContexts: AttachedContext[];
  autoAttachActive: boolean;
  permissionMode: PermissionMode;
  model: string;
  busy: boolean;
  showChangesOnly: boolean;
  diffViewOpenFor: Record<string, boolean>;
  diffViewMode: "inline" | "split";
}

export const AVAILABLE_MODELS = [
  "Gemini 4 Neon (Medium)",
  "Gemini 4 Pro",
  "Claude Sonnet 4.5",
];

export const diffStore = createStore<DiffState>({
  proposals: {},
  history: [],
  messages: [],
  attachedContexts: [],
  autoAttachActive: true,
  permissionMode: "auto-stage",
  model: AVAILABLE_MODELS[0],
  busy: false,
  showChangesOnly: false,
  diffViewOpenFor: {},
  diffViewMode: "inline",
});

let seq = 0;
function uid(prefix: string) {
  return `${prefix}-${Date.now()}-${++seq}`;
}

export function getModifiedPaths(state: DiffState = diffStore.get()): Set<string> {
  const out = new Set<string>();
  for (const p of Object.values(state.proposals)) {
    if (p.original !== p.proposed) out.add(p.path);
  }
  return out;
}

export function getProposal(path: string, state: DiffState = diffStore.get()): FileProposal | null {
  return state.proposals[path] ?? null;
}

export function getProposalHunks(path: string, state: DiffState = diffStore.get()): DiffHunk[] {
  const p = state.proposals[path];
  if (!p) return [];
  return computeHunks(p.original, p.proposed);
}

export function toggleShowChangesOnly() {
  diffStore.set({ showChangesOnly: !diffStore.get().showChangesOnly });
}

export function setPermissionMode(permissionMode: PermissionMode) {
  diffStore.set({ permissionMode });
}

export function setModel(model: string) {
  diffStore.set({ model });
}

export function setDiffViewMode(diffViewMode: "inline" | "split") {
  diffStore.set({ diffViewMode });
}

export function openDiffReview(path: string) {
  const cur = diffStore.get();
  if (!cur.proposals[path]) {
    openFile(path, "current");
    return;
  }
  diffStore.set({ diffViewOpenFor: { ...cur.diffViewOpenFor, [path]: true } });
  openFile(path, "current");
}

export function closeDiffReview(path: string) {
  const cur = diffStore.get();
  if (!cur.diffViewOpenFor[path]) return;
  const next = { ...cur.diffViewOpenFor };
  delete next[path];
  diffStore.set({ diffViewOpenFor: next });
}

export function toggleAutoAttachActive() {
  diffStore.set({ autoAttachActive: !diffStore.get().autoAttachActive });
}

export function attachContextPath(path: string, role: "target" | "reference" = "reference") {
  const file = vault.getFileByPath(path);
  if (!file) return;
  const cur = diffStore.get();
  if (cur.attachedContexts.some((c) => c.path === path)) return;
  const next: AttachedContext = {
    path: file.path,
    name: file.name,
    ext: file.extension.toUpperCase(),
    role,
  };
  diffStore.set({ attachedContexts: [...cur.attachedContexts, next] });
}

export function removeAttachedContext(path: string) {
  const cur = diffStore.get();
  diffStore.set({ attachedContexts: cur.attachedContexts.filter((c) => c.path !== path) });
}

export function toggleAttachedRole(path: string) {
  const cur = diffStore.get();
  diffStore.set({
    attachedContexts: cur.attachedContexts.map((c) =>
      c.path === path ? { ...c, role: c.role === "target" ? "reference" : "target" } : c,
    ),
  });
}

export function setMessageFeedback(id: string, feedback: "up" | "down") {
  const cur = diffStore.get();
  diffStore.set({
    messages: cur.messages.map((m) =>
      m.id === id ? { ...m, feedback: m.feedback === feedback ? null : feedback } : m,
    ),
  });
}

export function proposeChange(path: string, proposedText: string, summary: string) {
  const file = vault.getFileByPath(path);
  if (!file) return null;
  const cur = diffStore.get();
  const existing = cur.proposals[path];
  const original = existing ? existing.original : vault.read(file);
  if (original === proposedText) return null;

  const next: FileProposal = {
    path,
    original,
    proposed: proposedText,
    summary,
    createdAt: Date.now(),
  };
  diffStore.set({ proposals: { ...cur.proposals, [path]: next } });
  return next;
}

function finishProposal(path: string, before: string, after: string, title: string) {
  const cur = diffStore.get();
  const next = { ...cur.proposals };
  delete next[path];
  const nextDiffOpen = { ...cur.diffViewOpenFor };
  delete nextDiffOpen[path];
  const st = diffStats(before, after);
  const entry: HistoryEntry = {
    id: uid("hist"),
    path,
    title,
    added: st.added,
    removed: st.removed,
    before,
    after,
    timestamp: Date.now(),
  };
  diffStore.set({ proposals: next, diffViewOpenFor: nextDiffOpen, history: [entry, ...cur.history] });
}

export function acceptHunk(path: string, hunkId: string) {
  const cur = diffStore.get();
  const p = cur.proposals[path];
  if (!p) return;
  const res = applyHunkDecision(p.original, p.proposed, hunkId, "accept");
  if (!res.applied) return;

  const file = vault.getFileByPath(path);
  if (file) vault.modify(file, res.original);

  if (res.original === res.proposed) {
    finishProposal(path, p.original, res.original, p.summary);
    notice(`모든 변경 블록 반영 완료: ${file?.basename ?? path}`);
  } else {
    diffStore.set({
      proposals: { ...cur.proposals, [path]: { ...p, original: res.original, proposed: res.proposed } },
    });
  }
}

export function rejectHunk(path: string, hunkId: string) {
  const cur = diffStore.get();
  const p = cur.proposals[path];
  if (!p) return;
  const res = applyHunkDecision(p.original, p.proposed, hunkId, "reject");
  if (!res.applied) return;

  if (res.original === res.proposed) {
    const next = { ...cur.proposals };
    delete next[path];
    const nextDiffOpen = { ...cur.diffViewOpenFor };
    delete nextDiffOpen[path];
    diffStore.set({ proposals: next, diffViewOpenFor: nextDiffOpen });
    notice(`남은 변경안 모두 반려됨`);
  } else {
    diffStore.set({
      proposals: { ...cur.proposals, [path]: { ...p, original: res.original, proposed: res.proposed } },
    });
  }
}

export function acceptFile(path: string) {
  const cur = diffStore.get();
  const p = cur.proposals[path];
  if (!p) return;
  const file = vault.getFileByPath(path);
  if (file) vault.modify(file, p.proposed);
  finishProposal(path, p.original, p.proposed, p.summary);
  notice(`원본에 반영됨: ${file?.basename ?? path}`);
}

export function rejectFile(path: string) {
  const cur = diffStore.get();
  const p = cur.proposals[path];
  if (!p) return;
  const next = { ...cur.proposals };
  delete next[path];
  const nextDiffOpen = { ...cur.diffViewOpenFor };
  delete nextDiffOpen[path];
  diffStore.set({ proposals: next, diffViewOpenFor: nextDiffOpen });
  notice(`수정안 반려됨: ${path.split("/").pop() ?? path}`);
}

export function acceptAll() {
  const paths = Object.keys(diffStore.get().proposals);
  if (!paths.length) return;
  for (const path of paths) acceptFile(path);
}

export function rejectAll() {
  const paths = Object.keys(diffStore.get().proposals);
  if (!paths.length) return;
  diffStore.set({ proposals: {}, diffViewOpenFor: {} });
  notice(`수정안 ${paths.length}건 모두 반려됨`);
}

export function clearChat() {
  diffStore.set({ messages: [], busy: false });
}

/** Restore a document to a previous snapshot's `before` state as a staged proposal (safe, never destructive). */
export function restoreHistorySnapshot(entryId: string) {
  const entry = diffStore.get().history.find((h) => h.id === entryId);
  if (!entry) return;
  const file = vault.getFileByPath(entry.path);
  if (!file) return;
  const currentText = vault.read(file);
  if (currentText === entry.before) {
    notice("이미 해당 시점과 동일한 내용입니다.");
    return;
  }
  proposeChange(entry.path, entry.before, `이전 버전 복원 (${entry.title})`);
  openDiffReview(entry.path);
  notice(`이전 스냅샷 비교를 열었습니다. 확인 후 Accept all로 복원하세요.`);
}

function resolveTargetMarkdownPath(attached: AttachedContext[]): string | null {
  const explicitTarget = attached.find((c) => c.role === "target" && c.path.endsWith(".md"));
  if (explicitTarget && vault.getFileByPath(explicitTarget.path)) return explicitTarget.path;
  const active = layout.getActiveTab()?.view;
  if (active?.type === "markdown" && active.path && vault.getFileByPath(active.path)) {
    return active.path;
  }
  if (vault.getFileByPath("Welcome.md")) return "Welcome.md";
  const firstMd = vault.getMarkdownFiles()[0];
  return firstMd ? firstMd.path : null;
}

function buildMockProposal(original: string, prompt: string, refNames: string[]): string {
  const lines = original.replace(/\r\n/g, "\n").split("\n");
  const next = [...lines];

  const firstHeadingIdx = next.findIndex((l) => /^#{1,3}\s+/.test(l));
  const insertTopIdx = firstHeadingIdx >= 0 ? firstHeadingIdx + 1 : 0;
  const refNote = refNames.length > 0 ? ` (참고: ${refNames.join(", ")})` : "";
  next.splice(
    insertTopIdx,
    0,
    "",
    `> [!summary] AI 수정 제안`,
    `> 요청("${prompt.slice(0, 44)}")을 반영해 핵심 내용을 구조화하고 보강했습니다.${refNote}`,
  );

  const midStart = Math.min(next.length - 1, insertTopIdx + 5);
  let editedMid = false;
  for (let i = midStart; i < next.length; i++) {
    const trimmed = next[i].trim();
    if (trimmed.length > 10 && !trimmed.startsWith("#") && !trimmed.startsWith("```") && !trimmed.startsWith(">")) {
      next[i] = `${next[i]} — 독자 관점에서 근거와 맥락을 한 줄 더 선명하게 정리함`;
      editedMid = true;
      break;
    }
  }
  if (!editedMid) {
    next.push("", "## 핵심 보강 포인트", "- 초안의 논지 흐름을 유지하면서 실행 기준과 근거를 구체화했습니다.");
  }

  next.push(
    "",
    "### 검토 체크포인트 (AI 제안)",
    "- 핵심 주장이 첫 문단에서 바로 드러나는지 확인",
    refNames.length > 0
      ? `- 첨부된 참고 자료(${refNames.join(", ")})와 수치·표현 일치 여부 점검`
      : "- 추가 근거 자료 연결이 필요한 문장은 출처 칩으로 보완 예정",
  );

  return next.join("\n");
}

export function sendChatPrompt(rawPrompt: string) {
  const prompt = rawPrompt.trim();
  if (!prompt || diffStore.get().busy) return;

  const cur = diffStore.get();
  const activeTabPath = layout.getActiveTab()?.view.path ?? null;
  const activeFile = activeTabPath ? vault.getFileByPath(activeTabPath) : null;

  const refs: AttachedContext[] = [...cur.attachedContexts];
  if (cur.autoAttachActive && activeFile && !refs.some((r) => r.path === activeFile.path)) {
    refs.unshift({
      path: activeFile.path,
      name: activeFile.name,
      ext: activeFile.extension.toUpperCase(),
      role: "target",
    });
  }

  const userMsg: ChatMessage = {
    id: uid("msg"),
    role: "user",
    text: prompt,
    attachedRefs: refs,
    timestamp: Date.now(),
  };

  const targetPath = resolveTargetMarkdownPath(refs);
  const aiMsgId = uid("msg");
  const isPlanOnly = cur.permissionMode === "plan";

  const initialSteps: ProgressStep[] = isPlanOnly
    ? [
        { label: "첨부된 문서 및 컨텍스트 분석 중", status: "running" },
        { label: "수정 계획 정리 대기", status: "running" },
      ]
    : [
        { label: "대상 문서 및 컨텍스트 읽는 중", status: "running" },
        { label: "변경 블록(Hunk) 계산 중", status: "running" },
        { label: "시안(Staged Diff) 제출 대기", status: "running" },
      ];

  const pendingAiMsg: ChatMessage = {
    id: aiMsgId,
    role: "assistant",
    text: "",
    steps: initialSteps,
    timestamp: Date.now(),
  };

  diffStore.set({
    messages: [...cur.messages, userMsg, pendingAiMsg],
    busy: true,
  });

  window.setTimeout(() => {
    const latest = diffStore.get();
    if (!targetPath || !vault.getFileByPath(targetPath)) {
      diffStore.set({
        busy: false,
        messages: latest.messages.map((m) =>
          m.id === aiMsgId
            ? {
                ...m,
                steps: [{ label: "대상 문서 탐색 완료", status: "done" }],
                workedSeconds: 1,
                text: "수정안을 제안할 마크다운 문서를 찾지 못했습니다. 먼저 마크다운 노트를 하나 열거나 `@`로 파일을 첨부해주세요.",
              }
            : m,
        ),
      });
      return;
    }

    const file = vault.getFileByPath(targetPath)!;
    const refNames = refs.filter((r) => r.path !== targetPath).map((r) => r.name);

    if (isPlanOnly) {
      const planText = [
        `현재 **계획만(Plan)** 모드여서 원본 파일은 변경하지 않았습니다.`,
        "",
        `### 제안된 수정 방향 — [[${targetPath}]]`,
        `- **상단 요약 보강**: \`${prompt.slice(0, 36)}\` 요청에 맞춰 핵심 요약 콜아웃 추가`,
        `- **중간 문단 다듬기**: 논지 연결이 약한 문장의 맥락과 표현 정돈`,
        `- **하단 검토 체크포인트**: 독자 검증용 체크리스트 2항목 추가`,
        "",
        `권한 모드를 **자동 제출**로 바꾸고 다시 요청하시면 바로 Diff 시안으로 올려드립니다.`,
      ].join("\n");

      diffStore.set({
        busy: false,
        messages: latest.messages.map((m) =>
          m.id === aiMsgId
            ? {
                ...m,
                steps: [
                  { label: `${file.name} 구조 분석 완료`, status: "done" },
                  { label: "수정 계획 초안 작성 완료", status: "done" },
                ],
                workedSeconds: 1,
                text: planText,
              }
            : m,
        ),
      });
      return;
    }

    const baseText = latest.proposals[targetPath]?.original ?? vault.read(file);
    const proposedText = buildMockProposal(baseText, prompt, refNames);
    const proposal = proposeChange(targetPath, proposedText, prompt);
    const st = proposal ? diffStats(proposal.original, proposal.proposed) : { added: 0, removed: 0, hunks: 0 };

    const refLine =
      refNames.length > 0
        ? `- **참고 컨텍스트 반영**: ${refs
            .filter((r) => r.path !== targetPath)
            .map((r) => `[[${r.path}]]`)
            .join(", ")}`
        : null;

    const replyText = [
      `[[${targetPath}]] 문서에 **${st.hunks}개 변경 블록**을 시안으로 올려두었습니다. 원본은 안전하게 보호 중입니다.`,
      "",
      `### 이번에 반영한 내용`,
      `- **상단 핵심 요약 추가**: 요청 맥락을 한눈에 볼 수 있는 요약 콜아웃 삽입`,
      `- **본문 문장 보강**: 핵심 문단에 독자 관점 설명 추가`,
      `- **하단 검토 체크포인트**: 마무리 검증 항목 추가`,
      ...(refLine ? [refLine] : []),
      "",
      `아래 **Review** 버튼을 누르면 가운데 화면에서 바로 전·후 Diff를 비교하고 블록별로 채택/반려할 수 있습니다.`,
    ].join("\n");

    const afterPropose = diffStore.get();
    diffStore.set({
      busy: false,
      messages: afterPropose.messages.map((m) =>
        m.id === aiMsgId
          ? {
              ...m,
              steps: [
                { label: `${file.name} 및 컨텍스트 읽기 완료`, status: "done" },
                { label: `변경 블록 ${st.hunks}개(+${st.added} -${st.removed}) 생성`, status: "done" },
                { label: "시안(Staged Diff) 제출 완료", status: "done" },
              ],
              workedSeconds: 1,
              text: replyText,
              changes: [{ path: targetPath, name: file.name, added: st.added, removed: st.removed, hunks: st.hunks }],
            }
          : m,
      ),
    });
  }, 550);
}

