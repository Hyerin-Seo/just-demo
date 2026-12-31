/**
 * Modular contracts for the Jenni-style AI UI shell.
 * Currently backed by dummy data & local UI state so real backend/agent
 * implementations can be plugged in later without rewriting components.
 */

export interface CitationItem {
  id: string;
  inlineLabel: string;
  narrativeLabel: string;
  title: string;
  authors: string;
  venue: string;
  year: number;
  page?: string;
  type:
    | "논문"
    | "단행본"
    | "보고서"
    | "볼트 자료"
    | "PDF"
    | "이미지"
    | "동영상"
    | "웹 링크"
    | "문서"
    | "하이라이트";
  citedBy?: number;
  impactFactor?: string;
  openAccess?: boolean;
  /** True only for real academic citations (controls CITED BY / OPEN ACCESS badges) */
  isAcademic?: boolean;
  abstract: string;
  /** Exact quoted passage highlighted inside the Split Source Reader */
  citedQuote?: string;
  /** 1-based page number containing the cited passage */
  citedPage?: number;
  totalPages?: number;
  /** Optional vault file path for image/PDF/video previews */
  vaultPath?: string;
  previewKind?: "image" | "pdf" | "video" | "web" | "highlight";
  /** Origin tag when previewKind === "highlight" */
  highlightOrigin?: "user" | "ai" | "comment";
  /** Parent source label (e.g. filename · p.2 or domain) for highlights */
  sourceRef?: string;
  url?: string;
  thumbnailDataUrl?: string;
  saved?: boolean;
}

export interface ChatSourceBundle {
  count: number;
  styleLabel: string;
  items: CitationItem[];
}

export interface ChatMessageSection {
  heading?: string;
  paragraphs?: string[];
  bullets?: Array<{
    lead?: string;
    text: string;
    citationId?: string;
    /** Points at a passage of an open source; clicking it highlights that passage. */
    sourceRef?: { item: CitationItem; page: number; passageId: string; summaryId: string };
  }>;
}

export type ChatSegment =
  | { type: "text"; text: string }
  | { type: "chip"; chip: ContextChip };

export interface ChatImageAttachment {
  id: string;
  dataUrl: string;
  label: string;
  path?: string;
  page?: number;
  extractedText?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  thinkingSeconds?: number;
  plainText?: string;
  segments?: ChatSegment[];
  chips?: ContextChip[];
  images?: ChatImageAttachment[];
  sections?: ChatMessageSection[];
  sources?: ChatSourceBundle;
  followUps?: string[];
  feedback?: "up" | "down" | null;
  createdAt: string;
}

export interface ChatHistoryEntry {
  id: string;
  title: string;
  updatedAt: string;
  preview: string;
}

export interface ContextChip {
  id: string;
  label: string;
  kind: "current-doc" | "vault-file" | "pdf" | "folder" | "selection" | "bullet" | "quote";
  path?: string;
  /** Line anchor like "#L35" or "#L12-18" for editor selections. */
  lineRange?: string;
  /** Full path or full quoted snippet shown on hover tooltip. */
  detail?: string;
  /** Persistent highlight character range inside `.md` editor while chip is attached. */
  from?: number;
  to?: number;
  /** Persistent highlight bullet node IDs inside `.outline` while chip is attached. */
  nodeIds?: string[];
}

export interface ReviewCategory {
  id: string;
  title: string;
  description: string;
  status: "idle" | "scanning" | "ok" | "issues";
  lastRun?: string;
  issueCount?: number;
  summary?: string;
}

export interface GhostSuggestion {
  visible: boolean;
  authorLabel: string;
  text: string;
  citationLabel?: string;
}

export interface AiEditRequest {
  selectedText: string;
  anchorRect?: { top: number; left: number };
}

export interface SelectionBarState {
  text: string;
  words: number;
  top: number;
  left: number;
}
