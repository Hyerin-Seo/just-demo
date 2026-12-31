import { createStore, vault } from "../app/store";
import { createVibeDocsSeedThreads } from "./vibe-docs-report";
import { createParisSeedThreads } from "./paris-travel-seed";
import { createOutlineTestSeedThreads } from "./citation-test-seed";

export type CommentAuthorRole = "user" | "research" | "reference" | "resource";

export interface CommentEvidenceItem {
  label: string;
  excerpt: string;
  sourceType: "research" | "reference" | "resource";
  kindLabel?: string;
  author?: string;
  year?: string;
  citationText?: string;
  /** Vault file path (e.g. `3. 자료/레퍼런스 논문.pdf`) opened in the center workspace on click */
  vaultPath?: string;
}

export interface CommentReply {
  id: string;
  author: string;
  authorRole?: CommentAuthorRole;
  body: string;
  /** Context sources attached when this prompt/reply was sent */
  attachedSources?: string[];
  /** Optional candidate sentence generated that can be adopted into the document */
  draftText?: string;
  /** Strictly ONE reply per thread is currently adopted (ON/OFF) */
  adopted?: boolean;
  /** Remembers whether this reply was ever adopted (for history dot rail) */
  wasAdopted?: boolean;
  evidence?: CommentEvidenceItem[];
  /** Up to 5 attached images/GIFs (Figma comment spec) */
  images?: string[];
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
  /** Jenni-style section/sentence prompt memo (editable bullet list) */
  memo?: string;
  /** Selected context source labels for this thread's memo */
  contextSources?: string[];
  /** True when created as an inline blank-line slot memo */
  isSlotMemo?: boolean;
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

const STORAGE_KEY = "just-demo:comments:v8";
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
      memo: `- 시대별 서양 미술 작품을 문화사 분석의 자료로 설정
- 미술 양식 변화와 사회·역사적 맥락의 연관성 제시
- 기존 시도되었던 연구 사례 제시
- 연구 범위와 분석 관점 명료화`,
      contextSources: [
        "배재한 (2015) · 서양 미술 양식의 변천",
        "르네상스~인상주의 도판 비교.png",
        "EBS 서양미술사 다큐 — 시대의 눈",
      ],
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
              label: "서양 미술 양식의 변천과 사회 구조의 상호작용 연구",
              excerpt: "미술 양식 변천을 당대 사회 구조·종교·정치 변동의 시각적 기록으로 설정하는 핵심 논지 및 Gorin 외(2025, p 3) 교차 검증 완료.",
              sourceType: "research",
              kindLabel: "학술 논문 · PDF",
              author: "배재한 · 한국미술사학보",
              year: "2015",
              citationText: "(배재한, 2015)",
              vaultPath: "3. 자료/레퍼런스 논문.pdf",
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
          draftText: "변화가 서양 사회의 역사와 문화를 어떻게 보여주는지 알아보고자 한다.",
          adopted: false,
          evidence: [
            {
              label: "문헌 참고 자료 모음 · 직접 인용 학술 논문 6편 분류",
              excerpt: "볼트 내 비공식 스크랩을 보조 자료로 분리하고 동료 심사 학술 논문 6편만 직접 인용 풀로 정리했습니다.",
              sourceType: "resource",
              kindLabel: "볼트 문서 · PDF",
              author: "리소스 매니저 정리",
              year: "2026",
              citationText: "(Gorin 외, 2025, p 3)",
              vaultPath: "3. 자료/레퍼런스 논문.pdf",
            },
          ],
          reactions: [],
        },
        {
          id: "rep-seed-1d",
          author: "You",
          authorRole: "user",
          createdAt: now - 5 * min,
          body: "@레퍼런스 매니저 초안이 좀 평이한데 '사회 형성과 변동'을 반영한다는 학술적 어조로 다듬어줘",
          attachedSources: ["배재한 (2015) · 서양 미술 양식의 변천", "Gorin 외 (2025) · 시각적 기록과 해석"],
          reactions: [],
        },
        {
          id: "rep-seed-1e",
          author: "레퍼런스 매니저",
          authorRole: "reference",
          createdAt: now - 4 * min,
          body: "배재한(2015)과 Gorin 외(2025) 논지를 반영해 서론 핵심 문장으로 다듬었습니다.",
          draftText: "변화가 서양 사회의 형성과 변동을 어떻게 반영하는지 살펴보고자 한다.",
          adopted: true,
          evidence: [
            {
              label: "Visual Historical Sources & Contemporary Framing",
              excerpt: "배재한(2015)과 Gorin 외(2025) 논지를 교차 조합해 서론 1차 채택 문장을 구성했습니다.",
              sourceType: "reference",
              kindLabel: "학술 논문 · PDF",
              author: "Gorin, Heblich & Zylberberg",
              year: "2025",
              citationText: "(Gorin 외, 2025, p 3)",
              vaultPath: "3. 자료/레퍼런스 논문.pdf",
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
              label: "KCI · SSCI · 단행본 6편 동료 심사 기준 검증 완료",
              excerpt: "Cooper(2025), Stamos(2024), Gaimster(2012), Haward(2018) 등 6편 통과, 비학술 스크랩 3건 제외.",
              sourceType: "reference",
              kindLabel: "참고문헌 검증 · PDF",
              author: "Cooper, Stamos, Gaimster 외",
              year: "2025",
              citationText: "(Cooper, 2025, p 4)",
              vaultPath: "3. 자료/레퍼런스 논문.pdf",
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
  const extraSeeds = [...createVibeDocsSeedThreads(), ...createParisSeedThreads(), ...createOutlineTestSeedThreads()];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = [...createInitialSeedThreads(), ...extraSeeds];
      saveThreads(seeded);
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const existingIds = new Set((parsed as CommentThread[]).map((t) => t.id));
      const missingSeeds = extraSeeds.filter((t) => !existingIds.has(t.id));
      if (missingSeeds.length > 0) {
        const merged = [...(parsed as CommentThread[]), ...missingSeeds];
        saveThreads(merged);
        return merged;
      }
      return parsed as CommentThread[];
    }
    return [...createInitialSeedThreads(), ...extraSeeds];
  } catch {
    return [...createInitialSeedThreads(), ...extraSeeds];
  }
}

