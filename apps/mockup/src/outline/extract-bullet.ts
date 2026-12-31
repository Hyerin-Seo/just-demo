/**
 * Extract specific outline bullet(s) or Storyline section(s) into a dedicated `.outline` or `.md` file,
 * like VS Code's "Extract to Component":
 *
 * 1. Creates a dedicated `.outline` or `.md` file with the extracted bullet(s) and all nested children
 * 2. Replaces the extracted spot in the original file with a clickable backlink `[[newFile]]`
 *    or live inline embed `![[newFile]]` (click to jump straight to the extracted file)
 * 3. Carries over ONLY the cited Library items (renumbering [7..10] -> [1..4]),
 *    plus attached Sticky Notes and Comment threads mapped to their exact child bullets / lines.
 */

import { generateNodeId, type OutlineNode } from "@vibe/outliner/core";
import { notice, openMenu } from "@just-demo/ui";
import { dirname, type TFile } from "@just-demo/vault";
import { openFile, vault } from "../app/store";
import { cloneCommentThreadsToTarget } from "../jenni/comments-store";
import { migrateCitedLibraryToDoc } from "../jenni/doc-library-store";
import { markdownToScaffold, scaffoldToMarkdown } from "../jenni/scaffold-sync";
import { cloneSlotMemosToTarget } from "../jenni/slot-memo-store";
import { cloneSubtreeFreshIds } from "./mirror-registry";
import { OUTLINE_EXTENSION, writeOutlineText } from "./outline-document";

export type ExtractTargetFormat = "md" | "outline";
export type ExtractPlacement = "link" | "embed";

export interface ExtractBulletsOptions {
  sourceFile: TFile;
  roots: OutlineNode[];
  selectedIds: string[];
  targetFormat: ExtractTargetFormat;
  placement: ExtractPlacement;
  onCommitSourceRoots?: (nextRoots: OutlineNode[]) => void;
}

/** Collect top-most selected nodes in tree order, skipping descendants whose ancestor is also selected. */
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

function collectSubtreeIds(nodes: OutlineNode[], out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    out.add(n.id);
    if (n.children.length) collectSubtreeIds(n.children, out);
  }
  return out;
}

function cloneFreshWithMap(node: OutlineNode, idMap: Map<string, string>): OutlineNode {
  const fresh = cloneSubtreeFreshIds(node);
  const mapWalk = (orig: OutlineNode, copy: OutlineNode) => {
    idMap.set(orig.id, copy.id);
    for (let i = 0; i < orig.children.length && i < copy.children.length; i++) {
      mapWalk(orig.children[i], copy.children[i]);
    }
  };
  mapWalk(node, fresh);
  return fresh;
}

