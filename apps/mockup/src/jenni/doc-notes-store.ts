import { createStore } from "../app/store";
import { createVibeDocsNotesSeed, VIBE_DOCS_REPORT_PATH } from "./vibe-docs-report";

export interface DocNoteCard {
  id: string;
  title: string;
  body: string;
  updatedByAi?: boolean;
}

export interface DocNoteGroup {
  id: string;
  label: string;
  items: DocNoteCard[];
}

export interface DocNotesState {
  overview: string;
  groups: DocNoteGroup[];
}

export interface DocNotesMapState {
  byDoc: Record<string, DocNotesState>;
}

const STORAGE_KEY = "just-demo:doc-notes:v2";
const DEFAULT_KEY = "__default__";

function createInitialNotes(): DocNotesState {
  return {
    overview:
      "시대별 서양 미술 작품을 문화사 분석의 1차 사료로 설정하고, 양식 변천과 사회·정치·종교적 변동의 상호작용을 학술적으로 규명하는 논문 초안입니다.",
    groups: [
      {
        id: "grp-concepts",
        label: "핵심 개념 · 용어",
        items: [
          {
            id: "note-visual-source",
            title: "시각 역사 사료 (Visual Historical Sources)",
            body: "미술 작품을 단순 미적 대상이 아니라 당대 사회 구조와 시대정신을 읽어내는 1차 역사 사료로 규정 (Haward, 2018).",
          },
          {
            id: "note-period-eye",
            title: "시대의 눈 (Period Eye)",
            body: "연구 방법론에서 작품을 당대의 지각 체계·인지 습관과 함께 해석하는 핵심 분석 원칙 (Baxandall, 1972).",
          },
          {
            id: "note-style-shift",
            title: "양식 변천과 사회 변동",
            body: "고대→중세→르네상스→바로크→인상주의의 전환을 종교관·정치 질서·후원 제도의 재편과 연결.",
          },
        ],
      },
      {
        id: "grp-rules",
        label: "집필 기준 · 제약",
        items: [
          {
            id: "note-citation-scope",
            title: "직접 인용 범위 한정",
            body: "본문 직접 인용은 동료 심사를 거친 학술 논문·연구 보고서로 한정. 볼트 비공식 스크랩은 보조 참고용으로만 분리.",
          },
          {
            id: "note-tone",
            title: "어조 · 스타일",
            body: "객관적이고 절제된 학술 어조 유지. 서론에서는 '살펴보고자/규명하고자 한다'로 문제의식을 명료하게 제시.",
          },
        ],
      },
      {
        id: "grp-memos",
        label: "임시 메모 · 아이디어",
        items: [
          {
            id: "note-memo-1",
            title: "서론 첫 문장 다듬기 메모",
            body: "배재한(2015)과 Gorin 외(2025)를 문두에 교차 배치해 '시각적 기록' 프레임을 초반에 못 박기.",
          },
        ],
      },
    ],
  };
}

function loadNotesMap(): Record<string, DocNotesState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, DocNotesState>;
      if (parsed && typeof parsed === "object") {
        let changed = false;
        if (!parsed[DEFAULT_KEY]) {
          parsed[DEFAULT_KEY] = createInitialNotes();
          changed = true;
        }
        if (!parsed[VIBE_DOCS_REPORT_PATH]) {
          parsed[VIBE_DOCS_REPORT_PATH] = createVibeDocsNotesSeed();
          changed = true;
        }
        if (changed) saveNotesMap(parsed);
        return parsed;
      }
    }
  } catch {
    /* ignore */
  }
  const seeded: Record<string, DocNotesState> = {
    [DEFAULT_KEY]: createInitialNotes(),
    [VIBE_DOCS_REPORT_PATH]: createVibeDocsNotesSeed(),
  };
  saveNotesMap(seeded);
  return seeded;
}

function saveNotesMap(byDoc: Record<string, DocNotesState>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(byDoc));
  } catch {
    /* ignore */
  }
}

export const docNotesStore = createStore<DocNotesMapState>({
  byDoc: loadNotesMap(),
});

