import { createStore } from "../app/store";
import { DUMMY_CITATIONS } from "./dummy-data";
import { createVibeDocsLibrarySeed, VIBE_DOCS_REPORT_PATH } from "./vibe-docs-report";

export type DocLibraryKind = "citation" | "web" | "pdf" | "note" | "outline" | "image";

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
  /** When true, stays in the "수집함 · 후보" section until adopted/confirmed */
  isCandidate?: boolean;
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
        if (!map[VIBE_DOCS_REPORT_PATH]) {
          map[VIBE_DOCS_REPORT_PATH] = createVibeDocsLibrarySeed();
          saveState(map);
        }
        return map;
      }
    }
  } catch {
    /* ignore */
  }
  const seeded = {
    [DEMO_DOC_PATH]: createDemoSeed(),
    [VIBE_DOCS_REPORT_PATH]: createVibeDocsLibrarySeed(),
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
