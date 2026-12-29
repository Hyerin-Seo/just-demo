import type { OutlineNode } from "@vibe/outliner/core";

export interface MarkdownSection {
  id: string;
  level: number;
  title: string;
  /** Exact raw body lines belonging to this heading (before the next heading). */
  body: string;
}

export interface ParsedMarkdownDoc {
  preamble: string;
  baseLevel: number;
  sections: MarkdownSection[];
}

/**
 * Parse a Markdown document into preamble + flat list of heading sections,
 * preserving every byte of each section's body (and ignoring `#` inside fenced code blocks).
 */
export function parseMarkdownSections(md: string): ParsedMarkdownDoc {
  const lines = md.split("\n");
  const preambleLines: string[] = [];
  const rawSections: Array<{ level: number; title: string; bodyLines: string[] }> = [];

  let fence: string | null = null;
  let current: { level: number; title: string; bodyLines: string[] } | null = null;

  for (const line of lines) {
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f) {
      fence = fence === null ? f[1][0] : fence === f[1][0] ? null : fence;
    }

    const headingMatch = fence === null ? /^(#{1,6})\s+(.+?)\s*$/.exec(line) : null;
    if (headingMatch) {
      current = {
        level: headingMatch[1].length,
        title: headingMatch[2],
        bodyLines: [],
      };
      rawSections.push(current);
    } else if (current) {
      current.bodyLines.push(line);
    } else {
      preambleLines.push(line);
    }
  }

  const baseLevel = rawSections.length > 0 ? Math.min(...rawSections.map((s) => s.level)) : 2;
  const sections: MarkdownSection[] = rawSections.map((s, idx) => ({
    id: `sec-${idx}`,
    level: s.level,
    title: s.title,
    body: s.bodyLines.join("\n"),
  }));

  return {
    preamble: preambleLines.join("\n"),
    baseLevel,
    sections,
  };
}

const MEDIA_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg|pdf|mp4|webm|mov|m4v|ogv|mp3|wav|ogg|m4a)$/i;
const EMBED_OR_MEDIA_LINK_RE = /(!?)\[\[([^\]|#\n]+)(?:#[^\]|\n]+)?(?:\|[^\]\n]+)?\]\]/g;

function extractFirstAttachedTarget(body: string): string | undefined {
  EMBED_OR_MEDIA_LINK_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = EMBED_OR_MEDIA_LINK_RE.exec(body)) !== null) {
    const isEmbed = m[1] === "!";
    const target = m[2]?.trim();
    if (!target) continue;
    if (isEmbed || MEDIA_EXT_RE.test(target)) return target;
  }
  return undefined;
}

function bodyContainsTarget(body: string, target: string): boolean {
  const bare = target.split("/").pop() ?? target;
  return (
    body.includes(`[[${target}`) ||
    (bare.length > 0 && body.includes(`[[${bare}`))
  );
}

/**
 * Convert Markdown headings into a nested `@vibe/outliner` tree,
 * reusing existing node IDs when possible so focus/selection and body bindings stay stable.
 */
export function markdownToScaffold(
  md: string,
  prevNodes?: OutlineNode[],
): {
  nodes: OutlineNode[];
  bodyById: Map<string, string>;
  preamble: string;
  baseLevel: number;
} {
  const parsed = parseMarkdownSections(md);
  const now = Date.now();
  const bodyById = new Map<string, string>();

  // Pool of previous IDs by title so re-syncing from editor preserves IDs.
  const prevIdsByTitle = new Map<string, string[]>();
  const collectPrev = (list: OutlineNode[]) => {
    for (const n of list) {
      const key = n.text.trim();
      if (key) prevIdsByTitle.set(key, [...(prevIdsByTitle.get(key) ?? []), n.id]);
      if (n.children.length) collectPrev(n.children);
    }
  };
  if (prevNodes) collectPrev(prevNodes);

  const usedIds = new Set<string>();
  const takeId = (title: string, fallback: string) => {
    const queue = prevIdsByTitle.get(title.trim());
    while (queue && queue.length > 0) {
      const cand = queue.shift()!;
      if (!usedIds.has(cand)) {
        usedIds.add(cand);
        return cand;
      }
    }
    let id = fallback;
    let n = 1;
    while (usedIds.has(id)) id = `${fallback}-${n++}`;
    usedIds.add(id);
    return id;
  };

  const roots: OutlineNode[] = [];
  const stack: Array<{ level: number; node: OutlineNode }> = [];

  for (let i = 0; i < parsed.sections.length; i++) {
    const sec = parsed.sections[i];
    const id = takeId(sec.title, `sc-${i}-${Date.now().toString(36)}`);
    bodyById.set(id, sec.body);

    const embedTarget = extractFirstAttachedTarget(sec.body);
    const node: OutlineNode = {
      id,
      text: sec.title,
      ...(embedTarget ? { file: { target: embedTarget } } : {}),
      createdAt: now,
      updatedAt: now,
      children: [],
    };

    while (stack.length > 0 && stack[stack.length - 1].level >= sec.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].node.children.push(node);
    }
    stack.push({ level: sec.level, node });
  }

  return {
    nodes: roots,
    bodyById,
    preamble: parsed.preamble,
    baseLevel: parsed.baseLevel,
  };
}

