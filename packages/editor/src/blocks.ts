/**
 * Markdown blocks as Jenni's block handle sees them: a paragraph, a heading, a table, a quote,
 * a code or math block — and a list item together with its nested children (one outline node).
 * Everything works on an array of lines; line numbers are 0-based and `to` is inclusive.
 */

export type BlockKind =
  | "paragraph"
  | "heading"
  | "bullet"
  | "ordered"
  | "task"
  | "quote"
  | "callout"
  | "code"
  | "math"
  | "table"
  | "hr"
  | "frontmatter";

export interface MdBlock {
  from: number;
  to: number;
  kind: BlockKind;
  /** Heading level (1–6). */
  level?: number;
  /** Leading whitespace of the first line (list items). */
  indent: string;
}

/** What a block can be turned into (Jenni's "변환" submenu and the slash menu). */
export type ConvertKind = "paragraph" | "h1" | "h2" | "h3" | "h4" | "bullet" | "ordered" | "task" | "code" | "table" | "quote";

const LIST_RE = /^(\s*)([-*+]|\d+[.)])(\s+\[.\])?(\s+|$)/;
const HEADING_RE = /^(#{1,6})\s/;
const HR_RE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE_RE = /^\s*(`{3,}|~{3,})/;

const isBlank = (s: string | undefined) => s === undefined || s.trim() === "";
const indentWidth = (s: string) => {
  let w = 0;
  for (const c of s) {
    if (c === " ") w += 1;
    else if (c === "\t") w += 4;
    else break;
  }
  return w;
};
const isListLine = (s: string) => LIST_RE.test(s);
const isTableLine = (s: string) => s.trimStart().startsWith("|");
const isQuoteLine = (s: string) => /^\s*>/.test(s);

/** Lines that start a block of their own, so a paragraph stops before them. */
function startsBlock(s: string): boolean {
  return HEADING_RE.test(s) || isListLine(s) || isTableLine(s) || isQuoteLine(s) || FENCE_RE.test(s) || /^\s*\$\$/.test(s) || HR_RE.test(s);
}

/** Fenced regions (frontmatter, ``` code, $$ math) that swallow every line inside them. */
export function fencedRegions(lines: string[]): MdBlock[] {
  const out: MdBlock[] = [];
  let i = 0;
  if (lines[0]?.trim() === "---") {
    for (let j = 1; j < lines.length; j++) {
      if (lines[j].trim() === "---") {
        out.push({ from: 0, to: j, kind: "frontmatter", indent: "" });
        i = j + 1;
        break;
      }
    }
  }
  for (; i < lines.length; i++) {
    const f = FENCE_RE.exec(lines[i]);
    if (f) {
      const mark = f[1];
      let j = i + 1;
      while (j < lines.length && !(lines[j].trim().startsWith(mark[0].repeat(mark.length)) && lines[j].trim().replace(new RegExp(`^\\${mark[0]}+`), "").trim() === "")) j++;
      out.push({ from: i, to: Math.min(j, lines.length - 1), kind: "code", indent: /^\s*/.exec(lines[i])![0] });
      i = j;
      continue;
    }
    if (/^\s*\$\$/.test(lines[i])) {
      const one = /^\s*\$\$.*\$\$\s*$/.test(lines[i]) && lines[i].trim().length > 4;
      let j = i;
      if (!one) {
        j = i + 1;
        while (j < lines.length && !/\$\$\s*$/.test(lines[j])) j++;
      }
      out.push({ from: i, to: Math.min(j, lines.length - 1), kind: "math", indent: "" });
      i = j;
    }
  }
  return out;
}

function listKind(s: string): BlockKind {
  const m = LIST_RE.exec(s)!;
  if (m[3]) return "task";
  return /\d/.test(m[2]) ? "ordered" : "bullet";
}

/** The list item starting at line i, with every nested line under it. */
function listSubtree(lines: string[], i: number, regions: MdBlock[]): MdBlock {
  const base = indentWidth(lines[i]);
  let to = i;
  let j = i + 1;
  while (j < lines.length) {
    const region = regions.find((r) => r.from === j);
    if (isBlank(lines[j])) {
      // Blank lines belong to the item only when deeper content follows them.
      let k = j;
      while (k < lines.length && isBlank(lines[k])) k++;
      if (k < lines.length && indentWidth(lines[k]) > base) {
        j = k;
        continue;
      }
      break;
    }
    const w = indentWidth(lines[j]);
    if (w > base) {
      to = region ? region.to : j;
      j = to + 1;
      continue;
    }
    // A lazy continuation line (not indented, not a new block) still belongs to the item.
    if (!startsBlock(lines[j]) && j === to + 1) {
      to = j;
      j++;
      continue;
    }
    break;
  }
  return { from: i, to, kind: listKind(lines[i]), indent: /^\s*/.exec(lines[i])![0] };
}

/** The block that owns line `i`, or null on a blank line. */
export function blockAtLine(lines: string[], i: number, regions = fencedRegions(lines)): MdBlock | null {
  if (i < 0 || i >= lines.length) return null;
  const region = regions.find((r) => r.from <= i && i <= r.to);
  // A fence nested in a list item belongs to the item (handled below via the list walk).
  if (region && !(region.indent && region.kind === "code")) return region;
  const line = lines[i];
  if (isBlank(line) && !region) return null;

  // Inside a list item? Walk up to the nearest item whose subtree reaches this line.
  for (let k = i; k >= 0; k--) {
    if (isBlank(lines[k]) && k !== i) {
      // keep walking only while indented content continues upward
      if (indentWidth(line) === 0) break;
      continue;
    }
    if (isListLine(lines[k])) {
      const sub = listSubtree(lines, k, regions);
      if (sub.to >= i) {
        // Prefer the deepest item that contains i: that is the first one met walking up.
        return sub;
      }
      if (indentWidth(lines[k]) === 0) break;
    } else if (k !== i && indentWidth(lines[k]) === 0 && startsBlock(lines[k])) break;
  }
  if (region) return region;

  if (HEADING_RE.test(line)) return { from: i, to: i, kind: "heading", level: HEADING_RE.exec(line)![1].length, indent: "" };
  if (HR_RE.test(line)) return { from: i, to: i, kind: "hr", indent: "" };
  const grow = (test: (s: string) => boolean, kind: BlockKind): MdBlock => {
    let from = i;
    let to = i;
    while (from > 0 && test(lines[from - 1])) from--;
    while (to < lines.length - 1 && test(lines[to + 1])) to++;
    return { from, to, kind, indent: "" };
  };
  if (isTableLine(line)) return grow(isTableLine, "table");
  if (isQuoteLine(line)) {
    const b = grow(isQuoteLine, "quote");
    if (/^\s*>\s*\[!/.test(lines[b.from])) b.kind = "callout";
    return b;
  }
  const inParagraph = (k: number) => !isBlank(lines[k]) && !startsBlock(lines[k]) && !regions.some((r) => r.from <= k && k <= r.to);
  let from = i;
  let to = i;
  while (from > 0 && inParagraph(from - 1)) from--;
  while (to < lines.length - 1 && inParagraph(to + 1)) to++;
  return { from, to, kind: "paragraph", indent: "" };
}

/** Every top-level block in order (list items count once, with their children). */
export function topLevelBlocks(lines: string[]): MdBlock[] {
  const regions = fencedRegions(lines);
  const out: MdBlock[] = [];
  for (let i = 0; i < lines.length; ) {
    const b = blockAtLine(lines, i, regions);
    if (!b) {
      i++;
      continue;
    }
    // Climb to the outermost list item so nested items are not listed twice.
    let top = b;
    if (b.indent) {
      for (const o of out) if (o.from <= b.from && b.to <= o.to) top = o;
    }
    if (top === b) out.push(b);
    i = b.to + 1;
  }
  return out;
}

const isListKind = (k: BlockKind) => k === "bullet" || k === "ordered" || k === "task";

/** Swap the leading `from` indent for `to` on every line that has it. */
function reindent(lines: string[], from: string, to: string): string[] {
  if (from === to) return lines;
  return lines.map((l) => (l.startsWith(from) && !isBlank(l) ? to + l.slice(from.length) : l));
}

const MARK = "\u0000block-mark\u0000";

/** Remove the lines of a block and collapse the blank lines it leaves behind. */
function cut(lines: string[], from: number, to: number): string[] {
  const out = [...lines.slice(0, from), ...lines.slice(to + 1)];
  if (from > 0 && isBlank(out[from - 1]) && (from >= out.length || isBlank(out[from]))) out.splice(from - 1, 1);
  else if (from === 0 && out.length && isBlank(out[0])) out.splice(0, 1);
  return out;
}

/** Put `body` where the mark is, with blank lines around it unless it sits tight in a list. */
function paste(lines: string[], body: string[], tight: boolean): { lines: string[]; at: number } {
  const k = lines.indexOf(MARK);
  const before = lines.slice(0, k);
  const after = lines.slice(k + 1);
  const pre = !tight && before.length && !isBlank(before[before.length - 1]) ? [""] : [];
  const post = !tight && after.length && !isBlank(after[0]) ? [""] : [];
  return { lines: [...before, ...pre, ...body, ...post, ...after], at: before.length + pre.length };
}

const ORDERED_RE = /^(\s*)(\d+)([.)])(\s)/;

/**
 * Renumber the numbered lists that touch lines [from, to]: each run of sibling items counts up
 * from its smallest number, so "2. 1. 3." after a move reads "1. 2. 3." again.
 */
export function renumberOrdered(lines: string[], from: number, to: number, startAt?: number): string[] {
  const out = [...lines];
  const done = new Set<number>();
  for (let i = Math.max(0, from); i <= Math.min(to, out.length - 1); i++) {
    const m = ORDERED_RE.exec(out[i]);
    if (!m || done.has(i)) continue;
    const indent = m[1];
    const w = indentWidth(indent);
    const sameRun = (k: number) => {
      const l = out[k];
      if (isBlank(l)) return "stop";
      const mm = ORDERED_RE.exec(l);
      if (mm && mm[1] === indent) return "item";
      if (indentWidth(l) > w) return "child";
      return "stop";
    };
    let a = i;
    while (a > 0 && sameRun(a - 1) !== "stop") a--;
    let b = i;
    while (b < out.length - 1 && sameRun(b + 1) !== "stop") b++;
    const items: number[] = [];
    for (let k = a; k <= b; k++) if (sameRun(k) === "item") items.push(k);
    const start = startAt ?? Math.min(...items.map((k) => Number(ORDERED_RE.exec(out[k])![2])));
    items.forEach((k, n) => {
      out[k] = out[k].replace(ORDERED_RE, (_x, ind, _num, delim, sp) => `${ind}${start + n}${delim}${sp}`);
      done.add(k);
    });
  }
  return out;
}

export interface MoveResult {
  lines: string[];
  /** First line of the moved block in the result. */
  at: number;
}

/**
 * Move a block before or after another one — Jenni's ⋮⋮ drag. A list item keeps its children;
 * dropped next to another list item it takes that item's indent (a sibling there).
 * Returns null when the drop changes nothing (onto itself or inside its own subtree).
 */
export function moveBlock(lines: string[], src: MdBlock, target: MdBlock, place: "before" | "after"): MoveResult | null {
  const ins = place === "before" ? target.from : target.to + 1;
  // After its own parent is an outdent, even when that is right where the item ends.
  const outdent = place === "after" && target.from < src.from && target.to >= src.to;
  if (!outdent && ins >= src.from && ins <= src.to + 1) return null; // onto itself or inside its own subtree
  const tight = isListKind(src.kind) && isListKind(target.kind);
  let body = lines.slice(src.from, src.to + 1);
  body = reindent(body, src.indent, tight ? target.indent : "");
  // Skip blank lines a block keeps at its end (trailing separator inside a list subtree).
  while (body.length > 1 && isBlank(body[body.length - 1])) body.pop();
  const marked = [...lines];
  marked.splice(ins, 0, MARK);
  const shift = ins <= src.from ? 1 : 0;
  const removed = cut(marked, src.from + shift, src.to + shift);
  const res = paste(removed, body, tight);
  if (src.kind === "ordered" || target.kind === "ordered") {
    const lo = Math.min(src.from, res.at) - 2;
    const hi = Math.max(src.to, res.at + body.length) + 2;
    res.lines = renumberOrdered(res.lines, lo, hi);
  }
  return res;
}

/** Copy a block right below itself (Jenni's "복제"). */
export function duplicateBlock(lines: string[], b: MdBlock): MoveResult {
  const body = lines.slice(b.from, b.to + 1);
  const marked = [...lines];
  marked.splice(b.to + 1, 0, MARK);
  const res = paste(marked, body, isListKind(b.kind));
  if (b.kind === "ordered") res.lines = renumberOrdered(res.lines, b.from, b.to + body.length + 1);
  return res;
}

/** Delete a block (Jenni's "삭제"). Returns the result and the line the cursor goes to. */
export function deleteBlock(lines: string[], b: MdBlock): MoveResult {
  let out = cut(lines, b.from, b.to);
  if (b.kind === "ordered") {
    // Keep the list's first number even when its first item is the one deleted.
    const startOf = (ls: string[], i: number) => {
      let a = i;
      const w = indentWidth(b.indent);
      while (a > 0 && !isBlank(ls[a - 1]) && (ORDERED_RE.exec(ls[a - 1])?.[1] === b.indent || indentWidth(ls[a - 1]) > w)) a--;
      const m = ORDERED_RE.exec(ls[a]);
      return m && m[1] === b.indent ? Number(m[2]) : undefined;
    };
    out = renumberOrdered(out, b.from - 1, b.from, startOf(lines, b.from));
  }
  return { lines: out.length ? out : [""], at: Math.min(b.from, Math.max(0, out.length - 1)) };
}

/** Insert a new line below a block, separated by a blank line: the "+" button. */
export function insertBelow(lines: string[], b: MdBlock, text: string): MoveResult {
  const marked = [...lines];
  marked.splice(b.to + 1, 0, MARK);
  return paste(marked, [text], false);
}

/** The text of a block without its Markdown markers, one entry per line. */
export function blockContent(lines: string[], b: MdBlock): string[] {
  const body = lines.slice(b.from, b.to + 1);
  switch (b.kind) {
    case "heading":
      return [body[0].replace(HEADING_RE, "")];
    case "bullet":
    case "ordered":
    case "task":
      return [body[0].replace(LIST_RE, "")];
    case "quote":
    case "callout":
      return body.map((l) => l.replace(/^\s*>\s?/, "")).filter((l, i) => !(b.kind === "callout" && i === 0));
    case "code":
    case "math":
      if (body.length >= 2) return body.slice(1, -1);
      return [body[0].replace(/^\s*(\$\$|`{3,}|~{3,})|\$\$\s*$/g, "")];
    case "table":
      return body
        .filter((l) => !/^\s*\|?\s*:?-{3,}/.test(l))
        .map((l) =>
          l
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => c.trim())
            .filter(Boolean)
            .join(" "),
        );
    case "hr":
    case "frontmatter":
      return [];
    default:
      return body;
  }
}

/** Which "변환" entry a block currently is (for the check mark). */
export function convertKindOf(b: MdBlock): ConvertKind | null {
  switch (b.kind) {
    case "paragraph":
      return "paragraph";
    case "heading":
      return b.level && b.level <= 4 ? (`h${b.level}` as ConvertKind) : null;
    case "bullet":
    case "ordered":
    case "task":
    case "code":
    case "table":
    case "quote":
      return b.kind;
    case "callout":
      return "quote";
    default:
      return null;
  }
}

/** Turn a block into another kind (Jenni's "변환"). A list item keeps its children below it. */
export function convertBlock(lines: string[], b: MdBlock, to: ConvertKind): MoveResult {
  const content = blockContent(lines, b);
  while (content.length > 1 && isBlank(content[0])) content.shift();
  while (content.length > 1 && isBlank(content[content.length - 1])) content.pop();
  const children = isListKind(b.kind) ? lines.slice(b.from + 1, b.to + 1) : [];
  const indent = isListKind(b.kind) ? b.indent : "";
  const text = content.length ? content : [""];
  let body: string[];
  switch (to) {
    case "paragraph":
      body = text.map((l) => indent + l);
      break;
    case "h1":
    case "h2":
    case "h3":
    case "h4":
      body = ["#".repeat(Number(to[1])) + " " + text.join(" ").trim()];
      break;
    case "bullet":
      body = text.map((l) => indent + "- " + l.trim());
      break;
    case "task":
      body = text.map((l) => indent + "- [ ] " + l.trim());
      break;
    case "ordered":
      body = text.map((l, i) => indent + `${i + 1}. ` + l.trim());
      break;
    case "quote":
      body = text.map((l) => "> " + l);
      break;
    case "code":
      body = ["```", ...text, "```"];
      break;
    case "table": {
      const rows = text.map((l) => `| ${l.trim()} |`);
      body = [rows[0], "| --- |", ...rows.slice(1)];
      break;
    }
  }
  const out = [...lines.slice(0, b.from), ...body, ...children, ...lines.slice(b.to + 1)];
  return { lines: out, at: b.from };
}

/** Wrap each content line of the block in ==…==, or unwrap when all of it already is (Jenni's "강조"). */
export function toggleBlockHighlight(lines: string[], b: MdBlock): MoveResult | null {
  if (b.kind === "code" || b.kind === "math" || b.kind === "hr" || b.kind === "frontmatter" || b.kind === "table") return null;
  const last = isListKind(b.kind) || b.kind === "heading" ? b.from : b.to;
  const prefixRe = isListKind(b.kind) ? LIST_RE : b.kind === "heading" ? HEADING_RE : b.kind === "quote" || b.kind === "callout" ? /^\s*>\s?/ : /^/;
  const parts: Array<[string, string]> = [];
  for (let i = b.from; i <= last; i++) {
    const m = prefixRe.exec(lines[i]);
    const pre = m ? m[0] : "";
    if (b.kind === "callout" && i === b.from) continue;
    parts.push([pre, lines[i].slice(pre.length)]);
  }
  const body = parts.filter(([, t]) => t.trim());
  if (!body.length) return null;
  const on = body.every(([, t]) => /^==.*==$/.test(t.trim()));
  const out = [...lines];
  let k = 0;
  for (let i = b.from; i <= last; i++) {
    if (b.kind === "callout" && i === b.from) continue;
    const [pre, t] = parts[k++];
    if (!t.trim()) continue;
    out[i] = pre + (on ? t.replace(/^(\s*)==(.*)==(\s*)$/, "$1$2$3") : t.replace(/^(\s*)(.*?)(\s*)$/, "$1==$2==$3"));
  }
  return { lines: out, at: b.from };
}

/** Is every content line of the block highlighted? */
export function isBlockHighlighted(lines: string[], b: MdBlock): boolean {
  const c = blockContent(lines, b).filter((l) => l.trim());
  return c.length > 0 && c.every((l) => /^==.*==$/.test(l.trim()));
}

/** Korean name of a block kind, as Jenni's block menu shows it at the top. */
export const BLOCK_KIND_LABEL: Record<BlockKind, string> = {
  paragraph: "텍스트",
  heading: "제목",
  bullet: "글머리 기호 목록",
  ordered: "번호 목록",
  task: "할 일 목록",
  quote: "인용 블록",
  callout: "콜아웃",
  code: "코드 블록",
  math: "수식",
  table: "표",
  hr: "구분선",
  frontmatter: "속성",
};
