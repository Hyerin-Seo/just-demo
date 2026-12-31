import type { OutlineNode } from "@vibe/outliner/core";
import { notice } from "@just-demo/ui";
import { createStore, getWritingTab, layout, vault, visibleTabs } from "../app/store";
import { DUMMY_CITATIONS } from "./dummy-data";
import {
  CITATION_TEST_MD_PATH,
  OUTLINE_TEST_PATH,
  createCitationTestLibrarySeed,
} from "./citation-test-seed";
import { createVibeDocsLibrarySeed, VIBE_DOCS_REPORT_PATH } from "./vibe-docs-report";
import {
  createParisHighlightSeed,
  createParisLibrarySeed,
  PARIS_BLOG_PATH,
  PARIS_OUTLINE_PATH,
} from "./paris-travel-seed";

export type DocLibraryKind =
  | "citation"
  | "web"
  | "pdf"
  | "note"
  | "outline"
  | "image"
  | "video"
  | "file"
  | "highlight";

export type HighlightOrigin = "user" | "ai" | "comment";

export interface DocLibraryItem {
  id: string;
  kind: DocLibraryKind;
  title: string;
  /** Text inserted into Markdown when clicking "+ 본문에 삽입" & used for matching */
  insertText: string;
  meta: string;
  excerpt: string;
  path?: string;
  url?: string;
  citationId?: string;
  selectedForAi: boolean;
  /** When true, stays in candidate state (legacy compatibility) */
  isCandidate?: boolean;
  /** Where this highlight/clip came from ("user" = 내 밑줄, "ai" = AI 발췌, "comment" = 코멘트 근거) */
  origin?: HighlightOrigin;
  /** Parent source label (e.g. "파리_4박5일_미술관_동선_가이드.pdf · p.2") */
  sourceRef?: string;
  /** 1-based page number for PDF jump */
  page?: number;
  /** Cropped PNG thumbnail data URL for PDF area / image / video frame harvests */
  thumbnailDataUrl?: string;
  /** Video/audio timestamp in seconds for media frame harvests */
  timestampSec?: number;
}

interface DocLibraryState {
  byDoc: Record<string, DocLibraryItem[]>;
}

const STORAGE_KEY = "just-demo:doc-library:v1";
const DEMO_DOC_PATH = "시대별 서양 미술 작품을 통한 서양 문화와 역사의 분석.md";

function createDemoSeed(): DocLibraryItem[] {
  const fromCit = (id: string, selectedForAi: boolean): DocLibraryItem => {
    const c = DUMMY_CITATIONS[id];
    return {
      id: `lib-${id}`,
      kind: "citation",
      title: c.narrativeLabel,
      insertText: c.inlineLabel,
      meta: `${c.venue} · ${c.year}`,
      excerpt: `${c.title} — ${c.abstract}`,
      citationId: c.id,
      selectedForAi,
    };
  };

  return [
    fromCit("baejh-2015", true),
    fromCit("gorin-2025", true),
    fromCit("liu-chen-2025", true),
    fromCit("cooper-2025", false),
    fromCit("stamos-2024", false),
    fromCit("haward-2018", false),
    fromCit("gaimster-2012", false),
    {
      id: "lib-vault-pdf",
      kind: "pdf",
      title: "레퍼런스 논문.pdf",
      insertText: "[[레퍼런스 논문.pdf]]",
      meta: "볼트 PDF · 3. 자료",
      excerpt: "서양 미술사 시대 구분과 도상 해석 방법론이 정리된 원문 PDF 참고 자료입니다.",
      path: "3. 자료/레퍼런스 논문.pdf",
      selectedForAi: true,
    },
    {
      id: "lib-vault-outline",
      kind: "outline",
      title: "목차.outline",
      insertText: "[[목차.outline]]",
      meta: "볼트 아웃라인 · 3. 자료",
      excerpt: "서론–문헌 검토–연구 방법론–결과–논의–결론 초안 뼈대와 미러 불릿 모음입니다.",
      path: "3. 자료/목차.outline",
      selectedForAi: false,
    },
  ];
}

function loadState(): Record<string, DocLibraryItem[]> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        const map = parsed as Record<string, DocLibraryItem[]>;
        let dirty = false;
        if (!map[VIBE_DOCS_REPORT_PATH]) {
          map[VIBE_DOCS_REPORT_PATH] = createVibeDocsLibrarySeed();
          dirty = true;
        }
        if (!map[PARIS_OUTLINE_PATH] || map[PARIS_OUTLINE_PATH].length === 0) {
          map[PARIS_OUTLINE_PATH] = createParisLibrarySeed(PARIS_OUTLINE_PATH);
          dirty = true;
        }
        if (!map[PARIS_BLOG_PATH] || map[PARIS_BLOG_PATH].length === 0) {
          map[PARIS_BLOG_PATH] = createParisLibrarySeed(PARIS_BLOG_PATH);
          dirty = true;
        }
        if (!map[CITATION_TEST_MD_PATH] || map[CITATION_TEST_MD_PATH].length === 0) {
          map[CITATION_TEST_MD_PATH] = createCitationTestLibrarySeed();
          dirty = true;
        }
        if (!map[OUTLINE_TEST_PATH] || map[OUTLINE_TEST_PATH].length === 0) {
          map[OUTLINE_TEST_PATH] = createCitationTestLibrarySeed();
          dirty = true;
        }
        // One-time seed of realistic highlights for Paris demo docs
        const HL_SEED_KEY = "just-demo:paris-hl-seed:v1";
        if (!localStorage.getItem(HL_SEED_KEY)) {
          for (const p of [PARIS_OUTLINE_PATH, PARIS_BLOG_PATH]) {
            const list = map[p] ?? [];
            if (!list.some((it) => it.kind === "highlight")) {
              map[p] = [...list, ...createParisHighlightSeed()];
              dirty = true;
            }
          }
          localStorage.setItem(HL_SEED_KEY, "1");
        }
        if (dirty) saveState(map);
        return map;
      }
    }
  } catch {
    /* ignore */
  }
  const seeded = {
    [DEMO_DOC_PATH]: createDemoSeed(),
    [VIBE_DOCS_REPORT_PATH]: createVibeDocsLibrarySeed(),
    [PARIS_OUTLINE_PATH]: createParisLibrarySeed(PARIS_OUTLINE_PATH),
    [PARIS_BLOG_PATH]: createParisLibrarySeed(PARIS_BLOG_PATH),
    [CITATION_TEST_MD_PATH]: createCitationTestLibrarySeed(),
    [OUTLINE_TEST_PATH]: createCitationTestLibrarySeed(),
  };
  saveState(seeded);
  return seeded;
}

function saveState(byDoc: Record<string, DocLibraryItem[]>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(byDoc));
  } catch {
    /* ignore */
  }
}

export const docLibraryStore = createStore<DocLibraryState>({
  byDoc: loadState(),
});

function updateDocItems(docPath: string, updater: (cur: DocLibraryItem[]) => DocLibraryItem[]) {
  const curMap = docLibraryStore.get().byDoc;
  const curList = curMap[docPath] ?? [];
  const nextMap = { ...curMap, [docPath]: updater(curList) };
  saveState(nextMap);
  docLibraryStore.set({ byDoc: nextMap });
}

export function getDocLibraryItems(docPath: string): DocLibraryItem[] {
  return docLibraryStore.get().byDoc[docPath] ?? [];
}

