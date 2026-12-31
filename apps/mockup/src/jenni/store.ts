import { activeEditor, createStore, getWritingTab, isReferenceView, layout, settings, vault, viewFor, visibleTabs, webViewFor } from "../app/store";
import type { ViewState } from "@just-demo/tab-layout";
import { applyAiNoteUpdateFromPrompt } from "./doc-notes-store";
import { aiTabContextStore, getOpenTabsSnapshot, resolveSelectedAiTabPaths } from "./tab-groups-store";
import { getSourceSummary, isPdfSource, pdfSource } from "./pdf-summary";
import { findSummaryBullet, type SourceSummary } from "./source-summary";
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
  /** "summary" and "figures" show the source on screen; see getRightPanelView(). */
  rightPanelMode: "chat" | "summary" | "figures" | "review" | "comments";
  messages: ChatMessage[];
  webSearchEnabled: boolean;
  libraryEnabled: boolean;
  contextChips: ContextChip[];
  pendingInlineChips: ContextChip[];
  pendingImages: ChatImageAttachment[];
  includeCurrentDoc: boolean;
  /** Attach the source that is open beside the document to questions. */
  includeSource: boolean;
  /** Page previews of the source reader are open. */
  sourcePagesOpen: boolean;
  chatFocusNonce: number;
  reviews: ReviewCategory[];
  promptDrawerOpen: boolean;
  docPromptText: string;
  shareModalOpen: boolean;
  upgradeModalOpen: boolean;
  citationStyle: string;
  referencesExpanded: boolean;
  savedCitationIds: string[];
  activeCitation: {
    item: CitationItem;
    items?: CitationItem[];
    index?: number;
    rect?: { top: number; left: number };
    /** The hovered chip. The card is placed beside it, never over it, and stays while the pointer is on either. */
    anchorEl?: HTMLElement;
  } | null;
  citationSearchOpen: boolean;
  sourceReader: { item: CitationItem; page: number; scrollNonce: number } | null;
  aiEditRequest: AiEditRequest | null;
  selectionBar: SelectionBarState | null;
  ghost: GhostSuggestion;
  ghostRefineOpen: boolean;
  autoCompleteEnabled: boolean;
  /** Experiment switch: v1 = Jenni auto-complete on pause (with ON/OFF toggle), v2 = inline "이어쓰기" button at empty line / sentence end */
  noteFlowVariant: "v1" | "v2";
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
  includeSource: true,
  sourcePagesOpen: true,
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
  noteFlowVariant: "v1",
});

export function openCitationPopover(
  idOrItem: string | CitationItem | CitationItem[],
  rect?: { top: number; left: number },
  initialIndex = 0,
  anchorEl?: HTMLElement,
) {
  let items: CitationItem[] = [];
  if (Array.isArray(idOrItem)) {
    items = idOrItem.filter(Boolean);
  } else {
    const single = typeof idOrItem === "string" ? DUMMY_CITATIONS[idOrItem] : idOrItem;
    if (single) items = [single];
  }
  if (items.length === 0) return;
  const idx = Math.max(0, Math.min(initialIndex, items.length - 1));
  window.dispatchEvent(new CustomEvent("hover-preview:hide"));
  jenniUi.set({ activeCitation: { item: items[idx], items, index: idx, rect, anchorEl } });
}

export function setActiveCitationIndex(nextIndex: number) {
  const cur = jenniUi.get().activeCitation;
  if (!cur) return;
  const items = cur.items && cur.items.length > 0 ? cur.items : [cur.item];
  const wrapped = ((nextIndex % items.length) + items.length) % items.length;
  jenniUi.set({
    activeCitation: {
      ...cur,
      item: items[wrapped],
      items,
      index: wrapped,
    },
  });
}

export function closeCitationPopover() {
  jenniUi.set({ activeCitation: null });
}

/** The source currently on screen, with the summary line it is highlighting. */
export function getVisibleSource(): { item: CitationItem; summaryId: string } | null {
  for (const { view } of visibleTabs()) {
    const summaryId = typeof view.summaryId === "string" ? view.summaryId : null;
    if (view.type === "source-reader" && view.citation) return { item: view.citation as CitationItem, summaryId: summaryId ?? "sum-r-1" };
    const pdf = view.type === "pdf" && view.path ? pdfSource(view.path) : null;
    if (pdf) return { item: pdf, summaryId: summaryId ?? "" };
  }
  return null;
}

const hasReferenceTab = () => layout.getGroups().some((g) => g.tabs.some((t) => isReferenceView(t.view)));

