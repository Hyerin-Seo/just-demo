import { createStore, layout, settings } from "../app/store";
import { applyAiNoteUpdateFromPrompt } from "./doc-notes-store";
import {
  DEFAULT_GHOST_SUGGESTION,
  DUMMY_CITATIONS,
  INITIAL_CHAT_MESSAGES,
  INITIAL_REVIEW_CATEGORIES,
} from "./dummy-data";
import type {
  AiEditRequest,
  ChatImageAttachment,
  ChatMessage,
  ChatSegment,
  CitationItem,
  ContextChip,
  GhostSuggestion,
  ReviewCategory,
  SelectionBarState,
} from "./types";

export interface JenniUiState {
  rightPanelMode: "chat" | "review" | "comments";
  messages: ChatMessage[];
  webSearchEnabled: boolean;
  libraryEnabled: boolean;
  contextChips: ContextChip[];
  pendingInlineChips: ContextChip[];
  pendingImages: ChatImageAttachment[];
  includeCurrentDoc: boolean;
  chatFocusNonce: number;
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
  sourceReader: { item: CitationItem; page: number; scrollNonce: number } | null;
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
  pendingInlineChips: [],
  pendingImages: [],
  includeCurrentDoc: true,
  chatFocusNonce: 0,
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
  sourceReader: null,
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

export function openSourceReader(
  idOrItem: string | CitationItem,
  page?: number,
  opts?: { target?: "auto" | "tab" | "side" },
) {
  const item = typeof idOrItem === "string" ? DUMMY_CITATIONS[idOrItem] : idOrItem;
  if (!item) return;
  const targetPage = page ?? item.citedPage ?? 2;
  const nonce = Date.now();
  jenniUi.set({ activeCitation: null, sourceReader: null });

  // 1) If this exact source is already open in any tab, refocus it & scroll to the cited passage
  const groups = layout.getGroups();
  for (const g of groups) {
    const existing = g.tabs.find(
      (t) =>
        t.view.type === "source-reader" &&
        (t.view.citation as CitationItem | undefined)?.id === item.id,
    );
    if (existing) {
      layout.updateViewState(existing.id, { citation: item, page: targetPage, nonce });
      layout.activateTab(existing.id);
      return;
    }
  }

  const title = (item.narrativeLabel || item.title).slice(0, 34);
  const viewState = {
    type: "source-reader",
    title,
    citation: item,
    page: targetPage,
    nonce,
  };

  // 2) Explicit "tab" (e.g. from Right Comments panel): open in the active group
  if (opts?.target === "tab") {
    layout.open(viewState, "tab");
    return;
  }

  // 3) Default ("side" / "auto"): reuse an existing right/secondary split group if one exists,
  //    otherwise split-right once so multiple papers stack neatly as tabs in the right split!
  const activeTab = layout.getActiveTab();
  const activeGroupId = groups.find((g) => g.tabs.some((t) => t.id === activeTab?.id))?.id;
  const readerGroup =
    groups.find((g) => g.id !== activeGroupId && g.tabs.some((t) => t.view.type === "source-reader" || t.view.type === "webviewer")) ??
    groups.find((g) => g.id !== activeGroupId);

  if (readerGroup) {
    layout.openAt(viewState, readerGroup.id, "center");
  } else {
    layout.open(viewState, "split-right");
  }
}

export function scrollSourceReaderToQuote(page?: number) {
  const cur = jenniUi.get().sourceReader;
  if (!cur) return;
  jenniUi.set({
    sourceReader: {
      ...cur,
      page: page ?? cur.item.citedPage ?? cur.page,
      scrollNonce: cur.scrollNonce + 1,
    },
  });
}

export function closeSourceReader() {
  jenniUi.set({ sourceReader: null });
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

export function addChatContextChip(chip: Omit<ContextChip, "id">) {
  const cur = jenniUi.get();
  const created: ContextChip = {
    ...chip,
    id: `chip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  };
  settings.set({ rightOpen: true });
  jenniUi.set({
    rightPanelMode: "chat",
    pendingInlineChips: [...cur.pendingInlineChips, created],
    chatFocusNonce: cur.chatFocusNonce + 1,
  });
}

export function consumePendingInlineChips(): ContextChip[] {
  const cur = jenniUi.get().pendingInlineChips;
  if (cur.length === 0) return [];
  jenniUi.set({ pendingInlineChips: [] });
  return cur;
}

export function addChatImageAttachment(img: Omit<ChatImageAttachment, "id">) {
  const cur = jenniUi.get();
  const created: ChatImageAttachment = {
    ...img,
    id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  };
  settings.set({ rightOpen: true });
  jenniUi.set({
    rightPanelMode: "chat",
    pendingImages: [...cur.pendingImages, created],
    chatFocusNonce: cur.chatFocusNonce + 1,
  });
}

export function removeChatImageAttachment(id: string) {
  const cur = jenniUi.get();
  jenniUi.set({
    pendingImages: cur.pendingImages.filter((item) => item.id !== id),
  });
}

export function sendDummyChatMessage(prompt: string, segments?: ChatSegment[]) {
  const text = prompt.trim();
  const state = jenniUi.get();
  const inlineChips = (segments ?? [])
    .filter((s): s is Extract<ChatSegment, { type: "chip" }> => s.type === "chip")
    .map((s) => s.chip);
  const attachedImages = state.pendingImages;
  if (!text && inlineChips.length === 0 && attachedImages.length === 0) return;

  const cur = state.messages;
  const userMsg: ChatMessage = {
    id: `msg-u-${Date.now()}`,
    role: "user",
    plainText: text || (attachedImages.length > 0 ? "선택한 PDF 영역을 설명해줘" : "첨부한 컨텍스트를 검토해줘"),
    segments: segments && segments.length > 0 ? segments : undefined,
    images: attachedImages.length > 0 ? attachedImages : undefined,
    createdAt: "방금 전",
  };
  const chipNames = inlineChips.map((c) => `${c.label}${c.lineRange ? ` ${c.lineRange}` : ""}`).join(", ");
  const imgLabels = attachedImages.map((img) => img.label).join(", ");
  const imgSnippet = attachedImages.find((img) => img.extractedText)?.extractedText?.slice(0, 120);
  const noteUpdated = applyAiNoteUpdateFromPrompt(
    userMsg.plainText ?? "",
    layout.getActiveTab()?.view.path,
  );
  const replyMsg: ChatMessage = {
    id: `msg-a-${Date.now() + 1}`,
    role: "assistant",
    thinkingSeconds: 2,
    createdAt: "방금 전",
    sections: [
      {
        heading: noteUpdated
          ? `좌측 Notes 업데이트 완료: "${noteUpdated.cardTitle}"`
          : attachedImages.length > 0
            ? "선택한 PDF 영역 설명 (더미 응답)"
            : "요청하신 내용 정리 (더미 응답)",
        paragraphs: [
          noteUpdated
            ? `좌측 Notes 탭의 [${noteUpdated.cardTitle}] 카드에 요청하신 내용을 바로 반영했습니다. 앞으로 이 문서에서 생성·검토할 때 업데이트된 기준이 자동 참조됩니다.`
            : attachedImages.length > 0
              ? `첨부하신 PDF 캡처 [${imgLabels}]${imgSnippet ? ` ("${imgSnippet}…")` : ""} 영역의 핵심 내용을 분석했습니다. 실제 AI 연결 시 캡처 이미지와 해당 페이지 텍스트가 함께 멀티모달 컨텍스트로 전달됩니다.`
              : chipNames
                ? `문장 안에 첨부하신 [${chipNames}] 컨텍스트와 요청을 함께 분석했습니다. 실제 AI 연결 시 첨부된 파일·폴더·선택 문장·불릿이 그대로 컨텍스트로 전달됩니다.`
                : `"${userMsg.plainText}" 요청을 바탕으로 현재 문서와 볼트 자료를 대조했습니다. 실제 AI 연결 시 이 영역에 스트리밍 응답과 출처 검증 결과가 실시간으로 표시됩니다.`,
        ],
        bullets: [
          {
            lead: "핵심 근거 연결",
            text: "본문의 논지를 뒷받침하는 선행 연구를 문단 끝에 괄호 인용 형태로 배치할 수 있습니다.",
            citationId: "gorin-2025",
          },
          {
            lead: "후속 편집 제안",
            text: "원하는 불릿에 마우스를 올려 '+'를 누르거나, 드래그해서 커서 위치에 바로 삽입할 수 있습니다.",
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
  jenniUi.set({ messages: [...cur, userMsg, replyMsg], pendingImages: [] });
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