function sanitizeFileTitle(raw: string): string {
  const cleaned = raw
    .replace(/\[[\d\s.,\-–]+\]/g, "")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a)
    .replace(/[*`#]/g, "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "추출된 노트";
  return cleaned.length > 48 ? cleaned.slice(0, 48).trim() : cleaned;
}

/**
 * Replace the extracted top-level selected bullet(s) in `roots` with a single
 * component reference bullet (`[[file]]` or `![[file]]`) at the first extracted bullet's exact position.
 */
function replaceExtractedNodesInTree(
  roots: OutlineNode[],
  extractedTopIds: Set<string>,
  replacement: OutlineNode,
): OutlineNode[] {
  let inserted = false;
  const walk = (list: OutlineNode[]): OutlineNode[] => {
    const out: OutlineNode[] = [];
    for (const n of list) {
      if (extractedTopIds.has(n.id)) {
        if (!inserted) {
          inserted = true;
          out.push(replacement);
        }
        continue;
      }
      if (n.children.length > 0) {
        out.push({ ...n, children: walk(n.children) });
      } else {
        out.push(n);
      }
    }
    return out;
  };
  return walk(roots);
}

interface SectionLineSpan {
  startLine: number;
  endLine: number;
  level: number;
}

/**
 * Map every Storyline node ID in `roots` to its exact 1-based heading line span in `md`.
 */
function mapMarkdownSectionSpans(md: string, roots: OutlineNode[]): Map<string, SectionLineSpan> {
  const lines = md.split("\n");
  const flatIds: string[] = [];
  const walk = (list: OutlineNode[]) => {
    for (const n of list) {
      flatIds.push(n.id);
      if (n.children.length) walk(n.children);
    }
  };
  walk(roots);

  const headingLines: Array<{ lineNo: number; level: number }> = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const f = /^\s*(`{3,}|~{3,})/.exec(lines[i]);
    if (f) {
      fence = fence === null ? f[1][0] : fence === f[1][0] ? null : fence;
    }
    if (fence === null) {
      const hm = /^(#{1,6})\s+(.+?)\s*$/.exec(lines[i]);
      if (hm) headingLines.push({ lineNo: i + 1, level: hm[1].length });
    }
  }

  const map = new Map<string, SectionLineSpan>();
  for (let idx = 0; idx < flatIds.length && idx < headingLines.length; idx++) {
    const start = headingLines[idx].lineNo;
    const level = headingLines[idx].level;
    let end = lines.length;
    for (let j = idx + 1; j < headingLines.length; j++) {
      if (headingLines[j].level <= level) {
        end = headingLines[j].lineNo - 1;
        break;
      }
    }
    map.set(flatIds[idx], { startLine: start, endLine: end, level });
  }
  return map;
}

interface TargetNodeInfo {
  id: string;
  text: string;
  sourceLine?: number;
}

/**
 * Parse a Markdown section body into real nested `OutlineNode[]` child bullets,
 * skipping `---` dividers and empty lines, and tracking exact 1-based source line numbers
 * so Sticky Notes & Comments map onto the exact child bullet.
 */
function parseMarkdownBodyToChildBullets(
  body: string,
  headingLineNo: number | undefined,
  nodeInfos: TargetNodeInfo[],
): OutlineNode[] {
  const now = Date.now();
  const rawLines = body.split("\n");
  const roots: OutlineNode[] = [];
  const stack: Array<{ indent: number; node: OutlineNode }> = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) continue;

    const sourceLine = headingLineNo !== undefined ? headingLineNo + 1 + i : undefined;

    const listMatch = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.+)$/.exec(line);
    if (listMatch) {
      const indent = listMatch[1].replace(/\t/g, "  ").length;
      const checkbox = listMatch[2];
      const text = listMatch[3].trim();
      const node: OutlineNode = {
        id: generateNodeId(),
        text,
        ...(checkbox !== undefined
          ? { nodeType: "todo" as const, isCompleted: checkbox.toLowerCase() === "x" }
          : {}),
        children: [],
        createdAt: now,
        updatedAt: now,
      };
      nodeInfos.push({ id: node.id, text, sourceLine });

      while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
        stack.pop();
      }
      if (stack.length === 0) {
        roots.push(node);
      } else {
        stack[stack.length - 1].node.children.push(node);
      }
      stack.push({ indent, node });
      continue;
    }

    const quoteMatch = /^>\s*(.+)$/.exec(trimmed);
    const text = quoteMatch ? quoteMatch[1].trim() : trimmed;
    const node: OutlineNode = {
      id: generateNodeId(),
      text,
      ...(quoteMatch ? { nodeType: "quote" as const } : {}),
      children: [],
      createdAt: now,
      updatedAt: now,
    };
    nodeInfos.push({ id: node.id, text, sourceLine });
    roots.push(node);
    stack.length = 0;
  }

  return roots;
}