/**
 * Rebuild Markdown from the updated Scaffold tree:
 * - Preserves `preamble` before the first heading.
 * - Moves each section's exact body along with its bullet (`node.id`).
 * - Adjusts heading level (`##`, `###`, `####`…) to match bullet nesting depth.
 * - Newly created bullets get a clean empty section body ready to write in.
 */
export function scaffoldToMarkdown(
  nodes: OutlineNode[],
  bodyById: Map<string, string>,
  preamble: string,
  baseLevel = 2,
): string {
  const chunks: string[] = [];

  const trimmedPreamble = preamble.replace(/\s+$/, "");
  if (trimmedPreamble) {
    chunks.push(trimmedPreamble + "\n");
  }

  const walk = (list: OutlineNode[], depth: number) => {
    for (const node of list) {
      const title = node.text.trim();
      if (title) {
        const level = Math.min(6, Math.max(1, baseLevel + depth));
        const hashes = "#".repeat(level);
        const rawBody = bodyById.get(node.id);
        if (rawBody !== undefined) {
          let body = rawBody;
          if (node.file?.target?.trim()) {
            const target = node.file.target.trim();
            if (!bodyContainsTarget(body, target)) {
              const link = /^https?:\/\//i.test(target)
                ? `[${target}](${target})`
                : `[[${target}]]`;
              const trimmed = body.replace(/\s+$/, "");
              body = trimmed ? `${trimmed}\n\n${link}\n\n` : `${link}\n\n`;
              bodyById.set(node.id, body);
            }
          }
          // Ensure a clean trailing blank line between sections without piling up extra newlines.
          const normalizedBody = body.length === 0 ? "\n\n" : body.endsWith("\n") ? body : body + "\n";
          chunks.push(`${hashes} ${title}\n${normalizedBody}`);
        } else {
          const initialLines: string[] = [];
          if (node.note?.trim()) {
            initialLines.push(node.note.trim());
          }
          if (node.file?.target?.trim()) {
            const target = node.file.target.trim();
            const link = /^https?:\/\//i.test(target)
              ? `[${target}](${target})`
              : `[[${target}]]`;
            initialLines.push(link);
          }
          if (initialLines.length > 0) {
            const body = `${initialLines.join("\n\n")}\n\n`;
            bodyById.set(node.id, body);
            chunks.push(`${hashes} ${title}\n${body}`);
          } else {
            chunks.push(`${hashes} ${title}\n\n\n`);
          }
        }
      }
      if (node.children.length > 0) {
        walk(node.children, depth + 1);
      }
    }
  };

  walk(nodes, 0);
  return chunks.join("\n").replace(/\n{4,}/g, "\n\n\n").replace(/\n+$/, "\n");
}

export interface DetectedParagraphBlock {
  /** 1-based line number where the block starts */
  lineNo: number;
  /** Preview snippet of the paragraph */
  preview: string;
  /** Clean short heading candidate derived from the block */
  suggestedTitle: string;
  /** True if the line is already a standalone bold label like **결정** */
  isStandaloneLabel: boolean;
}

function cleanSnippetForHeading(raw: string): string {
  const cleaned = raw
    .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "")
    .replace(/^\d+[.)]\s+/, "")
    .replace(/^>\s+/, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\([^)]*,\s*\d{4}[^)]*\)/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "새 섹션";
  // Split at first natural phrase boundary (colon, em-dash, sentence end)
  const colonIdx = cleaned.indexOf(":");
  if (colonIdx > 1 && colonIdx <= 24) {
    return cleaned.slice(0, colonIdx).trim();
  }
  const sentEnd = cleaned.search(/[.!?。]\s/);
  const base = sentEnd > 0 && sentEnd <= 28 ? cleaned.slice(0, sentEnd) : cleaned;
  return base.length > 24 ? `${base.slice(0, 24).trim()}…` : base;
}

/**
 * Detect logical paragraph/list blocks in a Markdown document that currently
 * have no `#` heading structure, skipping YAML frontmatter and fenced code blocks.
 */