export function toggleDocLibraryAiSelect(docPath: string, itemId: string) {
  updateDocItems(docPath, (list) =>
    list.map((it) => (it.id === itemId ? { ...it, selectedForAi: !it.selectedForAi } : it)),
  );
}

export function setAllDocLibraryAiSelect(docPath: string, selected: boolean) {
  updateDocItems(docPath, (list) => list.map((it) => ({ ...it, selectedForAi: selected })));
}

export function addDocLibraryItem(docPath: string, item: Omit<DocLibraryItem, "id">): DocLibraryItem {
  const created: DocLibraryItem = {
    ...item,
    id: `lib-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  };
  updateDocItems(docPath, (list) => {
    if (created.isCandidate) {
      if (list.some((x) => x.title === created.title && x.isCandidate)) {
        return list;
      }
      return [created, ...list];
    }
    if (created.kind === "highlight") {
      // Allow multiple highlights/clips from the same PDF/image/video/doc; only skip exact duplicates.
      if (
        !created.thumbnailDataUrl &&
        list.some(
          (x) =>
            x.kind === "highlight" &&
            x.excerpt === created.excerpt &&
            (x.sourceRef ?? "") === (created.sourceRef ?? ""),
        )
      ) {
        return list;
      }
      return [created, ...list];
    }
    if (
      list.some(
        (x) =>
          x.kind !== "highlight" &&
          (x.insertText === created.insertText ||
            (created.path && x.path === created.path) ||
            (created.url && x.url === created.url)),
      )
    ) {
      return list;
    }
    return [created, ...list];
  });
  return created;
}

/** Shared target-library session across PDF, Image, Video, Web, and AI managers. */
export interface HarvestSessionState {
  targetDocPath: string | null;
  /** True when user clicked "열어서 발췌하기" from a specific document's Library tab. */
  pinned: boolean;
}

export const harvestSessionStore = createStore<HarvestSessionState>({
  targetDocPath: null,
  pinned: false,
});

export function setHarvestTarget(docPath: string | null, pinned = false) {
  harvestSessionStore.set({ targetDocPath: docPath, pinned });
}

/** Persistent visual highlight marks rendered directly over PDF / Image / Media / Web (Readwise + Heptabase spec). */
export type PdfHighlightColor = "yellow" | "green" | "blue" | "pink";

export interface PdfHighlightRectPct {
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

export interface PdfHighlightMark {
  id: string;
  pdfPath: string;
  page: number;
  rects: PdfHighlightRectPct[];
  color?: PdfHighlightColor;
  targetDocPath?: string;
  title?: string;
  excerpt: string;
  thumbnailDataUrl?: string;
  /** Readwise inline note (N) */
  note?: string;
  /** Readwise tags & action tags e.g. ".h1", ".c1", "핵심" (T) */
  tags?: string[];
  /** Readwise favorite star */
  favorited?: boolean;
  /** Media source type */
  mediaKind?: "pdf" | "image" | "video" | "audio" | "web" | "doc" | "voice" | "note";
  /** Video/Audio timestamp seconds & formatted label */
  timestampSec?: number;
  timestampLabel?: string;
  /** Web highlight source URL */
  url?: string;
  /** Ghostreader / Fabric AI generated note */
  ghostreaderNote?: string;
  /** Fabric Self-Organizing AI auto-assigned Space (no manual folders/tags needed) */
  aiSpace?: string;
  /** Fabric AI auto-generated 1-line semantic summary */
  aiSummary?: string;
  /** Fabric AI auto-extracted semantic keywords (hidden index for smart search & Related) */
  aiKeywords?: string[];
  /** Brief live pulse while AI classifies a newly captured highlight */
  aiOrganizing?: boolean;
  createdAt?: number;
}

export const HARVEST_CLIP_MIME = "application/x-vibe-harvest-clip";

export interface HarvestClipDragPayload {
  kind: "highlight" | "pdf" | "image" | "video" | "web" | "note" | "outline";
  title: string;
  excerpt: string;
  insertText: string;
  path?: string;
  url?: string;
  page?: number;
  sourceRef?: string;
  thumbnailDataUrl?: string;
  color?: PdfHighlightColor;
}

let activeHarvestDrag: HarvestClipDragPayload | null = null;

export function setActiveHarvestDrag(payload: HarvestClipDragPayload | null) {
  activeHarvestDrag = payload;
}

export function getActiveHarvestDrag(): HarvestClipDragPayload | null {
  return activeHarvestDrag;
}

export function clearActiveHarvestDrag() {
  activeHarvestDrag = null;
}

export function readHarvestDragPayload(dt: DataTransfer | null | undefined): HarvestClipDragPayload | null {
  if (activeHarvestDrag) return activeHarvestDrag;
  if (!dt) return null;
  try {
    const raw = dt.getData(HARVEST_CLIP_MIME);
    if (raw) return JSON.parse(raw) as HarvestClipDragPayload;
  } catch {
    /* ignore */
  }
  return null;
}

export function hasHarvestDrag(dt: DataTransfer | null | undefined): boolean {
  if (activeHarvestDrag) return true;
  if (!dt) return false;
  return Array.from(dt.types).includes(HARVEST_CLIP_MIME);
}

/** Save a cropped PNG data URL into the vault so `.outline` / `.md` can embed it natively. */
export function saveClipImageToVault(dataUrl: string, baseName: string): string | null {
  if (!dataUrl.startsWith("data:image/")) return null;
  const safe = baseName.replace(/[\\/:*?"<>|]/g, "_").slice(0, 36) || "clip";
  const folder = "attachments";
  if (!vault.getFolderByPath(folder)) {
    vault.createFolder(folder);
  }
  const stamp = Date.now().toString(36);
  const filePath = `${folder}/${safe}-${stamp}.png`;
  const created = vault.create(filePath, dataUrl);
  return created?.path ?? null;
}

import {
  READWISE_SEED_DOC_NOTES,
  READWISE_SEED_HIGHLIGHTS,
} from "./readwise-test-seed";

const PDF_HL_KEY = "just-demo:pdf-highlights:v1";
const PDF_HL_SEED_FLAG = "just-demo:rw-hl-seeded:v2";

function loadPdfHighlights(): PdfHighlightMark[] {
  let existing: PdfHighlightMark[] = [];
  try {
    const raw = localStorage.getItem(PDF_HL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) existing = parsed as PdfHighlightMark[];
    }
  } catch {
    /* ignore */
  }
  try {
    if (!localStorage.getItem(PDF_HL_SEED_FLAG)) {
      const haveIds = new Set(existing.map((m) => m.id));
      const merged = [
        ...existing,
        ...READWISE_SEED_HIGHLIGHTS.filter((s) => !haveIds.has(s.id)),
      ];
      localStorage.setItem(PDF_HL_KEY, JSON.stringify(merged));
      localStorage.setItem(PDF_HL_SEED_FLAG, "1");
      return merged;
    }
  } catch {
    /* ignore */
  }
  return existing;
}

function persistPdfHighlights(marks: PdfHighlightMark[]) {
  try {
    localStorage.setItem(PDF_HL_KEY, JSON.stringify(marks));
  } catch {
    /* ignore */
  }
  pdfHighlightStore.set({ marks });
}

export const pdfHighlightStore = createStore<{ marks: PdfHighlightMark[] }>({
  marks: loadPdfHighlights(),
});

/* ------------------------------------------------------------------ */
/* Fabric.so × Mymind Self-Organizing AI Engine (Zero-Tag)            */
/* ------------------------------------------------------------------ */

export const FABRIC_SPACES = [
  "여행 · 동선",
  "시각 레퍼런스",
  "미술사 · 논문",
  "제품 · 리서치",
  "빠른 메모",
] as const;

export function autoClassifyHighlight(
  mark: Pick<PdfHighlightMark, "excerpt" | "title" | "note" | "pdfPath" | "mediaKind" | "url">,
): { aiSpace: string; aiSummary: string; aiKeywords: string[] } {
  const blob = `${mark.title ?? ""} ${mark.excerpt} ${mark.note ?? ""} ${mark.pdfPath} ${mark.url ?? ""}`.toLowerCase();

  let aiSpace = "빠른 메모";
  if (mark.mediaKind === "image" || mark.mediaKind === "video" || /사진|이미지|에펠탑|구도|크루아상|타임랩스|영상|시각/.test(blob)) {
    aiSpace = "시각 레퍼런스";
  } else if (/파리|루브르|오르세|센강|마레|여행|동선|야간|개장|일정|베이커리/.test(blob)) {
    aiSpace = "여행 · 동선";
  } else if (/미술|서양|르네상스|논문|문헌|연구|양식|사료|회화|인용/.test(blob)) {
    aiSpace = "미술사 · 논문";
  } else if (/fabric|readwise|outline|스펙|기획|설계|로드맵|아키텍처|워크스페이스|ai|커널/.test(blob)) {
    aiSpace = "제품 · 리서치";
  }

  const rawTokens = blob
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !/^(있는|하는|대한|통한|위한|에서|으로|합니다|입니다|있습니다|the|and|for|with|that|this)$/i.test(w));
  const aiKeywords = [...new Set(rawTokens)].slice(0, 8);

  const clean = (mark.excerpt || mark.title || "").replace(/\s+/g, " ").trim();
  const aiSummary =
    clean.length > 54
      ? `${clean.slice(0, 52)}…`
      : clean || "AI가 핵심 맥락을 인덱싱했습니다.";

  return { aiSpace, aiSummary, aiKeywords };
}

export function ensureHighlightClassified(m: PdfHighlightMark): PdfHighlightMark {
  if (m.aiSpace && m.aiKeywords?.length) return m;
  const cls = autoClassifyHighlight(m);
  return {
    ...m,
    aiSpace: m.aiSpace || cls.aiSpace,
    aiSummary: m.aiSummary || cls.aiSummary,
    aiKeywords: m.aiKeywords?.length ? m.aiKeywords : cls.aiKeywords,
  };
}

export function addPdfHighlightMark(mark: Omit<PdfHighlightMark, "id">): PdfHighlightMark {
  const cls = autoClassifyHighlight(mark);
  const created: PdfHighlightMark = {
    color: readwisePrefsStore.get().defaultColor ?? "yellow",
    createdAt: Date.now(),
    tags: [],
    aiSpace: cls.aiSpace,
    aiSummary: cls.aiSummary,
    aiKeywords: cls.aiKeywords,
    aiOrganizing: true,
    ...mark,
    id: `pdfhl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  };
  persistPdfHighlights([...pdfHighlightStore.get().marks, created]);
  window.setTimeout(() => {
    persistPdfHighlights(
      pdfHighlightStore.get().marks.map((m) => (m.id === created.id ? { ...m, aiOrganizing: false } : m)),
    );
  }, 360);
  return created;
}