/** Fold the explorer and the outline so only document · source · AI stay on screen. */
function enterReadingLayout() {
  // Only fold the far-left file tree (`leftOpen`); NEVER close the inner `ScaffoldSidebar` (`Outline / Library / Notes`)
  // so the user never loses their Notes/Library/Outline context while viewing a source beside the document.
  const { readingRestore: before, leftOpen } = settings.get();
  settings.set({
    readingRestore: {
      leftOpen: leftOpen || Boolean(before?.leftOpen),
      scaffoldTabIds: before?.scaffoldTabIds ?? [],
    },
    leftOpen: false,
  });
}

/** Closing the last source brings the folded sidebars back. */
export function watchReadingLayout() {
  const restoreIfClosed = () => {
    const restore = settings.get().readingRestore;
    if (!restore || hasReferenceTab()) return;
    settings.set({ readingRestore: null, ...(restore.leftOpen ? { leftOpen: true } : {}) });
    for (const id of restore.scaffoldTabIds) {
      const t = layout.getTab(id)?.view.type;
      if (t === "markdown" || t === "outline") layout.updateViewState(id, { scaffoldOpen: true });
    }
  };
  restoreIfClosed();
  return layout.subscribe(() => queueMicrotask(restoreIfClosed));
}

export function openSourceChat() {
  settings.set({ rightOpen: true });
  jenniUi.set({
    rightPanelMode: "chat",
    includeSource: true,
    chatFocusNonce: jenniUi.get().chatFocusNonce + 1,
  });
}

/** What the right panel shows now. The source views need a source on screen; without one it is the chat. */
export function getRightPanelView(): JenniUiState["rightPanelMode"] {
  const mode = jenniUi.get().rightPanelMode;
  return (mode === "summary" || mode === "figures") && !getVisibleSource() ? "chat" : mode;
}

/** Swap the right panel to the summary, or the figures and tables, of the source on screen. */
export function showSourceView(view: "summary" | "figures") {
  settings.set({ rightOpen: true });
  jenniUi.set({ rightPanelMode: view });
}

/** A question typed under the summary: swap to the chat and answer it there. */
export function askAboutSource(question: string, segments?: ChatSegment[]) {
  openSourceChat();
  sendDummyChatMessage(question, segments);
}

/** Highlight one passage of a source (from a summary line or an answer), reopening the source if needed. */
export function focusSourcePassage(item: CitationItem, passageId: string, page: number, summaryId: string) {
  openSourceReader(item, page, { passageId, summaryId });
  // On narrow windows the AI column covers the source, so move it out of the way.
  if (settings.get().readingRestore && window.matchMedia("(max-width: 1279px)").matches) {
    settings.set({ rightOpen: false });
  }
}

/**
 * The one way anything opens next to the document: fold the left side, then stack it as a tab in the
 * column beside the document. A match that is already open is reused, never opened twice.
 */
function findEditorScroller(view?: { dom: HTMLElement } | null): HTMLElement | null {
  if (!view) return null;
  let el: HTMLElement | null = view.dom.parentElement;
  while (el) {
    if (el.classList.contains("jenni-md-main") || el.classList.contains("view-scroller") || el.classList.contains("cm-scroller")) {
      const style = window.getComputedStyle(el);
      if (style.overflowY === "auto" || style.overflowY === "scroll" || el.scrollHeight > el.clientHeight + 2) {
        return el;
      }
    }
    el = el.parentElement;
  }
  return view.dom.closest<HTMLElement>(".jenni-md-main, .view-scroller, .cm-scroller") ?? null;
}