export function detectParagraphBlocks(md: string): DetectedParagraphBlock[] {
  const lines = md.split("\n");
  const blocks: DetectedParagraphBlock[] = [];
  let i = 0;

  // Skip YAML frontmatter
  if (lines[0]?.trim() === "---") {
    i = 1;
    while (i < lines.length && lines[i].trim() !== "---") i++;
    i++;
  }

  let fence: string | null = null;
  let inBlock = false;

  for (; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f) {
      fence = fence === null ? f[1][0] : fence === f[1][0] ? null : fence;
      inBlock = true;
      continue;
    }
    if (fence !== null) continue;

    if (!trimmed) {
      inBlock = false;
      continue;
    }
    if (/^#{1,6}\s+/.test(trimmed)) {
      inBlock = false;
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      inBlock = false;
      continue;
    }

    if (!inBlock) {
      inBlock = true;
      const boldOnly = /^\*\*(.+?)\*\*$/.exec(trimmed);
      const isStandaloneLabel = Boolean(boldOnly) || (trimmed.length <= 28 && !/[.!?。]$/.test(trimmed) && !/^[-*+]\s/.test(trimmed));
      const preview = trimmed
        .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "")
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/\s+/g, " ")
        .trim();
      blocks.push({
        lineNo: i + 1,
        preview: preview.length > 46 ? `${preview.slice(0, 46).trim()}…` : preview,
        suggestedTitle: boldOnly ? boldOnly[1].trim() : cleanSnippetForHeading(trimmed),
        isStandaloneLabel,
      });
    }
  }
  return blocks;
}

/**
 * Promote a single 1-based line into a `##` outline section.
 * - If the line is a short standalone label / bold title, convert it in place to `## title`.
 * - Otherwise insert a `## suggestedTitle` heading directly above it.
 */
export function promoteLineToSection(md: string, lineNo: number): string {
  const lines = md.split("\n");
  const idx = lineNo - 1;
  if (idx < 0 || idx >= lines.length) return md;
  const trimmed = lines[idx].trim();
  if (!trimmed || /^#{1,6}\s+/.test(trimmed)) return md;

  const boldOnly = /^\*\*(.+?)\*\*$/.exec(trimmed);
  if (boldOnly) {
    lines[idx] = `## ${boldOnly[1].trim()}`;
    return lines.join("\n");
  }
  const isShortLine = trimmed.length <= 36 && !/[.!?。]$/.test(trimmed) && !/^[-*+>\d]/.test(trimmed);
  if (isShortLine) {
    lines[idx] = `## ${trimmed}`;
    return lines.join("\n");
  }
  const title = cleanSnippetForHeading(trimmed);
  lines.splice(idx, 0, `## ${title}`);
  return lines.join("\n");
}

/**
 * Automatically structure a Markdown document into `##` sections so the Outline
 * Scaffold immediately reflects the document's flow without manual `#` typing.
 * - Preserves existing `#` headings and frontmatter.
 * - Promotes standalone bold headings (`**소제목**`) in place.
 * - Groups unheaded paragraph runs (or all paragraphs when no headings exist) under `##` headings.
 */
export function autoStructureMarkdown(md: string): { next: string; addedCount: number } {
  const lines = md.split("\n");
  const parsed = parseMarkdownSections(md);
  const hasAnyHeading = parsed.sections.length > 0;

  let startIdx = 0;
  if (lines[0]?.trim() === "---") {
    startIdx = 1;
    while (startIdx < lines.length && lines[startIdx].trim() !== "---") startIdx++;
    startIdx++;
  }

  // Collect candidate blocks that sit outside headings (or everywhere if no headings exist)
  const out: string[] = lines.slice(0, startIdx);
  let fence: string | null = null;
  let inBlock = false;
  let currentHasHeading = false;
  let unheadedBlockCount = 0;
  let addedCount = 0;

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f) {
      fence = fence === null ? f[1][0] : fence === f[1][0] ? null : fence;
      out.push(line);
      inBlock = true;
      continue;
    }
    if (fence !== null) {
      out.push(line);
      continue;
    }

    if (!trimmed) {
      inBlock = false;
      out.push(line);
      continue;
    }

    if (/^#{1,6}\s+/.test(trimmed)) {
      currentHasHeading = true;
      unheadedBlockCount = 0;
      inBlock = false;
      out.push(line);
      continue;
    }

    if (!inBlock) {
      inBlock = true;
      const boldOnly = /^\*\*(.+?)\*\*$/.exec(trimmed);
      if (boldOnly) {
        out.push(`## ${boldOnly[1].trim()}`);
        currentHasHeading = true;
        unheadedBlockCount = 0;
        addedCount++;
        continue;
      }

      if (!hasAnyHeading) {
        // When the entire doc has no headings, give every logical paragraph block a clean `##` heading.
        const isShortStandalone = trimmed.length <= 32 && !/[.!?。]$/.test(trimmed) && !/^[-*+>\d]/.test(trimmed);
        if (isShortStandalone) {
          out.push(`## ${trimmed}`);
        } else {
          out.push(`## ${cleanSnippetForHeading(trimmed)}`);
          out.push(line);
        }
        addedCount++;
        continue;
      }

      // When some headings exist, structure long unheaded runs (every 2 paragraphs without a heading, or preamble paragraphs)
      if (!currentHasHeading) {
        unheadedBlockCount++;
        if (unheadedBlockCount === 1) {
          out.push(`## ${cleanSnippetForHeading(trimmed)}`);
          out.push(line);
          addedCount++;
          continue;
        }
      }
    }

    out.push(line);
  }

  return { next: out.join("\n"), addedCount };
}
