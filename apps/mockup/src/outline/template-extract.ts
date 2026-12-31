/**
 * Reusable Component Template extraction & instantiation for `@vibe/outliner` and `.md` Storyline.
 *
 * Keeps the original document 100% untouched, converts concrete text & media attachments into
 * reusable placeholder slots + exposed State properties (`속성`), records a backlink to the
 * origin document (`originPath` / `originTitle`), saves into `templateStore`, and opens the
 * dedicated Left Sidebar `템플릿` tab directly on the new component's State Inspector.
 */

import { generateNodeId, type OutlineNode } from "@vibe/outliner/core";
import { notice, openSuggest } from "@just-demo/ui";
import type { TFile } from "@just-demo/vault";
import { vault } from "../app/store";
import { markdownToScaffold } from "../jenni/scaffold-sync";
import {
  addComponentTemplate,
  bumpTemplateUsage,
  getDefaultPropValues,
  instantiateTemplateNodes,
  openTemplatesSidebar,
  templateStore,
  type TemplatePropDef,
} from "../jenni/template-store";
import { insertNodesIntoTree } from "./mirror-registry";

const IMAGE_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg)$/i;
const VIDEO_EXT_RE = /\.(?:mp4|webm|mov|m4v|ogv)$/i;
const AUDIO_EXT_RE = /\.(?:mp3|wav|ogg|m4a)$/i;
const PDF_EXT_RE = /\.pdf$/i;