function saveThreads(threads: CommentThread[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(threads));
  } catch {
    // Fallback if large image attachments exceed localStorage 5MB quota: persist all comment text without base64 blobs
    try {
      const slim = threads.map((t) => ({
        ...t,
        replies: t.replies.map((r) => (r.images ? { ...r, images: undefined } : r)),
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
    } catch {
      /* ignore */
    }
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

export function createSlotMemoThread(
  target: Omit<CommentThread, "id" | "resolved" | "replies" | "pinNumber">,
  memo: string,
  contextSources: string[] = [],
  escalateToManagers = false,
): CommentThread | null {
  const trimmed = memo.trim();
  if (!trimmed) return null;
  const cur = commentsStore.get().threads;
  const maxPin = cur.reduce((m, t) => Math.max(m, t.pinNumber ?? 0), 0);
  const thread: CommentThread = {
    ...target,
    id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    pinNumber: maxPin + 1,
    memo: trimmed,
    contextSources,
    isSlotMemo: true,
    resolved: false,
    replies: [
      {
        id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        author: "You",
        authorRole: "user",
        body: escalateToManagers
          ? `@레퍼런스 매니저 이 빈칸 메모를 바탕으로 초안을 제안해줘:\n${trimmed}`
          : `[빈칸 메모] ${trimmed}`,
        attachedSources: contextSources.length > 0 ? contextSources : undefined,
        createdAt: Date.now(),
        reactions: [],
      },
    ],
  };
  setThreads([thread, ...cur]);
  commentsStore.set({ selectedThreadId: thread.id });
  if (escalateToManagers) {
    triggerManagerReply(thread.id, `@레퍼런스 매니저 ${trimmed}`, contextSources);
  }
  return thread;
}

export function createCommentThread(
  target: Omit<CommentThread, "id" | "resolved" | "replies" | "pinNumber">,
  body: string,
  images?: string[],
): CommentThread | null {
  const trimmed = body.trim();
  const imgs = images && images.length > 0 ? images.slice(0, 5) : undefined;
  if (!trimmed && !imgs) return null;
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
        images: imgs,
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

function triggerManagerReply(threadId: string, userText: string, attachedSources?: string[]) {
  clearWorkTimers(threadId);
  const mgr = detectMentionedManager(userText);
  const cleanAsk = userText.replace(/@(리서치|레퍼런스|리소스)\s*매니저\s*/g, "").trim();
  const sources = attachedSources && attachedSources.length > 0 ? attachedSources : [];
  const sourceLabel = sources.length > 0 ? sources.slice(0, 3).join(" · ") : null;

  commentsStore.set({
    workingByThread: {
      ...commentsStore.get().workingByThread,
      [threadId]: {
        role: mgr.role,
        author: mgr.author,
        step: sourceLabel ? `[${sourceLabel}] 대조 중...` : mgr.steps[0],
      },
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
    const targetThread = commentsStore.get().threads.find((t) => t.id === threadId);
    const baseQuote = (targetThread?.quote ?? "").trim();
    const draftText =
      /시각\s*사료|시각적/.test(cleanAsk)
        ? "변화가 시각 사료로서 서양 사회의 구조적 형성과 역사적 변동을 어떻게 반영하는지 규명하고자 한다."
        : cleanAsk
          ? baseQuote
            ? `${baseQuote.replace(/\.$/, "")} (${cleanAsk.slice(0, 26)} 관점 반영).`
            : `${cleanAsk}을 반영해 정리한 문장 초안입니다.`
          : baseQuote
            ? `${baseQuote.replace(/\.$/, "")} — 선행 연구 근거를 바탕으로 규명하고자 한다.`
            : undefined;

    const aiReply: CommentReply = {
      id: `rep-ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      author: mgr.author,
      authorRole: mgr.role,
      createdAt: Date.now(),
      body: cleanAsk
        ? `"${cleanAsk.slice(0, 44)}" 요청${sourceLabel ? `과 첨부 소스(${sources.length}개)` : ""}를 반영해 정리했습니다. 마음에 드시면 본문에 바로 채택해 보세요.`
        : "호출하신 문장의 근거 출처와 논리 연결을 재검토했습니다. 아래 초안을 본문에 바로 채택할 수 있습니다.",
      draftText,
      adopted: false,
      evidence: [
        {
          label: sourceLabel ? `소스 반영: ${sourceLabel}` : mgr.actionLabel,
          excerpt: "자동 근거·논리 검토 결과 — 클릭해 원문 PDF를 가운데 화면에서 바로 확인할 수 있습니다.",
          sourceType: mgr.role === "user" ? "reference" : mgr.role,
          kindLabel: "학술 자료 · PDF",
          author: mgr.author,
          year: "2025",
          citationText: "(Gorin 외, 2025, p 3)",
          vaultPath: "3. 자료/레퍼런스 논문.pdf",
        },
      ],
      reactions: [],
    };
    const updated = commentsStore.get().threads.map((t) =>
      t.id === threadId ? { ...t, replies: [...t.replies, aiReply] } : t,
    );
    saveThreads(updated);
    commentsStore.set({ threads: updated, workingByThread: nextWorking });
  }, 1800);

  workingTimers.set(threadId, [t1, t2]);
}

export function addCommentReply(
  threadId: string,
  body: string,
  sendToAi = false,
  attachedSources?: string[],
  images?: string[],
) {
  const trimmed = body.trim();
  const imgs = images && images.length > 0 ? images.slice(0, 5) : undefined;
  if (!trimmed && !imgs) return;
  const sources = attachedSources && attachedSources.length > 0 ? [...attachedSources] : undefined;
  const reply: CommentReply = {
    id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    author: "You",
    authorRole: "user",
    body: trimmed,
    attachedSources: sources,
    images: imgs,
    createdAt: Date.now(),
    reactions: [],
  };
  const next = commentsStore.get().threads.map((t) =>
    t.id === threadId ? { ...t, replies: [...t.replies, reply] } : t,
  );
  setThreads(next);

  const shouldAiReply =
    sendToAi || Boolean(sources?.length) || /@(리서치|레퍼런스|리소스|Jenni|AI)/i.test(trimmed);

  if (shouldAiReply) {
    triggerManagerReply(threadId, trimmed, sources);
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

export function clearCommentsForPath(pagePath: string) {
  const cur = commentsStore.get().threads;
  const next = cur.filter((t) => t.pagePath !== pagePath);
  if (next.length !== cur.length) setThreads(next);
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

export function updateThreadMemo(threadId: string, memo: string) {
  const next = commentsStore.get().threads.map((t) =>
    t.id === threadId ? { ...t, memo } : t,
  );
  setThreads(next);
}

export function toggleThreadContextSource(threadId: string, sourceLabel: string) {
  const next = commentsStore.get().threads.map((t) => {
    if (t.id !== threadId) return t;
    const cur = t.contextSources ?? [];
    const has = cur.includes(sourceLabel);
    return {
      ...t,
      contextSources: has ? cur.filter((s) => s !== sourceLabel) : [...cur, sourceLabel],
    };
  });
  setThreads(next);
}

export function markReplyAdopted(threadId: string, replyId: string, nextQuote?: string) {
  const next = commentsStore.get().threads.map((t) => {
    if (t.id !== threadId) return t;
    const target = t.replies.find((r) => r.id === replyId);
    const turningOff = Boolean(target?.adopted);
    return {
      ...t,
      quote: !turningOff && nextQuote ? nextQuote : t.quote,
      replies: t.replies.map((r) => {
        if (r.id === replyId) {
          return {
            ...r,
            adopted: !turningOff,
            wasAdopted: r.wasAdopted || !turningOff,
          };
        }
        return { ...r, adopted: false };
      }),
    };
  });
  setThreads(next);
}

/**
 * Trigger AI managers from the Jenni-style Memo Card `[생성]` button.
 * Reads the thread's editable memo bullets + selected context sources and posts an adoptable draft.
 */
export function generateFromThreadMemo(threadId: string) {
  clearWorkTimers(threadId);
  const thread = commentsStore.get().threads.find((t) => t.id === threadId);
  if (!thread) return;

  const memoLines = (thread.memo ?? "")
    .split("\n")
    .map((l) => l.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);
  const sources = thread.contextSources ?? [];
  const sourceSummary = sources.length > 0 ? sources.slice(0, 3).join(" · ") : "현재 문서 문맥";

  commentsStore.set({
    workingByThread: {
      ...commentsStore.get().workingByThread,
      [threadId]: {
        role: "research",
        author: "리서치 매니저",
        step: `메모 조건(${memoLines.length || 1}개) + [${sourceSummary}] 대조 중...`,
      },
    },
  });

  const t1 = window.setTimeout(() => {
    if (!commentsStore.get().workingByThread[threadId]) return;
    commentsStore.set({
      workingByThread: {
        ...commentsStore.get().workingByThread,
        [threadId]: {
          role: "reference",
          author: "레퍼런스 매니저",
          step: "메모 의도에 맞춰 채택 가능한 문장 초안 정리 중...",
        },
      },
    });
  }, 950);

  const t2 = window.setTimeout(() => {
    clearWorkTimers(threadId);
    const nextWorking = { ...commentsStore.get().workingByThread };
    delete nextWorking[threadId];

    const latestFocus = memoLines[memoLines.length - 1] ?? "핵심 논지와 관점 명료화";
    const baseQuote = (thread.quote ?? "").trim();
    const generatedDraft =
      memoLines.some((l) => /시각\s*사료|시각적/.test(l))
        ? "변화가 시각 사료로서 서양 사회의 구조적 형성과 역사적 변동을 어떻게 반영하는지 규명하고자 한다."
        : memoLines.some((l) => /사례|비교|선행/.test(l))
          ? "변화가 선행 연구의 문화사적 분석 틀 속에서 서양 사회의 형성과 변동을 어떻게 반영하는지 실증적으로 살펴보고자 한다."
          : baseQuote
            ? `${baseQuote.replace(/\.$/, "")} — ${latestFocus.slice(0, 22)} 관점을 중심으로 규명하고자 한다.`
            : `${latestFocus}을 중심으로 핵심 논지를 정리한 초안입니다.`;

    const aiReply: CommentReply = {
      id: `rep-gen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      author: "레퍼런스 매니저",
      authorRole: "reference",
      createdAt: Date.now(),
      body: `작성하신 메모(${memoLines.length || 1}개 항목)와 선택한 컨텍스트를 바탕으로 새 문장 초안을 생성했습니다. 마음에 드시면 바로 본문에 채택해 보세요.`,
      draftText: generatedDraft,
      adopted: false,
      evidence: [
        {
          label: `컨텍스트 반영: ${sourceSummary}`,
          excerpt: memoLines.join(" / ") || "설계 메모 기준 생성",
          sourceType: "reference",
        },
      ],
      reactions: [],
    };

    const updated = commentsStore.get().threads.map((t) =>
      t.id === threadId ? { ...t, replies: [...t.replies, aiReply] } : t,
    );
    saveThreads(updated);
    commentsStore.set({ threads: updated, workingByThread: nextWorking });
  }, 1900);

  workingTimers.set(threadId, [t1, t2]);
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

/**
 * Clone comment threads attached to extracted bullets/sections from `sourcePath`
 * into a newly created dedicated file `targetPath`, remapping line ranges (`.md`)
 * or `nodeId` (`.outline`).
 */
export function cloneCommentThreadsToTarget(params: {
  sourcePath: string;
  targetPath: string;
  sourceLineRange?: { from: number; to: number };
  sourceNodeIds?: Set<string>;
  nodeIdMap?: Map<string, string>;
  targetMdText?: string;
  extractedText?: string;
  targetIsOutline?: boolean;
  /** Parsed target outline nodes (for mapping `.md` comments to exact child bullet IDs) */
  targetNodes?: Array<{ id: string; text: string; sourceLine?: number }>;
}): number {
  const {
    sourcePath,
    targetPath,
    sourceLineRange,
    sourceNodeIds,
    nodeIdMap,
    targetMdText,
    extractedText,
    targetIsOutline,
    targetNodes,
  } = params;
  if (!sourcePath || !targetPath || sourcePath === targetPath) return 0;

  const cur = commentsStore.get().threads;
  const candidates = cur.filter((t) => t.pagePath === sourcePath && !t.resolved);
  if (candidates.length === 0) return 0;

  const stripMd = (raw: string) =>
    raw
      .replace(/^\s*[-*+•]\s+/, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/[*`]+/g, "")
      .replace(/\[[\d\s.,\-–]+\]/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const textPool = stripMd(extractedText ?? targetMdText ?? "");
  const matched = candidates.filter((t) => {
    if (t.nodeId && sourceNodeIds?.has(t.nodeId)) return true;
    if (
      sourceLineRange &&
      typeof t.lineFrom === "number" &&
      t.lineFrom >= sourceLineRange.from &&
      t.lineFrom <= sourceLineRange.to
    ) {
      return true;
    }
    if (textPool.length >= 6 && t.quote) {
      const q = stripMd(t.quote);
      if (q.length >= 6 && textPool.includes(q.slice(0, 18))) return true;
    }
    return false;
  });

  if (matched.length === 0) return 0;

  const targetLines = targetMdText ? targetMdText.split("\n") : [];
  const findTargetLine = (t: CommentThread): number => {
    if (targetLines.length === 0) return 1;
    const q = stripMd(t.quote || "");
    if (q.length >= 6) {
      const needle = q.slice(0, 18);
      const idx = targetLines.findIndex((ln) => stripMd(ln).includes(needle));
      if (idx >= 0) return idx + 1;
    }
    if (sourceLineRange && typeof t.lineFrom === "number") {
      const rel = Math.max(0, t.lineFrom - sourceLineRange.from);
      return Math.min(targetLines.length, Math.max(1, rel + 1));
    }
    return 1;
  };

  const findTargetNodeId = (t: CommentThread): string | undefined => {
    if (t.nodeId) {
      const mapped = nodeIdMap?.get(t.nodeId) ?? t.nodeId;
      if (!targetNodes || targetNodes.some((tn) => tn.id === mapped)) return mapped;
    }
    if (targetNodes && targetNodes.length > 0) {
      if (typeof t.lineFrom === "number") {
        const byLine = targetNodes.find((tn) => tn.sourceLine !== undefined && tn.sourceLine === t.lineFrom);
        if (byLine) return byLine.id;
      }
      const q = stripMd(t.quote || "");
      if (q.length >= 6) {
        const needle = q.slice(0, 18);
        const byText = targetNodes.find((tn) => stripMd(tn.text).includes(needle));
        if (byText) return byText.id;
      }
      return targetNodes[0].id;
    }
    return t.nodeId;
  };

  const now = Date.now();
  const maxPin = cur.reduce((m, t) => Math.max(m, t.pinNumber ?? 0), 0);
  const cloned: CommentThread[] = matched.map((t, idx) => {
    const mappedLine = targetIsOutline ? undefined : findTargetLine(t);
    const mappedNodeId = targetIsOutline ? findTargetNodeId(t) : t.nodeId;
    return {
      ...t,
      id: `cmt-ext-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      pinNumber: maxPin + idx + 1,
      pagePath: targetPath,
      targetKind: targetIsOutline ? "node" : t.targetKind === "node" ? "block" : t.targetKind,
      lineFrom: mappedLine,
      lineTo: mappedLine,
      nodeId: mappedNodeId,
      from: undefined,
      to: undefined,
      replies: t.replies.map((r, rIdx) => ({
        ...r,
        id: `rep-ext-${now}-${idx}-${rIdx}-${Math.random().toString(36).slice(2, 5)}`,
        evidence: r.evidence ? r.evidence.map((ev) => ({ ...ev })) : undefined,
        attachedSources: r.attachedSources ? [...r.attachedSources] : undefined,
        images: r.images ? [...r.images] : undefined,
        reactions: r.reactions ? [...r.reactions] : undefined,
      })),
    };
  });

  const next = [...cloned, ...cur];
  saveThreads(next);
  commentsStore.set({ threads: next });
  return cloned.length;
}

// Keep comment threads attached to a document when the file or its parent folder is renamed.
queueMicrotask(() => {
  vault.subscribe((ev) => {
    if (ev.type !== "rename") return;
    const oldPath = ev.oldPath;
    const newPath = ev.file.path;
    if (!oldPath || !newPath || oldPath === newPath) return;
    const cur = commentsStore.get().threads;
    let changed = false;
    const next = cur.map((t) => {
      const mappedPage =
        t.pagePath === oldPath
          ? newPath
          : t.pagePath.startsWith(`${oldPath}/`)
            ? `${newPath}${t.pagePath.slice(oldPath.length)}`
            : t.pagePath;
      if (mappedPage === t.pagePath) return t;
      changed = true;
      return { ...t, pagePath: mappedPage };
    });
    if (changed) {
      saveThreads(next);
      commentsStore.set({ threads: next });
    }
  });
});
