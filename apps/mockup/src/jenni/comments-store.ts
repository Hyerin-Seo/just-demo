import { createStore } from "../app/store";

export type CommentAuthorRole = "user" | "research" | "reference" | "resource";

export interface CommentEvidenceItem {
  label: string;
  excerpt: string;
  sourceType: "research" | "reference" | "resource";
}

export interface CommentReply {
  id: string;
  author: string;
  authorRole?: CommentAuthorRole;
  body: string;
  evidence?: CommentEvidenceItem[];
  createdAt: number;
  reactions?: string[];
}

export interface CommentThread {
  id: string;
  pinNumber?: number;
  pagePath: string;
  targetKind: "block" | "selection" | "node" | "page";
  /** 1-based line range in Markdown documents */
  lineFrom?: number;
  lineTo?: number;
  /** Character offsets for inline Notion-style selection highlight */
  from?: number;
  to?: number;
  /** Outliner node id for `.outline` / `Scaffold` node comments */
  nodeId?: string;
  /** Quoted text of the block / selection / node */
  quote?: string;
  resolved: boolean;
  replies: CommentReply[];
}

export interface AnchorRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
}

export interface PendingCommentDraft {
  pagePath: string;
  targetKind: "block" | "selection" | "node" | "page";
  lineFrom?: number;
  lineTo?: number;
  from?: number;
  to?: number;
  nodeId?: string;
  quote?: string;
  rect: AnchorRect;
}

export interface ActiveThreadPopover {
  threadId: string;
  rect: AnchorRect;
}

export interface ManagerWorkState {
  role: CommentAuthorRole;
  author: string;
  step: string;
}

export interface CommentsState {
  threads: CommentThread[];
  draft: PendingCommentDraft | null;
  activePopover: ActiveThreadPopover | null;
  /** Currently selected/focused thread (highlights its text/block in warm yellow) */
  selectedThreadId: string | null;
  /** Thread opened in the full Focused Thread Modal (↗) */
  focusedThreadId: string | null;
  /** Live AI manager working status per thread */
  workingByThread: Record<string, ManagerWorkState>;
}

const STORAGE_KEY = "just-demo:comments:v3";
const DEMO_DOC_PATH = "시대별 서양 미술 작품을 통한 서양 문화와 역사의 분석.md";

function createInitialSeedThreads(): CommentThread[] {
  const now = Date.now();
  const min = 60 * 1000;
  return [
    {
      id: "cmt-seed-1",
      pinNumber: 1,
      pagePath: DEMO_DOC_PATH,
      targetKind: "selection",
      lineFrom: 3,
      lineTo: 3,
      quote: "변화가 서양 사회의 형성과 변동을 어떻게 반영하는지 살펴보고자 한다.",
      resolved: false,
      replies: [
        {
          id: "rep-seed-1a",
          author: "리서치 매니저",
          authorRole: "research",
          createdAt: now - 18 * min,
          body: "배재한(2015)과 Gorin 외(2025, p 3) 두 편을 교차 확인해 미술 양식을 '사회 변동의 시각적 기록'으로 설정하는 근거를 확보했습니다.",
          evidence: [
            {
              label: "배재한(2015) + Gorin 외(2025) 교차 검증 완료",
              excerpt: "양식 변천↔사회 구조 + 동시대 해석 프레임 연결",
              sourceType: "research",
            },
          ],
          reactions: [],
        },
        {
          id: "rep-seed-1b",
          author: "레퍼런스 매니저",
          authorRole: "reference",
          createdAt: now - 14 * min,
          body: "두 자료의 논리를 조합해 서론 핵심 문장을 도출했고, APA 7th 인용 표기를 문두에 맞춰 배치했습니다.",
          reactions: [],
        },
        {
          id: "rep-seed-1c",
          author: "리소스 매니저",
          authorRole: "resource",
          createdAt: now - 9 * min,
          body: "볼트의 '문헌 참고 자료 모음.zip' 요약 노트와 충돌 없는지 대조하고 다음 문장과 자연스럽게 연결해 두었습니다.",
          evidence: [
            {
              label: "문헌 참고 자료 모음.zip 대조 및 보조 자료 분리",
              excerpt: "직접 인용 가능 학술 논문 6편 분류 완료",
              sourceType: "resource",
            },
          ],
          reactions: [],
        },
      ],
    },
    {
      id: "cmt-seed-2",
      pinNumber: 2,
      pagePath: DEMO_DOC_PATH,
      targetKind: "selection",
      lineFrom: 5,
      lineTo: 5,
      quote: "본문에서 직접 인용하는 자료는 학술 논문과 연구 보고서로 한정하였다.",
      resolved: false,
      replies: [
        {
          id: "rep-seed-2a",
          author: "리소스 매니저",
          authorRole: "resource",
          createdAt: now - 12 * min,
          body: "볼트 내 비공식 스크랩이 본문 인용에 섞이지 않도록 직접 인용 범위 한정 문장을 넣었습니다.",
          reactions: [],
        },
        {
          id: "rep-seed-2b",
          author: "레퍼런스 매니저",
          authorRole: "reference",
          createdAt: now - 7 * min,
          body: "References 후보 6편(Cooper 2025, Stamos 2024, Gaimster 2012 등) 모두 동료 심사 기준 충족을 확인했습니다.",
          evidence: [
            {
              label: "KCI · SSCI · 단행본 6편 통과 (비학술 3건 제외)",
              excerpt: "APA 7th 출처 품질 검증 완료",
              sourceType: "reference",
            },
          ],
          reactions: [],
        },
      ],
    },
    {
      id: "cmt-seed-3",
      pinNumber: 3,
      pagePath: DEMO_DOC_PATH,
      targetKind: "block",
      lineFrom: 7,
      lineTo: 7,
      quote: "## 문헌 검토",
      resolved: false,
      replies: [
        {
          id: "rep-seed-3a",
          author: "리서치 매니저",
          authorRole: "research",
          createdAt: now - 5 * min,
          body: "고전 이론(Burke 2001 · Baxandall 1972)과 최신 연구(Liu & Chen 2025)를 시대순으로 묶어 두어 바로 이어쓰기할 수 있습니다.",
          reactions: [],
        },
      ],
    },
  ];
}

