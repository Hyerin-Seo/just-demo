import { generateNodeId, type OutlineNode, type ViewMode } from "@vibe/outliner/core";
import { createStore, settings } from "../app/store";
import { PARIS_OUTLINE_PATH } from "./paris-travel-seed";

export type TemplatePropType = "text" | "select" | "boolean";

export interface TemplatePropDef {
  key: string;
  label: string;
  type: TemplatePropType;
  defaultValue: string | boolean;
  placeholder?: string;
  options?: string[];
}

export interface ComponentTemplateItem {
  id: string;
  title: string;
  category: string;
  description: string;
  /** Backlink to the original document where this template was extracted from */
  originPath?: string;
  originTitle?: string;
  /** Reusable OutlineNode blueprint containing `{{propKey}}` tokens */
  nodes: OutlineNode[];
  /** Exposed State properties (Figma Component Properties style) */
  props: TemplatePropDef[];
  usageCount: number;
  createdAt: number;
}

export interface TemplateStoreState {
  items: ComponentTemplateItem[];
  activeDetailId: string | null;
}

const STORAGE_KEY = "just-demo:component-templates:v1";

function createSeedTemplates(): ComponentTemplateItem[] {
  const now = Date.now();
  return [
    {
      id: "tpl-seed-day-plan",
      title: "여행 Day 일정 카드",
      category: "발췌된 컴포넌트",
      description: "일차별 동선 · 시간대 · 미디어 슬롯을 재사용하는 일정 컴포넌트",
      originPath: PARIS_OUTLINE_PATH,
      originTitle: "파리 여행 개요.outline",
      props: [
        { key: "day", label: "일차 (Day)", type: "text", defaultValue: "Day 1", placeholder: "예: Day 1" },
        { key: "title", label: "일정 제목", type: "text", defaultValue: "센강 좌안·우안 첫인상", placeholder: "제목을 입력하세요" },
        { key: "viewMode", label: "표시 형식", type: "select", defaultValue: "불릿", options: ["불릿", "테이블 (Dataview)"] },
        { key: "includeMedia", label: "미디어 슬롯 포함", type: "boolean", defaultValue: true },
      ],
      nodes: [
        {
          id: "tpl-n-1",
          text: "{{day}} — {{title}}",
          note: "{{핵심 요약을 입력하세요}}",
          children: [
            { id: "tpl-n-1a", text: "오전: {{오전 동선을 입력하세요}}", children: [] },
            {
              id: "tpl-n-1b",
              text: "오후~노을: {{오후 일정을 입력하세요}}",
              children: [{ id: "tpl-n-1b-m", text: "[영상 삽입]", children: [] }],
            },
            { id: "tpl-n-1c", text: "저녁: {{저녁 일정을 입력하세요}}", children: [] },
          ],
        },
      ],
      usageCount: 2,
      createdAt: now - 3600_000,
    },
    {
      id: "tpl-seed-dataview-table",
      title: "패키지·옵션 비교 표",
      category: "기본 블록",
      description: "라이선스·상용 여부·근거를 Dataview 테이블로 비교하는 컴포넌트",
      props: [
        { key: "title", label: "테이블 제목", type: "text", defaultValue: "비교와 병합", placeholder: "섹션 제목" },
        { key: "viewMode", label: "표시 형식", type: "select", defaultValue: "테이블 (Dataview)", options: ["테이블 (Dataview)", "불릿"] },
        { key: "license", label: "기본 라이선스", type: "select", defaultValue: "MIT", options: ["MIT", "Apache-2.0", "BSD-3-Clause"] },
      ],
      nodes: [
        {
          id: "tpl-n-2",
          text: "{{title}}",
          viewMode: "table",
          children: [
            {
              id: "tpl-n-2a",
              text: "후보 패키지 A",
              children: [
                { id: "tpl-n-2a1", text: "라이선스 : {{license}}", children: [] },
                { id: "tpl-n-2a2", text: "상용 : 가능", children: [] },
                { id: "tpl-n-2a3", text: "쓰임 : 앱에 포함", children: [] },
              ],
            },
            {
              id: "tpl-n-2b",
              text: "후보 패키지 B",
              children: [
                { id: "tpl-n-2b1", text: "라이선스 : {{license}}", children: [] },
                { id: "tpl-n-2b2", text: "상용 : 검토 필요", children: [] },
                { id: "tpl-n-2b3", text: "쓰임 : 보조 도구", children: [] },
              ],
            },
          ],
        },
      ],
      usageCount: 1,
      createdAt: now - 7200_000,
    },
    {
      id: "tpl-seed-assign-field",
      title: "할당형 입력 필드",
      category: "기본 블록",
      description: "담당자 및 실행과제 상태를 지정해 바로 삽입하는 컴포넌트",
      props: [
        { key: "fieldType", label: "입력 종류", type: "select", defaultValue: "날짜", options: ["날짜", "텍스트", "체크리스트"] },
        { key: "assignee", label: "담당자", type: "text", defaultValue: "", placeholder: "비워 두면 미지정" },
        { key: "task", label: "실행 과제", type: "text", defaultValue: "핵심 스펙 검토 및 확정", placeholder: "할 일을 입력하세요" },
      ],
      nodes: [
        {
          id: "tpl-n-3",
          text: "{{task}}",
          nodeType: "todo",
          children: [
            { id: "tpl-n-3a", text: "입력 종류 : {{fieldType}}", children: [] },
            { id: "tpl-n-3b", text: "담당자 : {{assignee}}", children: [] },
          ],
        },
      ],
      usageCount: 3,
      createdAt: now - 10800_000,
    },
  ];
}

