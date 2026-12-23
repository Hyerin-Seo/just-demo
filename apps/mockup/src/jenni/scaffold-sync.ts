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