function loadThreads(): CommentThread[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = createInitialSeedThreads();
      saveThreads(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : createInitialSeedThreads();
  } catch {
    return createInitialSeedThreads();
  }
}

function saveThreads(threads: CommentThread[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(threads));
  } catch {
    /* ignore storage quota errors */
  }
}

export const commentsStore = createStore<CommentsState>({
  threads: loadThreads(),
  draft: null,
  activePopover: null,
  selectedThreadId: null,
  focusedThreadId: null,
  workingByThread: {},
});

const workingTimers = new Map<string, number[]>();

function clearWorkTimers(threadId: string) {
  const ids = workingTimers.get(threadId);
  if (ids) {
    for (const id of ids) window.clearTimeout(id);
    workingTimers.delete(threadId);
  }
}

export function cancelManagerWork(threadId: string) {
  clearWorkTimers(threadId);
  const cur = { ...commentsStore.get().workingByThread };
  delete cur[threadId];
  commentsStore.set({ workingByThread: cur });
}

export function openFocusedThread(threadId: string) {
  commentsStore.set({
    focusedThreadId: threadId,
    selectedThreadId: threadId,
    activePopover: null,
    draft: null,
  });
}

export function closeFocusedThread() {
  commentsStore.set({ focusedThreadId: null });
}

function setThreads(next: CommentThread[]) {
  saveThreads(next);
  commentsStore.set({ threads: next });
}

export function selectCommentThread(threadId: string | null) {
  commentsStore.set({ selectedThreadId: threadId });
}

export function openNewCommentPopover(draft: PendingCommentDraft) {
  commentsStore.set({ draft, activePopover: null, selectedThreadId: null });
}

export function openThreadPopover(threadId: string, rect: AnchorRect) {
  commentsStore.set({ draft: null, activePopover: { threadId, rect }, selectedThreadId: threadId });
}

export function closeCommentPopover() {
  commentsStore.set({ draft: null, activePopover: null });
}

export function createCommentThread(
  target: Omit<CommentThread, "id" | "resolved" | "replies" | "pinNumber">,
  body: string,
): CommentThread | null {
  const trimmed = body.trim();
  if (!trimmed) return null;
  const cur = commentsStore.get().threads;
  const maxPin = cur.reduce((m, t) => Math.max(m, t.pinNumber ?? 0), 0);
  const thread: CommentThread = {
    ...target,
    id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    pinNumber: maxPin + 1,
    resolved: false,
    replies: [
      {
        id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        author: "You",
        authorRole: "user",
        body: trimmed,
        createdAt: Date.now(),
        reactions: [],
      },
    ],
  };
  setThreads([thread, ...cur]);
  commentsStore.set({ selectedThreadId: thread.id });
  if (/@(리서치|레퍼런스|리소스|Jenni|AI)/i.test(trimmed)) {
    triggerManagerReply(thread.id, trimmed);
  }
  return thread;
}

function detectMentionedManager(body: string): { author: string; role: CommentAuthorRole; steps: [string, string]; actionLabel: string } {
  if (/리서치|research/i.test(body)) {
    return {
      author: "리서치 매니저",
      role: "research",
      steps: ["학술·웹 최신 근거 탐색 중...", "핵심 문헌 교차 대조 중..."],
      actionLabel: "관련 최신 선행연구 2편 교차 확인 완료",
    };
  }
  if (/리소스|resource|볼트/i.test(body)) {
    return {
      author: "리소스 매니저",
      role: "resource",
      steps: ["볼트 자료·노트 검색 중...", "본문 문맥과 보조 자료 매핑 중..."],
      actionLabel: "볼트 내 관련 노트 2건 연결 완료",
    };
  }
  return {
    author: "레퍼런스 매니저",
    role: "reference",
    steps: ["참고문헌 원문 및 인용 대조 중...", "논리 조합 검증 중..."],
    actionLabel: "인용 형식(APA 7th) 및 근거 논리 검증 완료",
  };
}

