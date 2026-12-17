/**
 * Embeds (`![[file]]`) the way Obsidian shows them — https://obsidian.md/help/embeds
 *
 * - Notes, whole or a section: `![[Note#Heading]]`, `![[Note#^block-id]]` (a list when the id sits under it)
 * - Images, with size: `![[pic.png|100]]`, `![[pic.png|100x145]]`
 * - Audio and video (Obsidian's accepted formats), PDF with `#page=N`, `#height=N`
 * - Canvas: shapes only ("Embedded canvases display shapes but not the text inside cards")
 * - Other file types: a file card that opens the file
 *
 * Both Reading view and Live Preview build their embed from `renderEmbedHtml`, then call
 * `mountEmbeds` for the parts that need live DOM (PDF viewer, custom embeds such as outlines).
 */
import { escapeHtml } from "./escape";
import { parseWikiInner } from "./syntax";

export const IMAGE_EXTENSIONS = ["avif", "bmp", "gif", "jpeg", "jpg", "png", "svg", "webp"];
export const AUDIO_EXTENSIONS = ["flac", "m4a", "mp3", "ogg", "oga", "opus", "wav", "3gp"];
export const VIDEO_EXTENSIONS = ["mkv", "mov", "mp4", "ogv", "webm"];

export type EmbedData =
  | { kind: "markdown"; text: string; title: string; path: string }
  | { kind: "image"; src: string; title: string }
  | { kind: "audio"; src: string; title: string }
  | { kind: "video"; src: string; title: string }
  | { kind: "pdf"; src: string; title: string; path: string }
  | { kind: "canvas"; text: string; title: string; path: string }
  /** Rendered by the host (e.g. an .outline file mounts the outliner). */
  | { kind: "custom"; type: string; title: string; path: string }
  | { kind: "file"; title: string; path: string }
  | null;

/** Kind of embed for a file extension (Obsidian's accepted file formats). */
export function embedKindFor(extension: string): "markdown" | "image" | "audio" | "video" | "pdf" | "canvas" | "file" {
  const ext = extension.toLowerCase();
  if (ext === "md") return "markdown";
  if (IMAGE_EXTENSIONS.includes(ext)) return "image";
  if (AUDIO_EXTENSIONS.includes(ext)) return "audio";
  if (VIDEO_EXTENSIONS.includes(ext)) return "video";
  if (ext === "pdf") return "pdf";
  if (ext === "canvas") return "canvas";
  return "file";
}

/** Extensions Obsidian embeds (with "!") when a file is dragged into a note. */
export function isEmbeddableExtension(extension: string): boolean {
  const k = embedKindFor(extension);
  return k === "image" || k === "audio" || k === "video" || k === "pdf";
}

/** `|100` or `|100x145` → width / height. Anything else is display text. */
export function parseEmbedSize(display: string | undefined): { width?: number; height?: number } | null {
  const m = display ? /^\s*(\d+)(?:\s*x\s*(\d+))?\s*$/.exec(display) : null;
  if (!m) return null;
  return { width: Number(m[1]), height: m[2] ? Number(m[2]) : undefined };
}

/* ---------------- sections of a note ---------------- */

const BLOCK_ID_TAIL = /\s\^([A-Za-z0-9-]+)\s*$/;
const BLOCK_ID_LINE = /^\s*\^([A-Za-z0-9-]+)\s*$/;