function openBeside(view: ViewState, isSame: (v: ViewState) => boolean, fold = true) {
  // Capture the writing editor's exact visible anchor line BEFORE splitting narrows the pane
  const preView = activeEditor.api?.getEditorView();
  const preScroller = findEditorScroller(preView);
  let savedAnchorPos: number | null = null;
  let savedOffsetInScroller = 0;
  if (preView && preScroller) {
    const scrollerRect = preScroller.getBoundingClientRect();
    const anchorY = scrollerRect.top + 120;
    const lb = preView.lineBlockAtHeight(Math.max(0, anchorY - preView.documentTop));
    savedAnchorPos = lb.from;
    savedOffsetInScroller = preView.documentTop + lb.top - scrollerRect.top;
  }

  if (fold) enterReadingLayout();
  const writing = getWritingTab();
  if (writing) layout.activateTab(writing.id); // bring it back if a source was covering it
  const groups = layout.getGroups();
  const writingGroupId = groups.find((g) => g.tabs.some((t) => t.id === writing?.id))?.id;
  const others = groups.filter((g) => g.id !== writingGroupId);
  const column = others.find((g) => g.tabs.some((t) => isReferenceView(t.view))) ?? others[0];

  const open = groups.flatMap((g) => g.tabs.map((tab) => ({ tab, group: g }))).find(({ tab }) => isReferenceView(tab.view) && isSame(tab.view));
  if (open) {
    layout.updateViewState(open.tab.id, view);
    if (writingGroupId && open.group.id === writingGroupId) {
      if (column) layout.dockTab(open.tab.id, column.id, "center");
      else layout.dockTab(open.tab.id, writingGroupId, "right");
    }
    layout.activateTab(open.tab.id);
  } else if (column) {
    layout.openAt(view, column.id, "center");
  } else if (writingGroupId) {
    layout.open(view, "split-right", writingGroupId);
  } else {
    layout.open(view, "tab");
  }

  if (savedAnchorPos !== null) {
    const restoreAnchor = () => {
      const v = activeEditor.api?.getEditorView();
      const scroller = findEditorScroller(v);
      if (!v || !scroller) return;
      v.requestMeasure();
      const clamped = Math.max(0, Math.min(savedAnchorPos!, v.state.doc.length));
      const lb = v.lineBlockAt(clamped);
      const scrollerRect = scroller.getBoundingClientRect();
      const currentOffset = v.documentTop + lb.top - scrollerRect.top;
      const delta = currentOffset - savedOffsetInScroller;
      if (Math.abs(delta) > 2) {
        scroller.scrollTop += delta;
      }
    };
    window.requestAnimationFrame(restoreAnchor);
    window.setTimeout(restoreAnchor, 60);
    window.setTimeout(restoreAnchor, 180);
  }
}

/** A web page beside the document. */
export function openWebBeside(url: string, label?: string) {
  const view = webViewFor(url, label);
  if (view) openBeside({ ...view, beside: true }, (v) => v.type === "webviewer" && v.url === view.url);
}

/** A vault file (image, outline…) beside the document. */
export function openFileBeside(path: string, state: Partial<ViewState> = {}, fold = true) {
  const file = vault.getFileByPath(path);
  if (file) openBeside({ ...viewFor(file), beside: true, scaffoldOpen: false, ...state }, (v) => v.path === path, fold);
}

/** A PDF of the vault as a source: the file itself beside the document (AI 요약 stays closed unless user clicks it). */
export function openPdfSource(path: string, page?: number, opts?: OpenSourceOptions) {
  jenniUi.set({ activeCitation: null, sourceReader: null });
  const state = {
    ...(page ? { page, nonce: Date.now() } : {}),
    selection: opts?.passageId ?? null,
    summaryId: opts?.summaryId ?? null,
    ...(opts?.origin !== undefined ? { origin: opts.origin } : {}),
  };
  // Already on screen, wherever the person opened it: move inside it instead of opening another one.
  const open = visibleTabs().find((t) => t.view.type === "pdf" && t.view.path === path);
  if (open && opts?.passageId) layout.updateViewState(open.id, state);
  else openFileBeside(path, state);
}

/** The vault PDF behind an item, unless it is one of the mock papers. */
function realPdfPath(item: CitationItem): string | null {
  if (isPdfSource(item)) return item.vaultPath ?? null;
  return item.previewKind === "pdf" && item.vaultPath && !DUMMY_CITATIONS[item.id] && vault.getFileByPath(item.vaultPath) ? item.vaultPath : null;
}

export interface SourceOrigin {
  kind: "comment" | "citation" | "library";
  label: string;
  quote?: string;
  threadId?: string;
  pagePath?: string;
}

interface OpenSourceOptions {
  keepRightPanel?: boolean;
  passageId?: string;
  summaryId?: string;
  origin?: SourceOrigin;
}

