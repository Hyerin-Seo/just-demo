/** Lightweight metadata parsing — the parts of Obsidian's MetadataCache this demo needs. */

export interface LinkRef {
  /** Raw target as written: "Note", "folder/Note", "Note.md", "image.png". */
  target: string;
  subpath: string; // "#Heading" or "#^block" or ""
  alias: string | null;
  embed: boolean;
  kind: "wiki" | "markdown";
  /** Offsets of the whole match in the document. */
  from: number;
  to: number;
  /** Offsets of the target text only (what a rename rewrites). */
  targetFrom: number;
  targetTo: number;
}

export interface HeadingRef {
  level: number;
  text: string;
  line: number; // 0-based
  from: number;
}

export interface TagRef {
  tag: string; // without "#"
  from: number;
}

/** Ranges [from, to) of fenced code blocks, inline code and the front matter. */
export function codeRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const fm = frontMatterRange(text);
  if (fm) ranges.push([0, fm.end]);
  const fence = /^(\s*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\1?\2[^\n]*(?=\n|$)|$)/gm;
  let m: RegExpExecArray | null;
  while ((m = fence.exec(text))) ranges.push([m.index, m.index + m[0].length]);
  const inline = /(`+)(?!`)[^\n]*?[^`]\1(?!`)/g;
  while ((m = inline.exec(text))) {
    if (!inRanges(ranges, m.index)) ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

function inRanges(ranges: Array<[number, number]>, pos: number): boolean {
  for (const [a, b] of ranges) if (pos >= a && pos < b) return true;
  return false;
}

export function parseLinks(text: string): LinkRef[] {
  const skip = codeRanges(text);
  const out: LinkRef[] = [];
  const wiki = /(!?)\[\[([^\[\]|#\n]*)(#[^\[\]|\n]*)?(?:\|([^\[\]\n]*))?\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = wiki.exec(text))) {
    if (inRanges(skip, m.index)) continue;
    const embed = m[1] === "!";
    const targetFrom = m.index + m[1].length + 2;
    out.push({
      target: m[2],
      subpath: m[3] ?? "",
      alias: m[4] ?? null,
      embed,
      kind: "wiki",
      from: m.index,
      to: m.index + m[0].length,
      targetFrom,
      targetTo: targetFrom + m[2].length,
    });
  }
  const md = /(!?)\[([^\]\n]*)\]\(([^)\s]+)\)/g;
  while ((m = md.exec(text))) {
    if (inRanges(skip, m.index)) continue;
    const href = m[3];
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) continue; // external URL
    const hashAt = href.indexOf("#");
    const rawTarget = hashAt === -1 ? href : href.slice(0, hashAt);
    let target = rawTarget;
    try {
      target = decodeURI(rawTarget);
    } catch {
      /* keep raw */
    }
    const targetFrom = m.index + m[1].length + 1 + m[2].length + 2;
    out.push({
      target,
      subpath: hashAt === -1 ? "" : href.slice(hashAt),
      alias: m[2],
      embed: m[1] === "!",
      kind: "markdown",
      from: m.index,
      to: m.index + m[0].length,
      targetFrom,
      targetTo: targetFrom + rawTarget.length,
    });
  }
  return out.sort((a, b) => a.from - b.from);
}

export function parseHeadings(text: string): HeadingRef[] {
  const skip = codeRanges(text);
  const out: HeadingRef[] = [];
  const re = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/gm;
  let m: RegExpExecArray | null;
  let line = 0;
  let counted = 0;
  while ((m = re.exec(text))) {
    if (inRanges(skip, m.index)) continue;
    for (; counted < m.index; counted++) if (text.charCodeAt(counted) === 10) line++;
    out.push({ level: m[1].length, text: m[2], line, from: m.index });
  }
  return out;
}

export function parseTags(text: string): TagRef[] {
  const skip = codeRanges(text);
  const out: TagRef[] = [];
  const re = /(^|[\s(])#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/gmu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const at = m.index + m[1].length;
    if (inRanges(skip, at)) continue;
    out.push({ tag: m[2], from: at });
  }
  const fm = parseFrontMatter(text);
  const fmTags = fm?.data.tags;
  if (Array.isArray(fmTags)) for (const t of fmTags) out.push({ tag: String(t).replace(/^#/, ""), from: 0 });
  else if (typeof fmTags === "string" && fmTags) out.push({ tag: fmTags.replace(/^#/, ""), from: 0 });
  return out;
}

/* ---------------- Front matter (YAML subset) ---------------- */

export type FrontMatterValue = string | number | boolean | null | string[];
export type FrontMatter = Record<string, FrontMatterValue>;

export function frontMatterRange(text: string): { start: number; bodyStart: number; end: number } | null {
  if (!text.startsWith("---\n") && text !== "---" && !text.startsWith("---\r\n")) return null;
  const close = /\n---[ \t]*(\n|$)/g;
  close.lastIndex = 3;
  const m = close.exec(text);
  if (!m) return null;
  return { start: 0, bodyStart: 4, end: m.index + m[0].length };
}

function parseScalar(raw: string): FrontMatterValue {
  const v = raw.trim();
  if (v === "") return null;
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) return v.slice(1, -1);
  if (v === "true") return true;
  if (v === "false") return false;
  if (v === "null" || v === "~") return null;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v.startsWith("[") && v.endsWith("]")) {
    return v
      .slice(1, -1)
      .split(",")
      .map((s) => String(parseScalar(s) ?? ""))
      .filter(Boolean);
  }
  return v;
}

export function parseFrontMatter(text: string): { data: FrontMatter; range: { start: number; end: number } } | null {
  const r = frontMatterRange(text);
  if (!r) return null;
  const body = text.slice(r.bodyStart, Math.max(r.bodyStart, r.end - 4)).replace(/\n---[ \t]*\n?$/, "");
  const data: FrontMatter = {};
  let currentKey: string | null = null;
  for (const line of body.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const item = line.match(/^\s+-\s*(.*)$/);
    if (item && currentKey) {
      const prev = data[currentKey];
      const list = Array.isArray(prev) ? prev : [];
      list.push(String(parseScalar(item[1]) ?? ""));
      data[currentKey] = list;
      continue;
    }
    const kv = line.match(/^([^:\s][^:]*):\s?(.*)$/);
    if (kv) {
      currentKey = kv[1].trim();
      data[currentKey] = parseScalar(kv[2]);
    }
  }
  return { data, range: { start: r.start, end: r.end } };
}

function needsQuotes(s: string): boolean {
  return s === "" || /^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(s) || /:\s|\s#/.test(s) || /^(true|false|null|~|-?\d+(\.\d+)?)$/.test(s);
}

function formatScalar(v: FrontMatterValue): string {
  if (v === null) return "";
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return "";
  return needsQuotes(v) ? JSON.stringify(v) : v;
}

export function stringifyFrontMatter(data: FrontMatter): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (Array.isArray(v)) {
      lines.push(`${k}:`);
      for (const item of v) lines.push(`  - ${formatScalar(item)}`);
    } else {
      const s = formatScalar(v);
      lines.push(s === "" ? `${k}:` : `${k}: ${s}`);
    }
  }
  return `---\n${lines.join("\n")}\n---\n`;
}