/** Remove `^block-id` markers (Obsidian hides them in Reading view). */
export function stripBlockIds(text: string): string {
  let fence = false;
  return text
    .split("\n")
    .map((l) => {
      if (/^\s*(```|~~~)/.test(l)) fence = !fence;
      if (fence) return l;
      if (BLOCK_ID_LINE.test(l)) return "";
      return l.replace(BLOCK_ID_TAIL, "");
    })
    .join("\n");
}

const cleanHeading = (s: string) =>
  s
    .replace(/[#^|[\]:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/**
 * The part of a note a link subpath points at: `#Heading` (or `#Parent#Child`) is the heading and
 * everything under it; `#^id` is the block carrying that id. Null when it cannot be found.
 */
export function findSection(text: string, subpath: string): { text: string; startLine: number } | null {
  const sub = subpath.replace(/^#/, "");
  if (!sub) return { text, startLine: 0 };
  const lines = text.split("\n");
  if (sub.startsWith("^")) return findBlock(lines, sub.slice(1));

  const wanted = sub.split("#").map(cleanHeading).filter(Boolean);
  let fence = false;
  const heads: Array<{ line: number; level: number; text: string }> = [];
  lines.forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    const m = !fence && /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (m) heads.push({ line: i, level: m[1].length, text: cleanHeading(m[2]) });
  });
  // Match the last part, with any earlier parts as ancestors in order.
  const last = wanted[wanted.length - 1];
  const hit = heads.find((h, idx) => {
    if (h.text !== last) return false;
    let need = wanted.length - 2;
    let level = h.level;
    for (let j = idx - 1; j >= 0 && need >= 0; j--) {
      if (heads[j].level < level) {
        if (heads[j].text === wanted[need]) need--;
        level = heads[j].level;
      }
    }
    return need < 0;
  });
  if (!hit) return null;
  const next = heads.find((h) => h.line > hit.line && h.level <= hit.level);
  const end = next ? next.line : lines.length;
  return { text: trimBlank(lines.slice(hit.line, end)).join("\n"), startLine: hit.line };
}

function findBlock(lines: string[], id: string): { text: string; startLine: number } | null {
  const idx = lines.findIndex((l) => {
    const m = BLOCK_ID_TAIL.exec(l) ?? BLOCK_ID_LINE.exec(l);
    return m?.[1] === id;
  });
  if (idx === -1) return null;
  // "^id" alone on a line points at the block just above it (a list, table, quote…).
  if (BLOCK_ID_LINE.test(lines[idx])) {
    let end = idx - 1;
    while (end >= 0 && !lines[end].trim()) end--;
    if (end < 0) return null;
    let start = end;
    while (start > 0 && lines[start - 1].trim()) start--;
    return { text: lines.slice(start, end + 1).join("\n"), startLine: start };
  }
  const listItem = /^(\s*)([-*+]|\d+[.)])\s/.exec(lines[idx]);
  if (listItem) {
    // The list item and the items nested under it.
    const indent = listItem[1].length;
    let end = idx;
    while (end + 1 < lines.length) {
      const next = lines[end + 1];
      if (!next.trim()) break;
      const ni = /^(\s*)/.exec(next)![1].length;
      if (ni <= indent) break;
      end++;
    }
    const body = lines.slice(idx, end + 1).map((l) => l.slice(Math.min(indent, /^(\s*)/.exec(l)![1].length)));
    return { text: body.join("\n"), startLine: idx };
  }
  // The paragraph (run of non-blank lines) that ends with the id.
  let start = idx;
  while (start > 0 && lines[start - 1].trim() && !/^#{1,6}\s/.test(lines[start - 1])) start--;
  if (/^#{1,6}\s/.test(lines[idx])) start = idx;
  return { text: lines.slice(start, idx + 1).join("\n"), startLine: start };
}

function trimBlank(lines: string[]): string[] {
  let e = lines.length;
  while (e > 0 && !lines[e - 1].trim()) e--;
  return lines.slice(0, e);
}

/** Block ids defined in a note, with the text they point at (for `[[Note#^` suggestions). */
export function listBlocks(text: string): Array<{ id: string | null; line: number; text: string }> {
  const lines = text.split("\n");
  const out: Array<{ id: string | null; line: number; text: string }> = [];
  let fence = false;
  let inFront = lines[0] === "---";
  lines.forEach((l, i) => {
    if (inFront) {
      if (i > 0 && l === "---") inFront = false;
      return;
    }
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (fence || !l.trim() || BLOCK_ID_LINE.test(l)) return;
    const id = BLOCK_ID_TAIL.exec(l)?.[1] ?? (BLOCK_ID_LINE.exec(lines[i + 1] ?? "")?.[1] ?? null);
    out.push({ id, line: i, text: l.replace(BLOCK_ID_TAIL, "").trim() });
  });
  return out;
}

/* ---------------- HTML ---------------- */

export interface EmbedRenderOptions {
  /** Renders the Markdown of an embedded note (nested embeds go one level deeper). */
  renderNote: (text: string) => string;
}

/** HTML for one `![[inner]]` embed. */
export function renderEmbedHtml(inner: string, data: EmbedData, opts: EmbedRenderOptions): string {
  const { target, subpath, alias } = parseWikiInner(inner);
  const display = alias ?? undefined;
  const src = escapeHtml(target + subpath);
  if (!data) {
    return `<span class="internal-embed file-embed mod-empty is-unresolved" src="${src}" data-href="${escapeHtml(target)}"><span class="file-embed-title">“${escapeHtml(target)}” is not created yet. Click to create.</span></span>`;
  }
  const size = parseEmbedSize(display);
  const sizeAttrs = size ? `${size.width ? ` width="${size.width}"` : ""}${size.height ? ` height="${size.height}"` : ""}` : "";
  switch (data.kind) {
    case "image":
      return `<span class="internal-embed media-embed image-embed is-loaded" src="${src}" alt="${escapeHtml(display ?? data.title)}"><img src="${escapeHtml(data.src)}" alt="${escapeHtml(display && !size ? display : data.title)}"${sizeAttrs}></span>`;
    case "audio":
      return `<span class="internal-embed media-embed audio-embed is-loaded" src="${src}"><audio controls src="${escapeHtml(data.src)}"></audio></span>`;
    case "video":
      return `<span class="internal-embed media-embed video-embed is-loaded" src="${src}"><video controls src="${escapeHtml(data.src)}"${sizeAttrs}></video></span>`;
    case "pdf": {
      const params = new URLSearchParams(subpath.replace(/^#/, ""));
      const page = Number(params.get("page")) || 1;
      const height = Number(params.get("height")) || 0;
      return `<span class="internal-embed pdf-embed is-loaded" src="${src}" data-pdf-path="${escapeHtml(data.path)}" data-pdf-page="${page}"${height ? ` data-pdf-height="${height}"` : ""}></span>`;
    }
    case "canvas":
      return `<span class="internal-embed canvas-embed is-loaded" src="${src}" data-href="${escapeHtml(data.path)}">${canvasShapes(data.text)}<span class="canvas-embed-title">${escapeHtml(data.title)}</span></span>`;
    case "custom":
      return `<span class="internal-embed custom-embed is-loaded" src="${src}" data-embed-type="${escapeHtml(data.type)}" data-embed-path="${escapeHtml(data.path)}" data-embed-subpath="${escapeHtml(subpath)}"></span>`;
    case "file":
      return `<span class="internal-embed file-embed mod-generic is-loaded" src="${src}" data-href="${escapeHtml(data.path)}"><span class="file-embed-title"><span class="file-embed-icon">📄</span>${escapeHtml(data.title)}</span></span>`;
    case "markdown": {
      const section = findSection(data.text, subpath);
      const body = section
        ? opts.renderNote(section.text)
        : `<p class="embed-missing">Unable to find section ${escapeHtml(subpath)} in ${escapeHtml(data.title)}</p>`;
      const title = subpath ? `${data.title}${subpath.startsWith("#^") ? "" : ` > ${subpath.slice(1).split("#").join(" > ")}`}` : data.title;
      return `<span class="internal-embed markdown-embed inline-embed is-loaded" src="${src}" data-href="${src}"><span class="markdown-embed-title">${escapeHtml(title)}</span><span class="markdown-embed-content">${body}</span><span class="markdown-embed-link" data-href="${src}" title="Open link">↗</span></span>`;
    }
  }
}

/** A canvas as shapes only (rectangles for cards, lines for edges), like Obsidian's embed. */
export function canvasShapes(json: string): string {
  let data: { nodes?: Array<{ id: string; x: number; y: number; width: number; height: number; color?: string; type?: string }>; edges?: Array<{ fromNode: string; toNode: string }> };
  try {
    data = JSON.parse(json || "{}");
  } catch {
    data = {};
  }
  const nodes = data.nodes ?? [];
  if (!nodes.length) return `<svg class="canvas-minimap" viewBox="0 0 100 40"></svg>`;
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + n.width));
  const maxY = Math.max(...nodes.map((n) => n.y + n.height));
  const pad = 20;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = (data.edges ?? [])
    .map((e) => {
      const a = byId.get(e.fromNode);
      const b = byId.get(e.toNode);
      if (!a || !b) return "";
      return `<line class="canvas-minimap-edge" x1="${a.x + a.width / 2}" y1="${a.y + a.height / 2}" x2="${b.x + b.width / 2}" y2="${b.y + b.height / 2}"/>`;
    })
    .join("");
  const rects = nodes
    .map((n) => `<rect class="canvas-minimap-node${n.type === "group" ? " is-group" : ""}" x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="8"/>`)
    .join("");
  return `<svg class="canvas-minimap" viewBox="${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}" preserveAspectRatio="xMidYMid meet">${edges}${rects}</svg>`;
}
