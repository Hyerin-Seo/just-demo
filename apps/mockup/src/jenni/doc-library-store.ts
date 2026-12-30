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

/** Persistent visual highlight marks rendered directly over PDF pages (Heptabase / PDF++ style). */
export type PdfHighlightColor = "yellow" | "green" | "blue";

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

const PDF_HL_KEY = "just-demo:pdf-highlights:v1";

function loadPdfHighlights(): PdfHighlightMark[] {
  try {
    const raw = localStorage.getItem(PDF_HL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as PdfHighlightMark[];
    }
  } catch {
    /* ignore */
  }
  return [];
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

export function addPdfHighlightMark(mark: Omit<PdfHighlightMark, "id">): PdfHighlightMark {
  const created: PdfHighlightMark = {
    color: "yellow",
    ...mark,
    id: `pdfhl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  };
  persistPdfHighlights([...pdfHighlightStore.get().marks, created]);
  return created;
}

export function updatePdfHighlightColor(id: string, color: PdfHighlightColor) {
  persistPdfHighlights(
    pdfHighlightStore.get().marks.map((m) => (m.id === id ? { ...m, color } : m)),
  );
}

export function removePdfHighlightMark(id: string) {
  persistPdfHighlights(pdfHighlightStore.get().marks.filter((m) => m.id !== id));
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