function resolveDocKey(docPath?: string): string {
  if (!docPath) return DEFAULT_KEY;
  const map = docNotesStore.get().byDoc;
  if (map[docPath]) return docPath;
  return DEFAULT_KEY;
}

export function getDocNotes(docPath?: string): DocNotesState {
  const map = docNotesStore.get().byDoc;
  const key = resolveDocKey(docPath);
  return map[key] ?? map[DEFAULT_KEY] ?? createInitialNotes();
}

function commitForDoc(docPath: string | undefined, updater: (cur: DocNotesState) => DocNotesState) {
  const curMap = docNotesStore.get().byDoc;
  const key = docPath && curMap[docPath] ? docPath : DEFAULT_KEY;
  const cur = curMap[key] ?? createInitialNotes();
  const nextMap = { ...curMap, [key]: updater(cur) };
  saveNotesMap(nextMap);
  docNotesStore.set({ byDoc: nextMap });
}

export function updateDocOverview(overview: string, docPath?: string) {
  commitForDoc(docPath, (cur) => ({ ...cur, overview }));
}

export function updateNoteCard(
  groupId: string,
  cardId: string,
  patch: { title?: string; body?: string },
  docPath?: string,
) {
  commitForDoc(docPath, (cur) => ({
    ...cur,
    groups: cur.groups.map((g) =>
      g.id === groupId
        ? {
            ...g,
            items: g.items.map((item) =>
              item.id === cardId ? { ...item, ...patch, updatedByAi: false } : item,
            ),
          }
        : g,
    ),
  }));
}

export function addNoteCard(groupId: string, title = "새 메모 카드", body = "", docPath?: string) {
  const created: DocNoteCard = {
    id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    title,
    body,
  };
  commitForDoc(docPath, (cur) => ({
    ...cur,
    groups: cur.groups.map((g) => (g.id === groupId ? { ...g, items: [...g.items, created] } : g)),
  }));
  return created;
}

export function deleteNoteCard(groupId: string, cardId: string, docPath?: string) {
  commitForDoc(docPath, (cur) => ({
    ...cur,
    groups: cur.groups.map((g) =>
      g.id === groupId ? { ...g, items: g.items.filter((i) => i.id !== cardId) } : g,
    ),
  }));
}

/**
 * Bidirectional Type.ai mechanic:
 * When the user asks AI Chat to update a note/memo (e.g. "노트/메모/Notes 업데이트"),
 * AI directly updates the matching Notes card for the active document and returns what was updated.
 */
export function applyAiNoteUpdateFromPrompt(
  prompt: string,
  docPath?: string,
): { cardTitle: string } | null {
  if (!/(노트|메모|notes|기준|어조|개요|overview)/i.test(prompt)) return null;
  const cur = getDocNotes(docPath);
  const lower = prompt.toLowerCase();

  for (const g of cur.groups) {
    for (const item of g.items) {
      const words = item.title.split(/[\s·()]+/).filter((w) => w.length >= 2);
      if (words.some((w) => lower.includes(w.toLowerCase()))) {
        const nextBody = `${item.body}\n• [AI 반영] ${prompt.slice(0, 64)}`;
        commitForDoc(docPath, (state) => ({
          ...state,
          groups: state.groups.map((grp) =>
            grp.id === g.id
              ? {
                  ...grp,
                  items: grp.items.map((c) =>
                    c.id === item.id ? { ...c, body: nextBody, updatedByAi: true } : c,
                  ),
                }
              : grp,
          ),
        }));
        return { cardTitle: item.title };
      }
    }
  }

  const memoGroup = cur.groups[cur.groups.length - 1];
  if (!memoGroup) return null;
  const target = memoGroup.items[0];
  if (target) {
    const nextBody = `${target.body}\n• [AI 반영] ${prompt.slice(0, 64)}`;
    commitForDoc(docPath, (state) => ({
      ...state,
      groups: state.groups.map((grp) =>
        grp.id === memoGroup.id
          ? {
              ...grp,
              items: grp.items.map((c) =>
                c.id === target.id ? { ...c, body: nextBody, updatedByAi: true } : c,
              ),
            }
          : grp,
      ),
    }));
    return { cardTitle: target.title };
  }
  return null;
}
