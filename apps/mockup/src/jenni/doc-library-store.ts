import type { OutlineNode } from "@vibe/outliner/core";
import { createStore, vault } from "../app/store";
import { DUMMY_CITATIONS } from "./dummy-data";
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
    if (list.some((x) => x.insertText === created.insertText || (created.path && x.path === created.path))) {
      return list;
    }
    return [created, ...list];
  });
  return created;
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