function attachParsedBodiesAsChildren(
  nodes: OutlineNode[],
  bodyById: Map<string, string>,
  spanByOldId: Map<string, SectionLineSpan>,
  newToOldId: Map<string, string>,
  nodeInfos: TargetNodeInfo[],
): OutlineNode[] {
  return nodes.map((n) => {
    const oldId = newToOldId.get(n.id) ?? n.id;
    const span = spanByOldId.get(oldId);
    nodeInfos.push({ id: n.id, text: n.text, sourceLine: span?.startLine });

    const rawBody = bodyById.get(n.id) ?? "";
    const bodyChildren = rawBody.trim()
      ? parseMarkdownBodyToChildBullets(rawBody, span?.startLine, nodeInfos)
      : [];
    const subheadingChildren = attachParsedBodiesAsChildren(
      n.children,
      bodyById,
      spanByOldId,
      newToOldId,
      nodeInfos,
    );

    return {
      ...n,
      children: [...bodyChildren, ...subheadingChildren],
    };
  });
}

function remapNodeTreeCitations(nodes: OutlineNode[], remap: (t: string) => string): OutlineNode[] {
  return nodes.map((n) => ({
    ...n,
    text: remap(n.text),
    ...(n.note ? { note: remap(n.note) } : {}),
    children: remapNodeTreeCitations(n.children, remap),
  }));
}

function collectTargetNodeInfos(nodes: OutlineNode[], out: TargetNodeInfo[] = []): TargetNodeInfo[] {
  for (const n of nodes) {
    out.push({ id: n.id, text: n.text });
    if (n.children.length) collectTargetNodeInfos(n.children, out);
  }
  return out;
}

function collectTreePlainText(nodes: OutlineNode[]): string {
  const parts: string[] = [];
  const walk = (list: OutlineNode[]) => {
    for (const n of list) {
      parts.push(n.text);
      if (n.note) parts.push(n.note);
      if (n.children.length) walk(n.children);
    }
  };
  walk(nodes);
  return parts.join("\n");
}