export function openSourceReader(
  idOrItem: string | CitationItem,
  page?: number,
  opts?: OpenSourceOptions,
) {
  const item = typeof idOrItem === "string" ? DUMMY_CITATIONS[idOrItem] : idOrItem;
  if (!item) return;
  const pdfPath = realPdfPath(item);
  if (pdfPath) return openPdfSource(pdfPath, page, opts);
  const targetPage = page ?? item.citedPage ?? 2;
  const nonce = Date.now();
  const passage = { passageId: opts?.passageId ?? null, summaryId: opts?.summaryId ?? null };
  jenniUi.set({ activeCitation: null, sourceReader: null });

  const title = (item.narrativeLabel || item.title).slice(0, 34);
  // Moving between passages of a source that is already on screen leaves the side panels as they are.
  const fold = !(opts?.passageId && getVisibleSource()?.item.id === item.id);
  openBeside(
    {
      type: "source-reader",
      title,
      citation: item,
      page: targetPage,
      nonce,
      ...passage,
      ...(opts?.origin !== undefined ? { origin: opts.origin } : {}),
    },
    (v) => v.type === "source-reader" && (v.citation as CitationItem | undefined)?.id === item.id,
    fold,
  );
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

/** Dummy answer grounded in the open source: starts from the highlighted summary line, every claim links to its page. */
function buildSourceReply(item: CitationItem, summary: SourceSummary, summaryId: string): ChatMessage {
  const main = findSummaryBullet(summary, summaryId) ?? summary.headline;
  const support = summary.sections.flatMap((x) => x.items).filter((b) => b.passageId !== main.passageId);
  const picks = [
    { lead: "지금 보고 있는 부분", b: main },
    { lead: "함께 볼 근거", b: support.find((b) => b.passageId === "p3-findings") ?? support[0] },
    { lead: "주의할 점", b: support.find((b) => b.passageId === "p3-limits") },
  ];
  return {
    id: `msg-a-${Date.now() + 1}`,
    role: "assistant",
    thinkingSeconds: 2,
    createdAt: "방금 전",
    sections: [
      {
        heading: "이 출처를 바탕으로 정리했어요 (더미 응답)",
        bullets: picks.flatMap(({ lead, b }) =>
          b ? [{ lead, text: b.text, sourceRef: { item, page: b.page, passageId: b.passageId, summaryId: b.id } }] : [],
        ),
      },
    ],
    sources: {
      count: 1,
      styleLabel: "보고 있는 출처 · APA (7th ed.)",
      items: [item],
    },
    followUps: ["이 근거로 내 글에 넣을 문장을 써줘", "이 출처의 한계를 더 설명해줘"],
    feedback: null,
  };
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
    getWritingTab()?.view.path,
  );
  const source = state.includeSource && !noteUpdated && attachedImages.length === 0 ? getVisibleSource() : null;
  const summary = source && getSourceSummary(source.item);
  if (source && summary) {
    jenniUi.set({ messages: [...cur, userMsg, buildSourceReply(source.item, summary, source.summaryId)] });
    return;
  }
  const tabCtxState = aiTabContextStore.get();
  const tabSnap = getOpenTabsSnapshot(layout);
  const selectedTabPaths = resolveSelectedAiTabPaths(tabSnap, tabCtxState);
  const activeTabGroup = tabSnap.groups.find((g) => g.active) ?? null;
  const tabCtxLabel =
    selectedTabPaths.length > 0
      ? tabCtxState.mode === "active-group" && activeTabGroup
        ? `[${activeTabGroup.title}] 그룹(${selectedTabPaths.length}개 탭: ${selectedTabPaths.map((p) => p.split("/").pop()).join(", ")})`
        : `열린 탭 ${selectedTabPaths.length}개(${selectedTabPaths.map((p) => p.split("/").pop()).join(", ")})`
      : "";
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
            : tabCtxLabel
              ? `${tabCtxState.mode === "active-group" && activeTabGroup ? `[${activeTabGroup.title}] ` : ""}탭 컨텍스트 교차 분석 (더미 응답)`
              : "요청하신 내용 정리 (더미 응답)",
        paragraphs: [
          noteUpdated
            ? `좌측 Sticky 탭의 [${noteUpdated.cardTitle}] 포스트잇에 요청하신 내용을 바로 반영했습니다. 앞으로 이 문서에서 생성·검토할 때 업데이트된 내용이 자동 참조됩니다.`
            : attachedImages.length > 0
              ? `첨부하신 PDF 캡처 [${imgLabels}]${imgSnippet ? ` ("${imgSnippet}…")` : ""} 영역의 핵심 내용을 분석했습니다. 실제 AI 연결 시 캡처 이미지와 해당 페이지 텍스트가 함께 멀티모달 컨텍스트로 전달됩니다.`
              : chipNames
                ? `문장 안에 첨부하신 [${chipNames}] 컨텍스트${tabCtxLabel ? ` 및 ${tabCtxLabel}` : ""}와 요청을 함께 분석했습니다. 실제 AI 연결 시 첨부된 파일·폴더·선택 문장·불릿이 그대로 컨텍스트로 전달됩니다.`
                : tabCtxLabel
                  ? `${tabCtxLabel}을(를) 컨텍스트로 함께 묶어 "${userMsg.plainText}" 요청을 분석했습니다. 탭 그룹을 전환하거나 체크박스로 대상 탭을 바꾸면 해당 묶음 기준으로 즉시 응답 범위가 전환됩니다.`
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