function triggerManagerReply(threadId: string, userText: string) {
  clearWorkTimers(threadId);
  const mgr = detectMentionedManager(userText);
  const cleanAsk = userText.replace(/@(리서치|레퍼런스|리소스)\s*매니저\s*/g, "").trim();

  commentsStore.set({
    workingByThread: {
      ...commentsStore.get().workingByThread,
      [threadId]: { role: mgr.role, author: mgr.author, step: mgr.steps[0] },
    },
  });

  const t1 = window.setTimeout(() => {
    if (!commentsStore.get().workingByThread[threadId]) return;
    commentsStore.set({
      workingByThread: {
        ...commentsStore.get().workingByThread,
        [threadId]: { role: mgr.role, author: mgr.author, step: mgr.steps[1] },
      },
    });
  }, 950);

  const t2 = window.setTimeout(() => {
    clearWorkTimers(threadId);
    const nextWorking = { ...commentsStore.get().workingByThread };
    delete nextWorking[threadId];
    const aiReply: CommentReply = {
      id: `rep-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      author: mgr.author,
      authorRole: mgr.role,
      createdAt: Date.now(),
      body: cleanAsk
        ? `"${cleanAsk.slice(0, 44)}" 요청을 반영해 근거와 논리 연결을 다시 정리했습니다. 원하시면 본문 문장에도 바로 반영해 드릴 수 있습니다.`
        : "호출하신 문장의 근거 출처와 논리 연결을 재검토했습니다. 추가로 교체하거나 보강할 자료가 있으면 말씀해 주세요.",
      evidence: [
        {
          label: mgr.actionLabel,
          excerpt: "자동 근거·논리 검토 결과",
          sourceType: mgr.role === "user" ? "reference" : mgr.role,
        },
      ],
      reactions: [],
    };
    const updated = commentsStore.get().threads.map((t) =>
      t.id === threadId ? { ...t, replies: [...t.replies, aiReply] } : t,
    );
    saveThreads(updated);
    commentsStore.set({ threads: updated, workingByThread: nextWorking });
  }, 1950);

  workingTimers.set(threadId, [t1, t2]);
}

export function addCommentReply(threadId: string, body: string, sendToAi = false) {
  const trimmed = body.trim();
  if (!trimmed) return;
  const reply: CommentReply = {
    id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    author: "You",
    authorRole: "user",
    body: trimmed,
    createdAt: Date.now(),
    reactions: [],
  };
  const next = commentsStore.get().threads.map((t) =>
    t.id === threadId ? { ...t, replies: [...t.replies, reply] } : t,
  );
  setThreads(next);

  const shouldAiReply =
    sendToAi || /@(리서치|레퍼런스|리소스|Jenni|AI)/i.test(trimmed);

  if (shouldAiReply) {
    triggerManagerReply(threadId, trimmed);
  }
}

export function toggleResolveThread(threadId: string) {
  const next = commentsStore.get().threads.map((t) =>
    t.id === threadId ? { ...t, resolved: !t.resolved } : t,
  );
  setThreads(next);
  const cur = commentsStore.get().activePopover;
  const updated = next.find((t) => t.id === threadId);
  if (updated?.resolved) {
    if (cur?.threadId === threadId) commentsStore.set({ activePopover: null });
    if (commentsStore.get().selectedThreadId === threadId) commentsStore.set({ selectedThreadId: null });
  }
}

export function deleteCommentThread(threadId: string) {
  const next = commentsStore.get().threads.filter((t) => t.id !== threadId);
  setThreads(next);
  if (commentsStore.get().activePopover?.threadId === threadId) {
    commentsStore.set({ activePopover: null });
  }
  if (commentsStore.get().selectedThreadId === threadId) {
    commentsStore.set({ selectedThreadId: null });
  }
  if (commentsStore.get().focusedThreadId === threadId) {
    commentsStore.set({ focusedThreadId: null });
  }
  cancelManagerWork(threadId);
}

export function toggleCommentReaction(threadId: string, replyId: string, emoji: string) {
  const next = commentsStore.get().threads.map((t) => {
    if (t.id !== threadId) return t;
    return {
      ...t,
      replies: t.replies.map((r) => {
        if (r.id !== replyId) return r;
        const cur = r.reactions ?? [];
        const has = cur.includes(emoji);
        return { ...r, reactions: has ? cur.filter((e) => e !== emoji) : [...cur, emoji] };
      }),
    };
  });
  setThreads(next);
}

export function formatRelativeTime(ts: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 45) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}