export function extractBulletsToDedicatedFile(opts: ExtractBulletsOptions): TFile | null {
  const { sourceFile, roots, selectedIds, targetFormat, placement, onCommitSourceRoots } = opts;
  const picked = collectTopSelected(roots, selectedIds);
  if (picked.length === 0) {
    notice("추출할 불릿을 먼저 선택해 주세요.");
    return null;
  }

  const isSourceMd = sourceFile.extension === "md";
  const sourceMd = isSourceMd ? vault.read(sourceFile) : "";
  const sourceSubtreeIds = collectSubtreeIds(picked);
  const spanByOldId = isSourceMd ? mapMarkdownSectionSpans(sourceMd, roots) : new Map<string, SectionLineSpan>();

  let sourceLineRange: { from: number; to: number } | undefined;
  let firstHeadingLevel = 2;
  if (isSourceMd) {
    let minLine = Number.POSITIVE_INFINITY;
    let maxLine = 0;
    for (const id of sourceSubtreeIds) {
      const sp = spanByOldId.get(id);
      if (!sp) continue;
      if (sp.startLine < minLine) {
        minLine = sp.startLine;
        firstHeadingLevel = sp.level;
      }
      if (sp.endLine > maxLine) maxLine = sp.endLine;
    }
    if (minLine <= maxLine && Number.isFinite(minLine)) {
      sourceLineRange = { from: minLine, to: maxLine };
    }
  }

  const baseTitle = sanitizeFileTitle(picked[0].text || sourceFile.basename);
  const folder = dirname(sourceFile.path);
  const ext = targetFormat === "md" ? "md" : OUTLINE_EXTENSION;
  const targetPath = vault.getAvailablePathInFolder(folder, baseTitle, ext);

  const idMap = new Map<string, string>();
  const newToOldId = new Map<string, string>();
  const preparedNodes: OutlineNode[] = picked.map((n) => {
    const fresh = cloneFreshWithMap(n, idMap);
    for (const [o, nw] of idMap.entries()) newToOldId.set(nw, o);
    return fresh;
  });

  const originLink = isSourceMd ? `[[${sourceFile.basename}]]` : `[[${sourceFile.name}]]`;
  const frontmatter = [
    "---",
    `origin: "${originLink}"`,
    "---",
    "",
  ].join("\n");

  let rawMdContent = "";
  let rawOutlineNodes: OutlineNode[] = preparedNodes;
  const targetNodeInfos: TargetNodeInfo[] = [];

  if (isSourceMd) {
    const parsed = markdownToScaffold(sourceMd, roots);
    const mappedBodies = new Map<string, string>();
    for (const [oldId, body] of parsed.bodyById.entries()) {
      const newId = idMap.get(oldId) ?? oldId;
      mappedBodies.set(newId, body);
    }

    if (targetFormat === "md") {
      rawMdContent = scaffoldToMarkdown(preparedNodes, mappedBodies, frontmatter, 1);
    } else {
      rawOutlineNodes = attachParsedBodiesAsChildren(
        preparedNodes,
        mappedBodies,
        spanByOldId,
        newToOldId,
        targetNodeInfos,
      );
    }
  } else {
    if (targetFormat === "md") {
      rawMdContent = scaffoldToMarkdown(preparedNodes, new Map(), frontmatter, 1);
    } else {
      rawOutlineNodes = preparedNodes;
      collectTargetNodeInfos(rawOutlineNodes, targetNodeInfos);
    }
  }

  const rawTextForCitations =
    targetFormat === "md" ? rawMdContent : collectTreePlainText(rawOutlineNodes);

  // 1) Migrate ONLY the actually-cited Library items (e.g. [7,8,9,10] -> 4 items) & renumber [7..10] -> [1..4]
  const { count: libCount, remapCitations } = migrateCitedLibraryToDoc(
    sourceFile.path,
    targetPath,
    rawTextForCitations,
    rawOutlineNodes,
  );

  let createdFile: TFile | null = null;
  let finalMdText = "";

  if (targetFormat === "md") {
    finalMdText = remapCitations(rawMdContent);
    createdFile = vault.create(targetPath, finalMdText);
  } else {
    const finalOutlineNodes = remapNodeTreeCitations(rawOutlineNodes, remapCitations);
    const now = Date.now();
    const outlineText = writeOutlineText(
      {
        id: `ol-ext-${now}-${generateNodeId()}`,
        title: baseTitle,
        rootNodes: finalOutlineNodes,
        defaultView: "bullets",
        createdAt: now,
        updatedAt: now,
      },
      baseTitle,
    );
    createdFile = vault.create(targetPath, outlineText);
  }

  if (!createdFile) return null;

  // 2) Clone Sticky Notes attached to the extracted section / bullets (mapped to exact child bullet ID or lineNo)
  const stickyCount = cloneSlotMemosToTarget({
    sourcePath: sourceFile.path,
    targetPath: createdFile.path,
    sourceLineRange,
    sourceNodeIds: sourceSubtreeIds,
    nodeIdMap: idMap,
    targetMdText: targetFormat === "md" ? finalMdText : undefined,
    extractedText: rawTextForCitations,
    targetNodes: targetFormat === "outline" ? targetNodeInfos : undefined,
  });

  // 3) Clone Comment Threads mapped to exact child bullet ID or lineNo
  const commentCount = cloneCommentThreadsToTarget({
    sourcePath: sourceFile.path,
    targetPath: createdFile.path,
    sourceLineRange,
    sourceNodeIds: sourceSubtreeIds,
    nodeIdMap: idMap,
    targetMdText: targetFormat === "md" ? finalMdText : undefined,
    extractedText: rawTextForCitations,
    targetIsOutline: targetFormat === "outline",
    targetNodes: targetFormat === "outline" ? targetNodeInfos : undefined,
  });

  // 4) Replace the extracted spot in the original file with `[[newFile]]` or `![[newFile]]` (VS Code Extract to Component)
  const linkTarget = targetFormat === "md" ? createdFile.basename : createdFile.name;
  const refToken = placement === "embed" ? `![[${linkTarget}]]` : `[[${linkTarget}]]`;

  if (isSourceMd && sourceLineRange) {
    const lines = sourceMd.split("\n");
    const headingHashes = "#".repeat(Math.min(6, Math.max(1, firstHeadingLevel)));
    const headingTitle = picked[0].text.trim() || createdFile.basename;
    const replacementLines = [`${headingHashes} ${headingTitle}`, "", refToken, ""];
    lines.splice(
      sourceLineRange.from - 1,
      sourceLineRange.to - sourceLineRange.from + 1,
      ...replacementLines,
    );
    vault.modify(sourceFile, lines.join("\n"));
  } else if (!isSourceMd) {
    const now = Date.now();
    const topIds = new Set(picked.map((n) => n.id));
    const replacementNode: OutlineNode = {
      id: generateNodeId(),
      text: refToken,
      children: [],
      createdAt: now,
      updatedAt: now,
    };
    const nextRoots = replaceExtractedNodesInTree(roots, topIds, replacementNode);
    if (onCommitSourceRoots) {
      onCommitSourceRoots(nextRoots);
    } else {
      vault.modify(
        sourceFile,
        writeOutlineText(
          {
            id: `ol-${now}`,
            title: sourceFile.basename,
            rootNodes: nextRoots,
            defaultView: "bullets",
            createdAt: now,
            updatedAt: now,
          },
          sourceFile.basename,
        ),
      );
    }
  }

  // Open the newly extracted component page in a split tab beside the original
  openFile(createdFile.path, "split");

  const carried: string[] = [];
  if (libCount > 0) carried.push(`라이브러리 ${libCount}건`);
  if (stickyCount > 0) carried.push(`포스트잇 ${stickyCount}건`);
  if (commentCount > 0) carried.push(`댓글 ${commentCount}건`);
  const carriedSuffix = carried.length > 0 ? ` (${carried.join(" · ")} 함께 이식)` : "";
  const placeLabel = placement === "embed" ? "임베드" : "링크";

  notice(`"${createdFile.name}" 분리 완료 · 원본 자리에 ${placeLabel}(${refToken}) 자동 연결${carriedSuffix}`);
  return createdFile;
}

