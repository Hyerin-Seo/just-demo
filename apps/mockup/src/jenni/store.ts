import { createStore } from "../app/store";
import {
  DEFAULT_GHOST_SUGGESTION,
  DUMMY_CITATIONS,
  INITIAL_CHAT_MESSAGES,
  INITIAL_REVIEW_CATEGORIES,
} from "./dummy-data";
import type {
  AiEditRequest,
  ChatMessage,
  CitationItem,
  ContextChip,
  GhostSuggestion,
  ReviewCategory,
  SelectionBarState,
} from "./types";

export interface JenniUiState {
  rightPanelMode: "chat" | "review";
  messages: ChatMessage[];
  webSearchEnabled: boolean;
  libraryEnabled: boolean;
  contextChips: ContextChip[];
  includeCurrentDoc: boolean;
  reviews: ReviewCategory[];
  promptDrawerOpen: boolean;
  docPromptText: string;
  shareModalOpen: boolean;
  upgradeModalOpen: boolean;
  citationStyle: string;
  referencesExpanded: boolean;
  savedCitationIds: string[];
  activeCitation: { item: CitationItem; rect?: { top: number; left: number } } | null;
  citationSearchOpen: boolean;
  aiEditRequest: AiEditRequest | null;
  selectionBar: SelectionBarState | null;
  ghost: GhostSuggestion;
  ghostRefineOpen: boolean;
  autoCompleteEnabled: boolean;
}

export const jenniUi = createStore<JenniUiState>({
  rightPanelMode: "chat",
  messages: INITIAL_CHAT_MESSAGES,
  webSearchEnabled: false,
  libraryEnabled: false,
  contextChips: [],
  includeCurrentDoc: true,
  reviews: INITIAL_REVIEW_CATEGORIES,
  promptDrawerOpen: false,
  docPromptText: "시대별 서양 미술 작품을 통해 서양 문화와 역사의 변동을 분석하고, 문헌 검토와 방법론 선례를 연결합니다.",
  shareModalOpen: false,
  upgradeModalOpen: false,
  citationStyle: "APA (7th ed.) (ko-KR)",
  referencesExpanded: false,
  savedCitationIds: ["baejh-2015"],
  activeCitation: null,
  citationSearchOpen: false,
  aiEditRequest: null,
  selectionBar: null,
  ghost: DEFAULT_GHOST_SUGGESTION,
  ghostRefineOpen: false,
  autoCompleteEnabled: true,
});

export function openCitationPopover(idOrItem: string | CitationItem, rect?: { top: number; left: number }) {
  const item = typeof idOrItem === "string" ? DUMMY_CITATIONS[idOrItem] : idOrItem;
  if (!item) return;
  jenniUi.set({ activeCitation: { item, rect } });
}

export function closeCitationPopover() {
  jenniUi.set({ activeCitation: null });
}

export function openAiEdit(selectedText: string, anchorRect?: { top: number; left: number }) {
  jenniUi.set({
    selectionBar: null,
    aiEditRequest: { selectedText: selectedText.trim() || "현재 선택된 문단", anchorRect },
  });
}

export function closeAiEdit() {
  jenniUi.set({ aiEditRequest: null });
}

export function toggleSaveCitation(id: string) {
  const cur = jenniUi.get().savedCitationIds;
  const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
  jenniUi.set({ savedCitationIds: next });
}

export function sendDummyChatMessage(prompt: string) {
  const text = prompt.trim();
  if (!text) return;
  const cur = jenniUi.get().messages;
  const userMsg: ChatMessage = {
    id: `msg-u-${Date.now()}`,
    role: "user",
    plainText: text,
    createdAt: "방금 전",
  };
  const replyMsg: ChatMessage = {
    id: `msg-a-${Date.now() + 1}`,
    role: "assistant",
    thinkingSeconds: 2,
    createdAt: "방금 전",
    sections: [
      {
        heading: "요청하신 내용 정리 (더미 응답)",
        paragraphs: [
          `"${text}" 요청을 바탕으로 현재 문서와 볼트 자료를 대조했습니다. 실제 AI 연결 시 이 영역에 스트리밍 응답과 출처 검증 결과가 실시간으로 표시됩니다.`,
        ],
        bullets: [
          {
            lead: "핵심 근거 연결",
            text: "본문의 논지를 뒷받침하는 선행 연구를 문단 끝에 괄호 인용 형태로 배치할 수 있습니다.",
            citationId: "gorin-2025",
          },
          {
            lead: "후속 편집 제안",
            text: "아래 '문서에 추가' 버튼을 누르면 현재 열려 있는 옵시디언 에디터에 바로 삽입됩니다.",
            citationId: "baejh-2015",
          },
        ],
      },
    ],
    sources: {
      count: 4,
      styleLabel: "APA (7th ed.)",
      items: [DUMMY_CITATIONS["gorin-2025"], DUMMY_CITATIONS["baejh-2015"], DUMMY_CITATIONS["cooper-2025"], DUMMY_CITATIONS["gaimster-2012"]],
    },
    followUps: ["이 내용을 문헌 검토 문단으로 다듬어줘", "볼트 내 관련 자료 더 찾아줘"],
    feedback: null,
  };
  jenniUi.set({ messages: [...cur, userMsg, replyMsg] });
}

export function startNewChat() {
  jenniUi.set({
    messages: [],
    rightPanelMode: "chat",
  });
}

export function restoreDemoChat() {
  jenniUi.set({
    messages: INITIAL_CHAT_MESSAGES,
    rightPanelMode: "chat",
  });
}

export function runDummyReview(categoryId: string) {
  const setStatus = (status: ReviewCategory["status"], extra?: Partial<ReviewCategory>) => {
    jenniUi.set({
      reviews: jenniUi.get().reviews.map((r) => (r.id === categoryId ? { ...r, status, ...extra } : r)),
    });
  };
  setStatus("scanning");
  setTimeout(() => {
    setStatus("ok", {
      lastRun: "방금 전",
      issueCount: 0,
      summary: "모두 정상입니다. 현재 문단에서 치명적인 문제가 발견되지 않았습니다.",
    });
  }, 550);
}