function mediaPlaceholderForTarget(target: string): string {
  if (/^https?:\/\//i.test(target)) return "[웹 링크 삽입]";
  if (IMAGE_EXT_RE.test(target)) return "[이미지 삽입]";
  if (VIDEO_EXT_RE.test(target)) return "[영상 삽입]";
  if (AUDIO_EXT_RE.test(target)) return "[오디오 삽입]";
  if (PDF_EXT_RE.test(target)) return "[PDF 첨부]";
  return "[파일 첨부]";
}

interface ExtractAnalysis {
  hasDayPattern: boolean;
  hasMedia: boolean;
  hasNote: boolean;
  isTable: boolean;
  firstTitleClean: string;
}

function templatizeChildText(raw: string): string {
  const trimmed = raw
    .replace(/\[[\d\s.,\-–]+\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!trimmed) return "{{텍스트를 입력하세요}}";

  const embedOnly = /^!\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]$/.exec(trimmed);
  if (embedOnly) return mediaPlaceholderForTarget(embedOnly[1].trim());

  const kvMatch = /^([^:：]{1,20})\s*([:：])\s*(.+)$/.exec(trimmed);
  if (kvMatch) {
    const cleanKey = kvMatch[1].replace(/\*\*/g, "").trim();
    const sep = kvMatch[2];
    const rest = kvMatch[3].trim();
    return `${cleanKey}${sep} ${rest.length <= 24 ? "{{입력}}" : "{{내용을 입력하세요}}"}`;
  }

  return "{{텍스트를 입력하세요}}";
}

function templatizeNodeTree(
  node: OutlineNode,
  depth: number,
  analysis: ExtractAnalysis,
): OutlineNode {
  const now = Date.now();
  const templatedChildren = node.children.map((ch) => templatizeNodeTree(ch, depth + 1, analysis));

  if (node.file?.target) {
    analysis.hasMedia = true;
    templatedChildren.unshift({
      id: generateNodeId(),
      text: mediaPlaceholderForTarget(node.file.target),
      children: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  const inlineEmbed = /!\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/.exec(node.text);
  if (inlineEmbed && !node.file?.target) {
    analysis.hasMedia = true;
    const slotLabel = mediaPlaceholderForTarget(inlineEmbed[1].trim());
    if (!templatedChildren.some((c) => c.text === slotLabel)) {
      templatedChildren.unshift({
        id: generateNodeId(),
        text: slotLabel,
        children: [],
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  if (node.note?.trim()) analysis.hasNote = true;
  if (node.viewMode === "table") analysis.isTable = true;

  let text: string;
  if (depth === 0) {
    const isDay = /^(?:\d+\.\s*)?Day\s*\d+/i.test(node.text.trim());
    if (isDay) {
      analysis.hasDayPattern = true;
      text = "{{day}} — {{title}}";
    } else {
      text = "{{title}}";
    }
  } else {
    text = templatizeChildText(node.text);
  }

  return {
    id: generateNodeId(),
    text,
    ...(node.nodeType ? { nodeType: node.nodeType } : {}),
    ...(node.viewMode ? { viewMode: node.viewMode } : {}),
    ...(node.note?.trim() ? { note: "{{summary}}" } : {}),
    children: templatedChildren,
    createdAt: now,
    updatedAt: now,
  };
}

function collectTopSelected(roots: OutlineNode[], selectedIds: string[]): OutlineNode[] {
  const idSet = new Set(selectedIds);
  const out: OutlineNode[] = [];
  const walk = (list: OutlineNode[]) => {
    for (const n of list) {
      if (idSet.has(n.id)) {
        out.push(n);
        continue;
      }
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(roots);
  return out;
}

function cleanDisplayTitle(raw: string): string {
  const cleaned = raw
    .replace(/\[[\d\s.,\-–]+\]/g, "")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a)
    .replace(/[*`#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.slice(0, 34).trim() || "새 컴포넌트";
}

function parseMdBodyIntoTemplateChildren(body: string, analysis: ExtractAnalysis): OutlineNode[] {
  const now = Date.now();
  const lines = body.split("\n");
  const out: OutlineNode[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) continue;
    const stripped = trimmed.replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "");
    const embedMatch = /!\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/.exec(stripped);
    if (embedMatch) analysis.hasMedia = true;
    if (embedMatch && stripped.replace(embedMatch[0], "").trim().length === 0) {
      out.push({
        id: generateNodeId(),
        text: mediaPlaceholderForTarget(embedMatch[1].trim()),
        children: [],
        createdAt: now,
        updatedAt: now,
      });
      continue;
    }
    const children: OutlineNode[] = embedMatch
      ? [
          {
            id: generateNodeId(),
            text: mediaPlaceholderForTarget(embedMatch[1].trim()),
            children: [],
            createdAt: now,
            updatedAt: now,
          },
        ]
      : [];
    out.push({
      id: generateNodeId(),
      text: templatizeChildText(stripped),
      children,
      createdAt: now,
      updatedAt: now,
    });
  }
  return out;
}

/**
 * Extract selected bullets into a reusable Component Template (with auto-detected State properties
 * & origin backlink) and open it immediately in the dedicated Left Sidebar `템플릿` tab.
 */
export function promptExtractToTemplate(opts: {
  sourceFile: TFile | null;
  roots: OutlineNode[];
  selectedIds: string[];
  anchorPoint?: { x: number; y: number };
}) {
  const { sourceFile, roots, selectedIds } = opts;
  if (!sourceFile) {
    notice("원본 파일을 찾을 수 없습니다.");
    return;
  }
  const picked = collectTopSelected(roots, selectedIds);
  if (picked.length === 0) {
    notice("템플릿으로 만들 불릿을 먼저 선택해 주세요.");
    return;
  }

  const firstTitleClean = cleanDisplayTitle(picked[0].text || sourceFile.basename);
  const analysis: ExtractAnalysis = {
    hasDayPattern: false,
    hasMedia: false,
    hasNote: false,
    isTable: false,
    firstTitleClean,
  };

  const isSourceMd = sourceFile.extension === "md";
  let templatedNodes: OutlineNode[];

  if (isSourceMd) {
    const sourceMd = vault.read(sourceFile);
    const parsed = markdownToScaffold(sourceMd, roots);
    const convertMdNode = (n: OutlineNode, depth: number): OutlineNode => {
      const body = parsed.bodyById.get(n.id) ?? "";
      const bodyChildren = body.trim() ? parseMdBodyIntoTemplateChildren(body, analysis) : [];
      const subChildren = n.children.map((ch) => convertMdNode(ch, depth + 1));
      const now = Date.now();
      analysis.hasNote = true;
      return {
        id: generateNodeId(),
        text: depth === 0 ? "{{title}}" : templatizeChildText(n.text),
        note: "{{summary}}",
        children: [...bodyChildren, ...subChildren],
        createdAt: now,
        updatedAt: now,
      };
    };
    templatedNodes = picked.map((n) => convertMdNode(n, 0));
  } else {
    templatedNodes = picked.map((n) => templatizeNodeTree(n, 0, analysis));
  }

  // Build exposed State properties dynamically from the extracted structure
  const props: TemplatePropDef[] = [];
  if (analysis.hasDayPattern) {
    props.push({
      key: "day",
      label: "일차 (Day)",
      type: "text",
      defaultValue: "Day 1",
      placeholder: "예: Day 1",
    });
  }
  props.push({
    key: "title",
    label: "제목",
    type: "text",
    defaultValue: firstTitleClean.replace(/^(?:\d+\.\s*)?Day\s*\d+\s*[—\-–:]?\s*/i, "").trim() || "새 섹션",
    placeholder: "제목을 입력하세요",
  });
  if (analysis.hasNote) {
    props.push({
      key: "summary",
      label: "한 줄 요약",
      type: "text",
      defaultValue: "",
      placeholder: "핵심 요약을 입력하세요",
    });
    props.push({
      key: "includeNote",
      label: "요약 메모",
      type: "boolean",
      defaultValue: true,
    });
  }
  props.push({
    key: "viewMode",
    label: "표시 형식",
    type: "select",
    defaultValue: analysis.isTable ? "테이블 (Dataview)" : "불릿",
    options: ["불릿", "테이블 (Dataview)"],
  });
  if (analysis.hasMedia) {
    props.push({
      key: "includeMedia",
      label: "미디어 슬롯",
      type: "boolean",
      defaultValue: true,
    });
  }

  const created = addComponentTemplate({
    title: `${firstTitleClean} 템플릿`,
    category: "발췌된 컴포넌트",
    description: `"${sourceFile.name}"에서 발췌한 재사용 구조 컴포넌트 (${picked.length}개 블록 · 속성 ${props.length}개)`,
    originPath: sourceFile.path,
    originTitle: sourceFile.name,
    nodes: templatedNodes,
    props,
  });

  openTemplatesSidebar(created.id);
  notice(`"${created.title}" 컴포넌트 템플릿 생성 완료 (원본은 그대로 유지됨)`);
}

/**
 * Pick a saved template from `templateStore` and instantiate a fresh copy right below `targetNodeId`.
 */
export function promptInsertTemplateIntoOutline(opts: {
  roots: OutlineNode[];
  targetNodeId: string | null;
  onCommitRoots: (nextRoots: OutlineNode[]) => void;
}) {
  const { roots, targetNodeId, onCommitRoots } = opts;
  const templates = templateStore.get().items;

  if (templates.length === 0) {
    notice("저장된 템플릿이 없습니다. 먼저 불릿에서 '템플릿으로 빼기…'로 템플릿을 만들어 보세요.");
    return;
  }

  openSuggest({
    placeholder: `템플릿 불러오기 (${templates.length}개) — 선택하면 현재 위치에 삽입`,
    items: templates.map((t) => ({
      id: t.id,
      text: t.title,
      note: t.originTitle ? `원본: ${t.originTitle}` : t.description,
      aux: `속성 ${t.props.length}`,
    })),
    onChoose: (item) => {
      const tpl = templates.find((t) => t.id === item.id);
      if (!tpl) return;
      const toInsert = instantiateTemplateNodes(tpl, getDefaultPropValues(tpl));
      if (toInsert.length === 0) return;
      const next = insertNodesIntoTree(roots, toInsert, targetNodeId, "after");
      onCommitRoots(next);
      bumpTemplateUsage(tpl.id);
      notice(`"${tpl.title}" 템플릿을 삽입했습니다.`);
    },
  });
}