export function promptExtractBulletsToFile(opts: {
  sourceFile: TFile | null;
  roots: OutlineNode[];
  selectedIds: string[];
  anchorPoint?: { x: number; y: number };
  onCommitSourceRoots?: (nextRoots: OutlineNode[]) => void;
}) {
  const { sourceFile, roots, selectedIds, anchorPoint, onCommitSourceRoots } = opts;
  if (!sourceFile) {
    notice("원본 파일을 찾을 수 없습니다.");
    return;
  }
  const picked = collectTopSelected(roots, selectedIds);
  if (picked.length === 0) {
    notice("추출할 불릿을 먼저 선택해 주세요.");
    return;
  }

  let x = anchorPoint?.x;
  let y = anchorPoint?.y;
  if (x === undefined || y === undefined) {
    const firstId = picked[0].id;
    const rowEl = document.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(firstId)}"]`);
    const r = rowEl?.getBoundingClientRect();
    x = r ? Math.min(window.innerWidth - 280, Math.max(16, r.left + 32)) : 320;
    y = r ? Math.min(window.innerHeight - 220, Math.max(16, r.bottom + 6)) : 200;
  }

  const run = (targetFormat: ExtractTargetFormat, placement: ExtractPlacement) => {
    extractBulletsToDedicatedFile({
      sourceFile,
      roots,
      selectedIds,
      targetFormat,
      placement,
      onCommitSourceRoots,
    });
  };

  openMenu(
    { x, y },
    [
      {
        heading:
          picked.length > 1
            ? `전용 .outline 파일로 빼기 (${picked.length}개 묶음)`
            : "전용 .outline 파일로 빼기",
      },
      {
        title: "[[링크]]로 치환하여 .outline 빼기",
        onClick: () => run("outline", "link"),
      },
      {
        title: "![[임베드]]로 치환하여 .outline 빼기",
        onClick: () => run("outline", "embed"),
      },
      {
        heading: "전용 .md 노트로 빼기",
      },
      {
        title: "[[링크]]로 치환하여 .md 빼기",
        onClick: () => run("md", "link"),
      },
      {
        title: "![[임베드]]로 치환하여 .md 빼기",
        onClick: () => run("md", "embed"),
      },
    ],
  );
}