function loadTemplates(): ComponentTemplateItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as ComponentTemplateItem[];
      }
    }
  } catch {
    /* ignore */
  }
  const seeds = createSeedTemplates();
  saveTemplates(seeds);
  return seeds;
}

function saveTemplates(items: ComponentTemplateItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* ignore */
  }
}

export const templateStore = createStore<TemplateStoreState>({
  items: loadTemplates(),
  activeDetailId: null,
});

export function addComponentTemplate(
  item: Omit<ComponentTemplateItem, "id" | "usageCount" | "createdAt">,
): ComponentTemplateItem {
  const created: ComponentTemplateItem = {
    ...item,
    id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    usageCount: 0,
    createdAt: Date.now(),
  };
  const next = [created, ...templateStore.get().items];
  saveTemplates(next);
  templateStore.set({ items: next, activeDetailId: created.id });
  return created;
}

export function deleteComponentTemplate(id: string) {
  const cur = templateStore.get();
  const next = cur.items.filter((x) => x.id !== id);
  saveTemplates(next);
  templateStore.set({
    items: next,
    activeDetailId: cur.activeDetailId === id ? null : cur.activeDetailId,
  });
}

export function bumpTemplateUsage(id: string) {
  const cur = templateStore.get();
  const next = cur.items.map((x) => (x.id === id ? { ...x, usageCount: x.usageCount + 1 } : x));
  saveTemplates(next);
  templateStore.set({ items: next });
}

export function openTemplatesSidebar(detailId?: string | null) {
  if (detailId !== undefined) {
    templateStore.set({ activeDetailId: detailId });
  }
  settings.set({ leftOpen: true, leftTab: "templates" });
}

export function getDefaultPropValues(tpl: ComponentTemplateItem): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const p of tpl.props) {
    out[p.key] = p.defaultValue;
  }
  return out;
}

const MEDIA_SLOT_RE = /^\[(?:이미지 삽입|영상 삽입|PDF 첨부|오디오 삽입|웹 링크 삽입|파일 첨부)\]$/;

/**
 * Instantiate a template's `OutlineNode[]` with the user's chosen State property values applied.
 */
export function instantiateTemplateNodes(
  tpl: ComponentTemplateItem,
  values: Record<string, string | boolean>,
): OutlineNode[] {
  const now = Date.now();
  const includeMedia = values.includeMedia !== false;
  const includeNote = values.includeNote !== false;
  const viewModeVal = typeof values.viewMode === "string" ? values.viewMode : "";
  const resolvedViewMode: ViewMode | undefined = viewModeVal.includes("테이블")
    ? "table"
    : viewModeVal.includes("불릿")
      ? "bullets"
      : undefined;

  const substitute = (raw: string): string =>
    raw.replace(/\{\{([^}]+)\}\}/g, (full, keyRaw: string) => {
      const key = keyRaw.trim();
      const val = values[key];
      if (typeof val === "string") {
        if (val.trim()) return val.trim();
        const def = tpl.props.find((p) => p.key === key);
        if (def?.placeholder?.includes("미지정")) return "미지정";
        return def?.placeholder || full;
      }
      return full;
    });

  const walk = (list: OutlineNode[], depth: number): OutlineNode[] => {
    const out: OutlineNode[] = [];
    for (const n of list) {
      if (!includeMedia && MEDIA_SLOT_RE.test(n.text.trim())) continue;
      const nextNode: OutlineNode = {
        ...n,
        id: generateNodeId(),
        text: substitute(n.text),
        ...(n.note && includeNote ? { note: substitute(n.note) } : { note: undefined }),
        ...(depth === 0 && resolvedViewMode ? { viewMode: resolvedViewMode } : {}),
        children: walk(n.children, depth + 1),
        createdAt: now,
        updatedAt: now,
      };
      out.push(nextNode);
    }
    return out;
  };

  return walk(tpl.nodes, 0);
}

/** Render instantiated template nodes into clean Markdown for `.md` insertion. */
export function instantiateTemplateMarkdown(
  tpl: ComponentTemplateItem,
  values: Record<string, string | boolean>,
): string {
  const nodes = instantiateTemplateNodes(tpl, values);
  const renderNode = (n: OutlineNode, depth: number): string => {
    if (depth === 0) {
      const lines = [`## ${n.text}`];
      if (n.note) lines.push("", `> ${n.note}`);
      if (n.children.length > 0) {
        lines.push("", ...n.children.map((c) => renderNode(c, depth + 1)));
      }
      return lines.join("\n");
    }
    const indent = "  ".repeat(Math.max(0, depth - 1));
    const prefix = n.nodeType === "todo" ? "- [ ] " : "- ";
    const head = `${indent}${prefix}${n.text}`;
    if (n.children.length === 0) return head;
    return [head, ...n.children.map((c) => renderNode(c, depth + 1))].join("\n");
  };
  return nodes.map((n) => renderNode(n, 0)).join("\n\n");
}