/** Fabric 1-second zero-structure Quick Capture (text note, voice-to-text, or web link). */
export function addFabricQuickCapture(input: {
  kind: "note" | "voice" | "web";
  text: string;
  url?: string;
}): PdfHighlightMark {
  const text = input.text.trim();
  const isUrl = input.kind === "web" || /^https?:\/\//i.test(text);
  const url = input.url || (isUrl ? text : undefined);
  const pdfPath = url || (input.kind === "voice" ? "음성 메모 (Fabric)" : "빠른 메모 (Fabric)");
  return addPdfHighlightMark({
    pdfPath,
    page: 1,
    rects: [],
    mediaKind: isUrl ? "web" : input.kind,
    url,
    title:
      input.kind === "voice"
        ? `음성 받아쓰기 · ${text.slice(0, 32)}`
        : isUrl
          ? url!.replace(/^https?:\/\/(www\.)?/, "").slice(0, 42)
          : text.slice(0, 48),
    excerpt: text,
  });
}

/** Fabric × Mymind natural-language semantic search across highlights. */
export function smartSearchHighlights(marks: PdfHighlightMark[], rawQuery: string): PdfHighlightMark[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return marks;

  const wantImage = /사진|이미지|그림|캡처|image|photo/.test(q);
  const wantVideo = /영상|동영상|비디오|타임스탬프|video|mp4/.test(q);
  const wantVoice = /음성|녹음|보이스|voice|audio/.test(q);
  const wantPdf = /pdf|피디에프|논문|가이드/.test(q);
  const wantWeb = /웹|링크|사이트|web|http/.test(q);
  const wantFav = /즐겨찾기|중요|별표|star|fav/.test(q);
  const wantColor: PdfHighlightColor | null =
    /노란|노랑|yellow/.test(q)
      ? "yellow"
      : /초록|녹색|green/.test(q)
        ? "green"
        : /파란|파랑|blue/.test(q)
          ? "blue"
          : /분홍|핑크|pink/.test(q)
            ? "pink"
            : null;

  const intentWords =
    /^(사진|이미지|그림|캡처|영상|동영상|비디오|음성|녹음|pdf|피디에프|웹|링크|즐겨찾기|중요|노란|노랑|초록|파란|파랑|분홍|핑크|찾아줘|보여줘|최근|저장한|지난번|그)$/i;
  const contentTokens = q
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !intentWords.test(t));

  return marks.filter((raw) => {
    const m = ensureHighlightClassified(raw);
    if (wantFav && !m.favorited) return false;
    if (wantColor && (m.color ?? "yellow") !== wantColor) return false;
    if (wantImage && m.mediaKind !== "image" && !m.thumbnailDataUrl) return false;
    if (wantVideo && m.mediaKind !== "video") return false;
    if (wantVoice && m.mediaKind !== "voice" && m.mediaKind !== "audio") return false;
    if (wantPdf && m.mediaKind !== "pdf" && !m.pdfPath.toLowerCase().endsWith(".pdf")) return false;
    if (wantWeb && m.mediaKind !== "web" && !m.url) return false;

    if (contentTokens.length === 0) return true;
    const hay = `${m.title ?? ""} ${m.excerpt} ${m.note ?? ""} ${m.aiSpace ?? ""} ${m.aiSummary ?? ""} ${(m.aiKeywords ?? []).join(" ")} ${(m.tags ?? []).join(" ")} ${m.pdfPath}`.toLowerCase();
    return contentTokens.some((tok) => hay.includes(tok));
  });
}

export interface RelatedConnectionItem {
  id: string;
  kind: "highlight" | "file";
  title: string;
  snippet: string;
  path?: string;
  mark?: PdfHighlightMark;
  reason: string;
  score: number;
}

/** Sublime × Anara cross-document Related Connections finder. */
export function findRelatedItems(target: PdfHighlightMark, allMarks: PdfHighlightMark[]): RelatedConnectionItem[] {
  const src = ensureHighlightClassified(target);
  const srcKeywords = new Set(src.aiKeywords ?? []);
  const results: RelatedConnectionItem[] = [];

  // 1. Related highlights
  for (const raw of allMarks) {
    if (raw.id === src.id) continue;
    const cand = ensureHighlightClassified(raw);
    let score = 0;
    const shared: string[] = [];
    if (cand.aiSpace && cand.aiSpace === src.aiSpace) score += 3;
    if (cand.pdfPath === src.pdfPath) score += 1;
    for (const kw of cand.aiKeywords ?? []) {
      if (srcKeywords.has(kw)) {
        score += 2;
        shared.push(kw);
      }
    }
    if (score >= 3) {
      results.push({
        id: `rel-hl-${cand.id}`,
        kind: "highlight",
        title: cand.title || cand.excerpt.slice(0, 44),
        snippet: cand.excerpt.slice(0, 90),
        path: cand.pdfPath,
        mark: cand,
        reason: shared.length > 0 ? `공통 맥락: ${shared.slice(0, 2).join(", ")}` : `같은 스페이스 · ${cand.aiSpace}`,
        score,
      });
    }
  }

  // 2. Related vault files (.md, .outline, .pdf, image)
  for (const f of vault.getFiles()) {
    if (f.path === src.pdfPath) continue;
    if (!["md", "outline", "pdf", "jpg", "jpeg", "png", "mp4"].includes(f.extension.toLowerCase())) continue;
    const fileHay = `${f.basename} ${f.path}`.toLowerCase();
    const shared: string[] = [];
    let score = 0;
    for (const kw of srcKeywords) {
      if (fileHay.includes(kw)) {
        score += 2;
        shared.push(kw);
      }
    }
    if (src.aiSpace === "여행 · 동선" && /파리|여행/.test(fileHay)) score += 2;
    if (src.aiSpace === "미술사 · 논문" && /미술|논문|레퍼런스/.test(fileHay)) score += 2;
    if (src.aiSpace === "제품 · 리서치" && /vibedoc|fabric|readwise|각주|아웃라인/.test(fileHay)) score += 2;
    if (score >= 2) {
      results.push({
        id: `rel-file-${f.path}`,
        kind: "file",
        title: f.name,
        snippet: f.path,
        path: f.path,
        reason: shared.length > 0 ? `볼트 문서 연결: ${shared.slice(0, 2).join(", ")}` : `${src.aiSpace} 관련 볼트 파일`,
        score,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 4);
}

/** Synthesize multiple selected highlights into a clean Markdown draft block (Kortex × Jenni). */
export function synthesizeHighlightsToMarkdown(marks: PdfHighlightMark[]): string {
  const bySpace = new Map<string, PdfHighlightMark[]>();
  for (const raw of marks) {
    const m = ensureHighlightClassified(raw);
    const sp = m.aiSpace || "정리된 근거";
    bySpace.set(sp, [...(bySpace.get(sp) ?? []), m]);
  }
  const out: string[] = [`## AI 합성 초안 (${marks.length}개 하이라이트 기반)`, ""];
  for (const [space, list] of bySpace.entries()) {
    out.push(`### ${space}`, "");
    for (const m of list) {
      const srcName = m.pdfPath.split("/").pop() ?? m.pdfPath;
      const loc = m.timestampLabel ? ` ${m.timestampLabel}` : m.mediaKind === "pdf" ? ` p.${m.page}` : "";
      out.push(`- ${m.excerpt} (${srcName}${loc})`);
      if (m.note?.trim()) out.push(`  - 메모: ${m.note.trim()}`);
    }
    out.push("");
  }
  return out.join("\n").trim() + "\n";
}

export function updatePdfHighlightColor(id: string, color: PdfHighlightColor) {
  persistPdfHighlights(
    pdfHighlightStore.get().marks.map((m) => (m.id === id ? { ...m, color } : m)),
  );
}

export function updatePdfHighlightMark(
  id: string,
  patch: Partial<
    Pick<
      PdfHighlightMark,
      "rects" | "thumbnailDataUrl" | "color" | "title" | "excerpt" | "note" | "tags" | "favorited" | "ghostreaderNote"
    >
  >,
) {
  persistPdfHighlights(
    pdfHighlightStore.get().marks.map((m) => (m.id === id ? { ...m, ...patch } : m)),
  );
}

export function removePdfHighlightMark(id: string) {
  persistPdfHighlights(pdfHighlightStore.get().marks.filter((m) => m.id !== id));
}

/* ------------------------------------------------------------------ */
/* Readwise Preferences, Inline Tagging, Action Tags & Concatenation  */
/* ------------------------------------------------------------------ */

export interface ReadwisePrefsState {
  autoHighlight: boolean;
  notebookOpen: boolean;
  defaultColor: PdfHighlightColor;
  docNotesByPath: Record<string, string>;
}

const READWISE_PREFS_KEY = "just-demo:readwise-prefs:v1";

function loadReadwisePrefs(): ReadwisePrefsState {
  try {
    const raw = localStorage.getItem(READWISE_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ReadwisePrefsState>;
      return {
        autoHighlight: Boolean(parsed.autoHighlight),
        notebookOpen: Boolean(parsed.notebookOpen),
        defaultColor: parsed.defaultColor ?? "yellow",
        docNotesByPath: {
          ...READWISE_SEED_DOC_NOTES,
          ...(parsed.docNotesByPath && typeof parsed.docNotesByPath === "object" ? parsed.docNotesByPath : {}),
        },
      };
    }
  } catch {
    /* ignore */
  }
  return {
    autoHighlight: false,
    notebookOpen: false,
    defaultColor: "yellow",
    docNotesByPath: { ...READWISE_SEED_DOC_NOTES },
  };
}

function saveReadwisePrefs(state: ReadwisePrefsState) {
  try {
    localStorage.setItem(READWISE_PREFS_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export const readwisePrefsStore = createStore<ReadwisePrefsState>(loadReadwisePrefs());

export function setReadwisePrefs(patch: Partial<ReadwisePrefsState>) {
  const next = { ...readwisePrefsStore.get(), ...patch };
  readwisePrefsStore.set(next);
  saveReadwisePrefs(next);
}

export function setReadwiseDocNote(path: string, note: string) {
  const cur = readwisePrefsStore.get();
  const nextMap = { ...cur.docNotesByPath, [path]: note };
  setReadwisePrefs({ docNotesByPath: nextMap });
}

export function normalizeReadwiseTag(raw: string): string {
  const t = raw.trim();
  if (!t) return "";
  if (/^\.(h[1-3]|c[1-9]\d*|qa|trivia)$/i.test(t)) return t.toLowerCase();
  return t.replace(/^[#.]+/, "").trim();
}

/**
 * Readwise Inline Tagging parser (docs.readwise.io/highlights/docs):
 * - A line starting with `.h1`, `.h2`, `.h3`, `.c1`..`.c9`, `.tag`, or `#tag` tokens extracts tags.
 * - Regular note text on the same/subsequent lines is preserved cleanly.
 */
export function parseReadwiseInlineNote(rawNote: string): { cleanNote: string; extractedTags: string[] } {
  const extracted = new Set<string>();
  const keptLines: string[] = [];
  for (const line of rawNote.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      keptLines.push("");
      continue;
    }
    const tokens = trimmed.split(/\s+/);
    const allTagTokens = tokens.every((tok) => /^(\.[a-zA-Z0-9가-힣_-]+|#[a-zA-Z0-9가-힣_-]+)$/.test(tok));
    if (allTagTokens) {
      for (const tok of tokens) {
        const norm = normalizeReadwiseTag(tok);
        if (norm) extracted.add(norm);
      }
      continue;
    }
    // Extract inline action tags or #tags mixed in text
    for (const m of trimmed.matchAll(/(?:^|\s)(\.h[1-3]|\.c[1-9]\d*|#[a-zA-Z0-9가-힣_-]+)/g)) {
      const norm = normalizeReadwiseTag(m[1]);
      if (norm) extracted.add(norm);
    }
    keptLines.push(line);
  }
  return {
    cleanNote: keptLines.join("\n").trim(),
    extractedTags: [...extracted],
  };
}

export function updateHighlightNote(id: string, rawNote: string) {
  const { cleanNote, extractedTags } = parseReadwiseInlineNote(rawNote);
  persistPdfHighlights(
    pdfHighlightStore.get().marks.map((m) => {
      if (m.id !== id) return m;
      const mergedTags = [...new Set([...(m.tags ?? []), ...extractedTags])];
      return { ...m, note: cleanNote, tags: mergedTags };
    }),
  );
}

export function addHighlightTag(id: string, rawTag: string) {
  const norm = normalizeReadwiseTag(rawTag);
  if (!norm) return;
  persistPdfHighlights(
    pdfHighlightStore.get().marks.map((m) => {
      if (m.id !== id) return m;
      const cur = m.tags ?? [];
      if (cur.includes(norm)) return m;
      return { ...m, tags: [...cur, norm] };
    }),
  );
}

export function removeHighlightTag(id: string, tag: string) {
  persistPdfHighlights(
    pdfHighlightStore.get().marks.map((m) =>
      m.id === id ? { ...m, tags: (m.tags ?? []).filter((t) => t !== tag) } : m,
    ),
  );
}

export function toggleHighlightFavorite(id: string) {
  persistPdfHighlights(
    pdfHighlightStore.get().marks.map((m) => (m.id === id ? { ...m, favorited: !m.favorited } : m)),
  );
}

export type GhostreaderAction = "summarize" | "explain" | "qa" | "define";

export function runGhostreaderOnHighlight(id: string, action: GhostreaderAction): string | null {
  const mark = pdfHighlightStore.get().marks.find((m) => m.id === id);
  if (!mark) return null;
  const snippet = (mark.excerpt || mark.title || "선택 영역").slice(0, 72);
  let generated = "";
  if (action === "summarize") {
    generated = `[Ghostreader 요약] 핵심 요지: "${snippet}" — 주요 주장과 근거를 한 문장으로 압축해 본문 인용 시 바로 활용할 수 있습니다.`;
  } else if (action === "explain") {
    generated = `[Ghostreader 쉬운 설명] "${snippet}"은(는) 맥락상 앞선 전제를 구체화하는 핵심 구절로, 비전공자 독자도 이해할 수 있게 사례와 함께 풀어 쓰기 좋습니다.`;
  } else if (action === "qa") {
    generated = `[Ghostreader Q&A]\nQ: 이 발췌("${snippet.slice(0, 32)}…")가 뒷받침하는 핵심 논점은 무엇인가?\nA: 원문의 핵심 주장과 실증 근거를 직접 연결해 논리적 타당성을 입증합니다.`;
  } else {
    generated = `[Ghostreader 용어·개념 정리] "${snippet.slice(0, 36)}…"에서 등장하는 핵심 개념을 본문 맥락에 맞게 정의하고 비교 기준을 정리했습니다.`;
  }
  const extraTag = action === "qa" ? ".qa" : null;
  persistPdfHighlights(
    pdfHighlightStore.get().marks.map((m) => {
      if (m.id !== id) return m;
      const tags = extraTag && !(m.tags ?? []).includes(extraTag) ? [...(m.tags ?? []), extraTag] : m.tags;
      return { ...m, ghostreaderNote: generated, tags };
    }),
  );
  return generated;
}

export function getHeadingLevelFromTags(tags?: string[]): 1 | 2 | 3 | null {
  if (!tags?.length) return null;
  if (tags.includes(".h1")) return 1;
  if (tags.includes(".h2")) return 2;
  if (tags.includes(".h3")) return 3;
  return null;
}

export function getConcatOrderFromTags(tags?: string[]): number | null {
  if (!tags?.length) return null;
  for (const t of tags) {
    const m = t.match(/^\.c(\d+)$/i);
    if (m) return Number(m[1]);
  }
  return null;
}

export interface CompiledReadwiseHighlight {
  id: string;
  primaryMark: PdfHighlightMark;
  sourceMarks: PdfHighlightMark[];
  excerpt: string;
  note: string;
  tags: string[];
  headingLevel: 1 | 2 | 3 | null;
  isConcatenated: boolean;
}

/**
 * Compile highlights using Readwise Action Tag rules:
 * - `.h1`/`.h2`/`.h3` marks become hierarchical headings.
 * - `.c1`, `.c2`, `.c3`... sequences merge into a single highlight joined with ` … `.
 */
export function compileReadwiseHighlights(
  marks: PdfHighlightMark[],
  opts: { mergeConcat?: boolean } = { mergeConcat: true },
): CompiledReadwiseHighlight[] {
  const sorted = [...marks].sort((a, b) => {
    if (a.page !== b.page) return a.page - b.page;
    if ((a.timestampSec ?? 0) !== (b.timestampSec ?? 0)) return (a.timestampSec ?? 0) - (b.timestampSec ?? 0);
    return (a.createdAt ?? 0) - (b.createdAt ?? 0);
  });

  if (opts.mergeConcat === false) {
    return sorted.map((m) => ({
      id: m.id,
      primaryMark: m,
      sourceMarks: [m],
      excerpt: m.excerpt,
      note: m.note ?? "",
      tags: m.tags ?? [],
      headingLevel: getHeadingLevelFromTags(m.tags),
      isConcatenated: false,
    }));
  }

  const out: CompiledReadwiseHighlight[] = [];
  let pendingConcat: PdfHighlightMark[] = [];

  const flushConcat = () => {
    if (pendingConcat.length === 0) return;
    const ordered = [...pendingConcat].sort(
      (a, b) => (getConcatOrderFromTags(a.tags) ?? 99) - (getConcatOrderFromTags(b.tags) ?? 99),
    );
    const first = ordered[0];
    const joinedExcerpt = ordered.map((m) => m.excerpt.trim()).filter(Boolean).join(" … ");
    const joinedNote = ordered.map((m) => (m.note ?? "").trim()).filter(Boolean).join("\n");
    const mergedTags = [
      ...new Set(ordered.flatMap((m) => (m.tags ?? []).filter((t) => !/^\.c\d+$/i.test(t)))),
    ];
    out.push({
      id: ordered.map((m) => m.id).join("+"),
      primaryMark: first,
      sourceMarks: ordered,
      excerpt: joinedExcerpt,
      note: joinedNote,
      tags: mergedTags,
      headingLevel: null,
      isConcatenated: ordered.length > 1,
    });
    pendingConcat = [];
  };

  for (const m of sorted) {
    const cOrder = getConcatOrderFromTags(m.tags);
    if (cOrder !== null) {
      if (cOrder === 1 && pendingConcat.length > 0) flushConcat();
      pendingConcat.push(m);
      continue;
    }
    flushConcat();
    out.push({
      id: m.id,
      primaryMark: m,
      sourceMarks: [m],
      excerpt: m.excerpt,
      note: m.note ?? "",
      tags: m.tags ?? [],
      headingLevel: getHeadingLevelFromTags(m.tags),
      isConcatenated: false,
    });
  }
  flushConcat();
  return out;
}

/** Export highlights in Readwise-to-Obsidian Markdown format. */
export function exportHighlightsToMarkdown(
  docTitle: string,
  marks: PdfHighlightMark[],
  docNote?: string,
): string {
  const compiled = compileReadwiseHighlights(marks, { mergeConcat: true });
  const lines: string[] = [`# ${docTitle} — Highlights`, ""];
  if (docNote?.trim()) {
    lines.push("## Document Note", docNote.trim(), "");
  }
  for (const item of compiled) {
    if (item.headingLevel) {
      const hashes = "#".repeat(Math.min(4, item.headingLevel + 1));
      lines.push(`${hashes} ${item.excerpt}`, "");
      continue;
    }
    const loc = item.primaryMark.timestampLabel
      ? `(${item.primaryMark.timestampLabel})`
      : item.primaryMark.page > 0 && item.primaryMark.mediaKind !== "image" && item.primaryMark.mediaKind !== "web"
        ? `(p.${item.primaryMark.page})`
        : "";
    lines.push(`> ${item.excerpt}${loc ? ` ${loc}` : ""}`);
    if (item.note.trim()) {
      lines.push(`- **Note**: ${item.note.trim()}`);
    }
    if (item.primaryMark.ghostreaderNote) {
      lines.push(`- **Ghostreader**: ${item.primaryMark.ghostreaderNote.replace(/\n/g, " ")}`);
    }
    const visibleTags = item.tags.filter((t) => !/^\.(h[1-3]|c\d+)$/i.test(t));
    if (visibleTags.length > 0) {
      lines.push(`- **Tags**: ${visibleTags.map((t) => `#${t.replace(/^#/, "")}`).join(" ")}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim() + "\n";
}

export function listHarvestCandidateDocs(): Array<{ path: string; name: string; isOpen: boolean }> {
  const openPaths = new Set<string>();
  const ordered: Array<{ path: string; name: string; isOpen: boolean }> = [];
  const pushDoc = (p: string, isOpen: boolean) => {
    if (!p || !(p.endsWith(".md") || p.endsWith(".outline"))) return;
    if (ordered.some((d) => d.path === p)) return;
    const f = vault.getFileByPath(p);
    if (!f) return;
    ordered.push({ path: f.path, name: f.name, isOpen });
    if (isOpen) openPaths.add(f.path);
  };
  const writing = getWritingTab();
  if (writing?.view.path) pushDoc(writing.view.path, true);
  for (const t of visibleTabs()) if (t.view.path) pushDoc(t.view.path, true);
  for (const g of layout.getGroups()) {
    for (const t of g.tabs) if (t.view.path) pushDoc(t.view.path, true);
  }
  for (const f of vault.getFiles()) {
    if ((f.extension === "md" || f.extension === "outline") && !openPaths.has(f.path)) {
      pushDoc(f.path, false);
    }
  }
  return ordered;
}

/** Resolve which writing document (`.md` or `.outline`) should receive a harvested clip/source. */
export function resolveHarvestTargetDocPath(explicitTarget?: string): string | null {
  if (explicitTarget && (explicitTarget.endsWith(".md") || explicitTarget.endsWith(".outline"))) {
    return explicitTarget;
  }
  const sessionTarget = harvestSessionStore.get().targetDocPath;
  if (sessionTarget && vault.getFileByPath(sessionTarget)) {
    return sessionTarget;
  }
  const writing = getWritingTab();
  if (writing?.view.path && (writing.view.type === "markdown" || writing.view.type === "outline")) {
    return writing.view.path;
  }
  const vis = visibleTabs().find((t) => (t.view.type === "markdown" || t.view.type === "outline") && t.view.path);
  if (vis?.view.path) return vis.view.path;
  const anyTab = layout
    .getGroups()
    .flatMap((g) => g.tabs)
    .find((t) => (t.view.type === "markdown" || t.view.type === "outline") && t.view.path);
  if (anyTab?.view.path) return anyTab.view.path;
  const fallback = vault.getFileByPath(DEMO_DOC_PATH);
  return fallback?.path ?? null;
}

/**
 * Unified Harvesting entry point across PDF, Markdown, Outline, Image, Video, Audio, and Web.
 * Saves either a full source (`kind !== "highlight"`) or an excerpt/clip (`kind === "highlight"`)
 * into the selected target document's Library.
 */
export function harvestToLibrary(
  item: Omit<DocLibraryItem, "id" | "selectedForAi"> & { selectedForAi?: boolean },
  opts?: { targetDocPath?: string; silent?: boolean; ensureParentSource?: boolean },
): { targetDocPath: string; targetDocName: string; item: DocLibraryItem } | null {
  const targetDocPath = resolveHarvestTargetDocPath(opts?.targetDocPath);
  if (!targetDocPath) {
    if (!opts?.silent) notice("수집할 대상 문서(.md 또는 .outline)를 먼저 선택하거나 열어주세요.");
    return null;
  }
  // Remember last used target unless already pinned elsewhere
  if (!harvestSessionStore.get().pinned || opts?.targetDocPath) {
    harvestSessionStore.set({ targetDocPath, pinned: harvestSessionStore.get().pinned });
  }

  // When harvesting a highlight from a vault file (PDF/image/video/doc), ensure the parent full source is also linked.
  if (
    item.kind === "highlight" &&
    opts?.ensureParentSource !== false &&
    item.path &&
    item.path !== targetDocPath
  ) {
    const parentFile = vault.getFileByPath(item.path);
    if (parentFile) {
      const ext = parentFile.extension.toLowerCase();
      const parentKind: DocLibraryKind =
        ext === "pdf"
          ? "pdf"
          : ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)
            ? "image"
            : ["mp4", "webm", "mov", "m4v", "ogv"].includes(ext)
              ? "video"
              : ext === "outline"
                ? "outline"
                : ext === "md"
                  ? "note"
                  : "file";
      addDocLibraryItem(targetDocPath, {
        kind: parentKind,
        title: parentFile.name,
        insertText: parentKind === "image" || parentKind === "video" ? `![[${parentFile.path}]]` : `[[${parentFile.path}]]`,
        meta: `${ext.toUpperCase()} 전문 · ${parentFile.path}`,
        excerpt: `${parentFile.name} 원본 소스`,
        path: parentFile.path,
        selectedForAi: true,
      });
    }
  }

  const created = addDocLibraryItem(targetDocPath, {
    ...item,
    origin: item.kind === "highlight" ? (item.origin ?? "user") : item.origin,
    selectedForAi: item.selectedForAi ?? true,
  });
  const targetDocName = targetDocPath.split("/").pop() ?? targetDocPath;
  if (!opts?.silent) {
    const label = item.kind === "highlight" ? "발췌 하이라이트" : "전문 소스";
    notice(`"${targetDocName}" 라이브러리에 ${label}를 수집했습니다.`);
  }
  return { targetDocPath, targetDocName, item: created };
}

export function removeDocLibraryItem(docPath: string, itemId: string) {
  updateDocItems(docPath, (list) => list.filter((it) => it.id !== itemId));
}

export function clearDocLibraryForPath(docPath: string) {
  const curMap = docLibraryStore.get().byDoc;
  if (!(docPath in curMap)) return;
  const nextMap = { ...curMap };
  delete nextMap[docPath];
  saveState(nextMap);
  docLibraryStore.set({ byDoc: nextMap });
}

/**
 * Migrate all Library items from a source `.outline` file (plus any files attached to the dragged nodes)
 * into a target `.md` document's Library when dragging outline bullets into the Markdown Scaffold.
 * Returns the number of newly added items.
 */
export function migrateOutlineLibraryToDoc(
  sourceOutlinePath: string,
  targetDocPath: string,
  draggedNodes: OutlineNode[] = [],
): number {
  if (!sourceOutlinePath || !targetDocPath || sourceOutlinePath === targetDocPath) return 0;

  const sourceItems = getDocLibraryItems(sourceOutlinePath);
  const existing = getDocLibraryItems(targetDocPath);
  const hasMatch = (list: DocLibraryItem[], cand: Omit<DocLibraryItem, "id">) =>
    list.some(
      (x) =>
        (cand.path && x.path === cand.path) ||
        (cand.url && x.url === cand.url) ||
        x.insertText === cand.insertText ||
        (cand.citationId && x.citationId === cand.citationId),
    );

  const toAdd: DocLibraryItem[] = [];
  const combined = [...existing];

  const pushIfNew = (cand: Omit<DocLibraryItem, "id">) => {
    if (hasMatch(combined, cand)) return;
    const created: DocLibraryItem = {
      ...cand,
      id: `lib-mig-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    combined.push(created);
    toAdd.push(created);
  };

  // 1) Carry over every item from the source `.outline` document's Library
  for (const item of sourceItems) {
    const { id: _oldId, ...rest } = item;
    pushIfNew(rest);
  }

  // 2) Also ensure any files directly attached on the dragged bullets are registered in the target Library
  const walk = (nodes: OutlineNode[]) => {
    for (const n of nodes) {
      const target = n.file?.target?.trim();
      if (target) {
        if (/^https?:\/\//i.test(target)) {
          pushIfNew({
            kind: "web",
            title: n.text.trim().slice(0, 48) || target,
            insertText: `[${n.text.trim().slice(0, 32) || target}](${target})`,
            meta: "외부 웹 링크",
            excerpt: n.note?.trim() || target,
            url: target,
            selectedForAi: true,
          });
        } else {
          const f = vault.getFileByPath(target) ?? vault.resolveLink(target, sourceOutlinePath);
          const resolvedPath = f?.path ?? target;
          const name = f?.name ?? target.split("/").pop() ?? target;
          const ext = (f?.extension ?? name.split(".").pop() ?? "").toLowerCase();
          const kind: DocLibraryKind =
            ext === "pdf"
              ? "pdf"
              : ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)
                ? "image"
                : ["mp4", "webm", "mov", "m4v", "ogv"].includes(ext)
                  ? "video"
                  : ext === "outline"
                    ? "outline"
                    : "note";
          pushIfNew({
            kind,
            title: name,
            insertText: `[[${resolvedPath}]]`,
            meta: `볼트 ${ext.toUpperCase() || "FILE"} · ${resolvedPath}`,
            excerpt: n.text.trim() || `${resolvedPath} 첨부 자료`,
            path: resolvedPath,
            selectedForAi: true,
          });
        }
      }
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(draggedNodes);

  if (toAdd.length === 0) return 0;

  updateDocItems(targetDocPath, (list) => [...list, ...toAdd]);
  return toAdd.length;
}

/**
 * Extract ONLY the library items actually cited/referenced in `extractedText` or `extractedNodes`
 * from `sourceDocPath`, copy them into `targetDocPath` in clean 1..K order, and return a
 * `remapCitations(text)` function that renumbers `[7]` -> `[1]`, `[8]` -> `[2]`, etc.
 */
export function migrateCitedLibraryToDoc(
  sourceDocPath: string,
  targetDocPath: string,
  extractedText: string,
  extractedNodes: OutlineNode[] = [],
): { count: number; remapCitations: (text: string) => string } {
  const identity = { count: 0, remapCitations: (t: string) => t };
  if (!sourceDocPath || !targetDocPath || sourceDocPath === targetDocPath) return identity;

  const sourceItems = getDocLibraryItems(sourceDocPath);
  const existing = getDocLibraryItems(targetDocPath);

  // 1) Collect all 1-based bracket citation numbers actually referenced in extractedText
  const referencedNums: number[] = [];
  const seenNums = new Set<number>();
  const addNum = (n: number) => {
    if (n >= 1 && n <= sourceItems.length && !seenNums.has(n)) {
      seenNums.add(n);
      referencedNums.push(n);
    }
  };

  const bracketRe = /\[([\d\s.,\-–]+)\]/g;
  let bm: RegExpExecArray | null;
  while ((bm = bracketRe.exec(extractedText)) !== null) {
    for (const part of bm[1].split(",")) {
      const p = part.trim();
      const range = p.match(/^(\d+)\s*(?:\.\.|[-–])\s*(\d+)$/);
      if (range) {
        const start = Math.max(1, Number(range[1]));
        const end = Math.min(Math.max(start, Number(range[2])), sourceItems.length);
        for (let n = start; n <= end; n++) addNum(n);
      } else if (/^\d+$/.test(p)) {
        addNum(Number(p));
      }
    }
  }

  // 2) Also detect parenthetical citations like `(레퍼런스 논문, p.1)` or `(배재한, 2015)`
  const parenRe = /\(([^()]{2,60}?(?:,\s*\d{4}(?:\s*,\s*p\.?\s*\d+)?|(?:,|·)\s*p\.?\s*\d+))\)/g;
  let pm: RegExpExecArray | null;
  while ((pm = parenRe.exec(extractedText)) !== null) {
    const head = pm[1].split(/[,·]/)[0]?.trim().toLowerCase() ?? "";
    if (!head) continue;
    const idx = sourceItems.findIndex(
      (it) =>
        it.title.toLowerCase().includes(head) ||
        (it.path && it.path.toLowerCase().includes(head)) ||
        (it.sourceRef && it.sourceRef.toLowerCase().includes(head)),
    );
    if (idx >= 0) addNum(idx + 1);
  }

  // 3) Also detect [[wikilinks]] in extractedText matching sourceItems
  const wikiRe = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
  let wm: RegExpExecArray | null;
  while ((wm = wikiRe.exec(extractedText)) !== null) {
    const target = wm[1].trim().toLowerCase();
    if (!target) continue;
    const idx = sourceItems.findIndex(
      (it) =>
        it.title.toLowerCase().includes(target) ||
        (it.path && it.path.toLowerCase().includes(target)),
    );
    if (idx >= 0) addNum(idx + 1);
  }

  // Keep original relative order (ascending 1-based index) so [7,8,9,10] -> [1,2,3,4]
  referencedNums.sort((a, b) => a - b);

  const hasMatch = (list: DocLibraryItem[], cand: Omit<DocLibraryItem, "id">) =>
    list.some(
      (x) =>
        (cand.path && x.path === cand.path && x.kind === cand.kind && x.title === cand.title) ||
        (cand.url && x.url === cand.url) ||
        (cand.citationId && x.citationId === cand.citationId),
    );

  const combined = [...existing];
  const toAdd: DocLibraryItem[] = [];
  const oldToNew = new Map<number, number>();

  const pushItem = (cand: Omit<DocLibraryItem, "id">): number => {
    const existIdx = combined.findIndex(
      (x) =>
        (cand.path && x.path === cand.path && x.kind === cand.kind && x.title === cand.title) ||
        (cand.url && x.url === cand.url) ||
        (cand.citationId && x.citationId === cand.citationId),
    );
    if (existIdx >= 0) return existIdx + 1;
    const created: DocLibraryItem = {
      ...cand,
      id: `lib-ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    combined.push(created);
    toAdd.push(created);
    return combined.length;
  };

  for (const oldNum of referencedNums) {
    const srcItem = sourceItems[oldNum - 1];
    if (!srcItem) continue;
    const { id: _oldId, ...rest } = srcItem;
    const newNum = pushItem(rest);
    oldToNew.set(oldNum, newNum);
  }

  // 4) Also carry over files directly attached on extracted OutlineNodes
  const walk = (nodes: OutlineNode[]) => {
    for (const n of nodes) {
      const target = n.file?.target?.trim();
      if (target) {
        const cand: Omit<DocLibraryItem, "id"> = /^https?:\/\//i.test(target)
          ? {
              kind: "web",
              title: n.text.trim().slice(0, 48) || target,
              insertText: `[${n.text.trim().slice(0, 32) || target}](${target})`,
              meta: "외부 웹 링크",
              excerpt: n.note?.trim() || target,
              url: target,
              selectedForAi: true,
            }
          : (() => {
              const f = vault.getFileByPath(target) ?? vault.resolveLink(target, sourceDocPath);
              const resolvedPath = f?.path ?? target;
              const name = f?.name ?? target.split("/").pop() ?? target;
              const ext = (f?.extension ?? name.split(".").pop() ?? "").toLowerCase();
              const kind: DocLibraryKind =
                ext === "pdf"
                  ? "pdf"
                  : ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)
                    ? "image"
                    : ["mp4", "webm", "mov", "m4v", "ogv"].includes(ext)
                      ? "video"
                      : ext === "outline"
                        ? "outline"
                        : "note";
              return {
                kind,
                title: name,
                insertText: `[[${resolvedPath}]]`,
                meta: `볼트 ${ext.toUpperCase() || "FILE"} · ${resolvedPath}`,
                excerpt: n.text.trim() || `${resolvedPath} 첨부 자료`,
                path: resolvedPath,
                selectedForAi: true,
              };
            })();
        if (!hasMatch(combined, cand)) pushItem(cand);
      }
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(extractedNodes);

  if (toAdd.length > 0) {
    updateDocItems(targetDocPath, (list) => [...list, ...toAdd]);
  }

  const remapCitations = (text: string): string => {
    if (oldToNew.size === 0) return text;
    return text.replace(/\[([\d\s.,\-–]+)\]/g, (full, inner: string) => {
      const mapped: number[] = [];
      for (const part of inner.split(",")) {
        const p = part.trim();
        const range = p.match(/^(\d+)\s*(?:\.\.|[-–])\s*(\d+)$/);
        if (range) {
          const s = oldToNew.get(Number(range[1]));
          const e = oldToNew.get(Number(range[2]));
          if (s !== undefined && e !== undefined) {
            for (let k = s; k <= e; k++) mapped.push(k);
          } else {
            return full;
          }
        } else if (/^\d+$/.test(p)) {
          const m = oldToNew.get(Number(p));
          if (m === undefined) return full;
          mapped.push(m);
        } else {
          return full;
        }
      }
      if (mapped.length === 0) return full;
      // Compact contiguous ranges if >= 4 items (e.g. [1..12])
      const sorted = [...new Set(mapped)].sort((a, b) => a - b);
      if (
        sorted.length >= 4 &&
        sorted[sorted.length - 1] - sorted[0] === sorted.length - 1
      ) {
        return `[${sorted[0]}..${sorted[sorted.length - 1]}]`;
      }
      return `[${sorted.join(", ")}]`;
    });
  };

  return { count: toAdd.length, remapCitations };
}

const MEDIA_EXT_SET = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "pdf",
  "mp4",
  "webm",
  "mov",
  "m4v",
  "ogv",
  "mp3",
  "wav",
  "ogg",
]);

/**
 * Determine whether a resolved vault link belongs to the document's Library or is a media attachment.
 * - Library/media items open the Jenni Citation/Source Card modal (with embed toggle) and suppress Page Preview.
 * - Plain `.md` backlinks not in Library use Obsidian's Page Preview on hover and open directly on click.
 */
export function matchLibraryOrMediaForFile(
  filePath: string,
  sourcePath: string,
): { isLibraryOrMedia: boolean; isMedia: boolean; libItem?: DocLibraryItem } {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  const isMedia = MEDIA_EXT_SET.has(ext);
  const bare = filePath.split("/").pop() ?? filePath;
  const bareNoExt = bare.replace(/\.[^.]+$/, "");
  const items = sourcePath ? getDocLibraryItems(sourcePath) : [];
  const libItem = items.find(
    (it) =>
      it.path === filePath ||
      (it.path && it.path.split("/").pop() === bare) ||
      it.title === bare ||
      it.title === bareNoExt ||
      it.insertText === `[[${filePath}]]` ||
      it.insertText === `![[${filePath}]]` ||
      it.insertText === `[[${bare}]]` ||
      it.insertText === `![[${bare}]]`,
  );
  return {
    isLibraryOrMedia: Boolean(libItem) || isMedia,
    isMedia,
    libItem,
  };
}

/** Migrate Library items, PDF highlight marks, and active harvest target when any file/folder is renamed. */
function remapPath(p: string, oldPath: string, newPath: string): string {
  if (p === oldPath) return newPath;
  if (p.startsWith(`${oldPath}/`)) return `${newPath}${p.slice(oldPath.length)}`;
  return p;
}

queueMicrotask(() => {
  vault.subscribe((ev) => {
    if (ev.type !== "rename") return;
    const oldPath = ev.oldPath;
    const newPath = ev.file.path;
    if (!oldPath || !newPath || oldPath === newPath) return;

    // 1. Migrate docLibraryStore keys & referenced source paths
    const curMap = docLibraryStore.get().byDoc;
    const nextMap: Record<string, DocLibraryItem[]> = {};
    let libChanged = false;
    for (const [docKey, items] of Object.entries(curMap)) {
      const mappedKey = remapPath(docKey, oldPath, newPath);
      if (mappedKey !== docKey) libChanged = true;
      const mappedItems = items.map((it) => {
        if (!it.path) return it;
        const nextItemPath = remapPath(it.path, oldPath, newPath);
        if (nextItemPath === it.path) return it;
        libChanged = true;
        return { ...it, path: nextItemPath };
      });
      if (nextMap[mappedKey]) {
        const existingIds = new Set(nextMap[mappedKey].map((x) => x.id));
        nextMap[mappedKey] = [
          ...nextMap[mappedKey],
          ...mappedItems.filter((x) => !existingIds.has(x.id)),
        ];
      } else {
        nextMap[mappedKey] = mappedItems;
      }
    }
    if (libChanged) {
      saveState(nextMap);
      docLibraryStore.set({ byDoc: nextMap });
    }

    // 2. Migrate PDF highlight marks
    const curMarks = pdfHighlightStore.get().marks;
    let marksChanged = false;
    const nextMarks = curMarks.map((m) => {
      const nextPdf = remapPath(m.pdfPath, oldPath, newPath);
      const nextTarget = m.targetDocPath ? remapPath(m.targetDocPath, oldPath, newPath) : m.targetDocPath;
      if (nextPdf === m.pdfPath && nextTarget === m.targetDocPath) return m;
      marksChanged = true;
      return { ...m, pdfPath: nextPdf, targetDocPath: nextTarget };
    });
    if (marksChanged) {
      persistPdfHighlights(nextMarks);
    }

    // 3. Migrate active harvest target session
    const sess = harvestSessionStore.get();
    if (sess.targetDocPath) {
      const nextTarget = remapPath(sess.targetDocPath, oldPath, newPath);
      if (nextTarget !== sess.targetDocPath) {
        harvestSessionStore.set({ targetDocPath: nextTarget, pinned: sess.pinned });
      }
    }
  });
});
