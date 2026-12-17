import { Marked, type Tokens } from "marked";
import katex from "katex";
import { parseFrontMatter, type FrontMatter } from "@just-demo/vault";
import { wikiDisplayText, parseWikiInner } from "./syntax";
import { escapeHtml } from "./escape";
import { renderEmbedHtml, stripBlockIds, type EmbedData } from "./embeds";

export interface RenderContext {
  /** Does this link target resolve to an existing file? */
  isResolved?: (target: string) => boolean;
  /** Content for ![[embeds]] (see embeds.ts), or null when the file is missing. */
  getEmbed?: (target: string) => EmbedData;
  /** Search the vault, for embedded search results (```query blocks). */
  search?: (query: string) => Array<{ path: string; title: string; matches: Array<{ text: string; from: number; length: number }> }>;
  /** Nesting depth guard for embeds inside embeds. */
  depth?: number;
  /** Code block languages the host draws itself (e.g. "vibe-outline"); mounted by mountEmbeds. */
  codeBlocks?: string[];
}

export { escapeHtml };

const CALLOUT_ICONS: Record<string, string> = {
  note: "✎",
  info: "ℹ",
  tip: "🔥",
  hint: "🔥",
  important: "🔥",
  success: "✔",
  check: "✔",
  done: "✔",
  question: "?",
  help: "?",
  faq: "?",
  warning: "⚠",
  caution: "⚠",
  attention: "⚠",
  failure: "✖",
  fail: "✖",
  missing: "✖",
  danger: "⚡",
  error: "⚡",
  bug: "🐞",
  example: "☰",
  quote: "❝",
  cite: "❝",
  abstract: "☷",
  summary: "☷",
  tldr: "☷",
  todo: "☑",
};

/** TeX → HTML with KaTeX (Obsidian uses MathJax; the output is equivalent for a mockup). */
export function renderMath(tex: string, display: boolean): string {
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "html" });
  } catch {
    return `<span class="math-error">${escapeHtml(tex)}</span>`;
  }
}

export function calloutIcon(type: string): string {
  return CALLOUT_ICONS[type.toLowerCase()] ?? "✎";
}

interface FootnoteState {
  order: string[];
}

function makeMarked(ctx: RenderContext, notes: FootnoteState): Marked {
  const m = new Marked({ gfm: true, breaks: false });
  m.use({
    extensions: [
      {
        name: "blockMath",
        level: "block",
        start: (src: string) => src.indexOf("$$"),
        tokenizer(src: string) {
          const match = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/.exec(src);
          if (match) return { type: "blockMath", raw: match[0], tex: match[1].trim() };
          return undefined;
        },
        renderer: (token) => `<div class="math math-block">${renderMath((token as unknown as { tex: string }).tex, true)}</div>`,
      },
      {
        name: "inlineMath",
        level: "inline",
        start: (src: string) => src.indexOf("$"),
        tokenizer(src: string) {
          const match = /^\$(?!\s)([^$\n]+?)(?<!\s)\$(?![\d$])/.exec(src);
          if (match) return { type: "inlineMath", raw: match[0], tex: match[1] };
          return undefined;
        },
        renderer: (token) => `<span class="math math-inline">${renderMath((token as unknown as { tex: string }).tex, false)}</span>`,
      },
      {
        name: "footnoteRef",
        level: "inline",
        start: (src: string) => src.indexOf("[^"),
        tokenizer(src: string) {
          const match = /^\[\^([^\]\s]+)\]/.exec(src);
          if (match) return { type: "footnoteRef", raw: match[0], id: match[1] };
          return undefined;
        },
        renderer: (token) => {
          const id = (token as unknown as { id: string }).id;
          const n = notes.order.indexOf(id) === -1 ? notes.order.push(id) : notes.order.indexOf(id) + 1;
          return `<sup class="footnote-ref" data-footref="${escapeHtml(id)}"><a href="#fn-${escapeHtml(id)}" class="footnote-link">[${n}]</a></sup>`;
        },
      },
      {
        name: "embed",
        level: "inline",
        start: (src: string) => src.indexOf("![["),
        tokenizer(src: string) {
          const match = /^!\[\[([^\[\]\n]+)\]\]/.exec(src);
          if (match) return { type: "embed", raw: match[0], inner: match[1] };
          return undefined;
        },
        renderer(token) {
          const inner = (token as unknown as { inner: string }).inner;
          const { target, subpath } = parseWikiInner(inner);
          const depth = ctx.depth ?? 0;
          const data = ctx.getEmbed?.(target) ?? null;
          // Notes embedded too deep become plain links (Obsidian stops runaway recursion the same way).
          if (data?.kind === "markdown" && depth >= 2)
            return `<a class="internal-link" data-href="${escapeHtml(target + subpath)}" href="#">${escapeHtml(wikiDisplayText(inner))}</a>`;
          return renderEmbedHtml(inner, data, {
            renderNote: (text) => renderMarkdown(text, { ...ctx, depth: depth + 1 }, { frontmatter: false }),
          });
        },
      },
      {
        name: "wikilink",
        level: "inline",
        start: (src: string) => src.indexOf("[["),
        tokenizer(src: string) {
          const match = /^\[\[([^\[\]\n]+)\]\]/.exec(src);
          if (match) return { type: "wikilink", raw: match[0], inner: match[1] };
          return undefined;
        },
        renderer(token) {
          const inner = (token as unknown as { inner: string }).inner;
          const { target, subpath } = parseWikiInner(inner);
          const resolved = !target || (ctx.isResolved?.(target) ?? true);
          return `<a class="internal-link${resolved ? "" : " is-unresolved"}" data-href="${escapeHtml(target + subpath)}" href="#">${escapeHtml(wikiDisplayText(inner))}</a>`;
        },
      },
      {
        name: "highlight",
        level: "inline",
        start: (src: string) => src.indexOf("=="),
        tokenizer(src: string) {
          const match = /^==(?!\s)([^=\n]+?)(?<!\s)==/.exec(src);
          if (match) return { type: "highlight", raw: match[0], tokens: this.lexer.inlineTokens(match[1]) };
          return undefined;
        },
        renderer(token) {
          return `<mark>${this.parser.parseInline(token.tokens ?? [])}</mark>`;
        },
      },
      {
        name: "comment",
        level: "inline",
        start: (src: string) => src.indexOf("%%"),
        tokenizer(src: string) {
          const match = /^%%[\s\S]*?%%/.exec(src);
          if (match) return { type: "comment", raw: match[0] };
          return undefined;
        },
        renderer: () => "",
      },
      {
        name: "hashtag",
        level: "inline",
        start: (src: string) => {
          const m = /(^|[\s(])#[\p{L}\p{N}_\-/]*[\p{L}_\-/]/u.exec(src);
          return m ? m.index + m[1].length : -1;
        },
        tokenizer(src: string) {
          const match = /^#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/u.exec(src);
          if (match) return { type: "hashtag", raw: match[0], tag: match[1] };
          return undefined;
        },
        renderer(token) {
          const tag = (token as unknown as { tag: string }).tag;
          return `<a class="tag" data-tag="${escapeHtml(tag)}" href="#">#${escapeHtml(tag)}</a>`;
        },
      },
    ],
    renderer: {
      blockquote(this: { parser: { parse: (t: Tokens.Generic[]) => string } }, token: Tokens.Blockquote) {
        const first = token.tokens[0] as Tokens.Paragraph | undefined;
        const m = first?.type === "paragraph" ? /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)/.exec(first.text) : null;
        if (!m) return `<blockquote>${this.parser.parse(token.tokens as Tokens.Generic[])}</blockquote>`;
        const type = m[1].toLowerCase();
        const firstLineEnd = first!.text.indexOf("\n");
        const title = m[3].split("\n")[0] || type.charAt(0).toUpperCase() + type.slice(1);
        const rest = firstLineEnd === -1 ? "" : first!.text.slice(firstLineEnd + 1);
        const bodyTokens = token.tokens.slice(1) as Tokens.Generic[];
        const restHtml = rest ? renderMarkdown(rest, ctx, { frontmatter: false }) : "";
        const fold = m[2] ? ` data-callout-fold="${m[2]}"` : "";
        const chevron = m[2] ? '<span class="callout-fold">▾</span>' : "";
        return `<div class="callout${m[2] === "-" ? " is-collapsed" : ""}${m[2] ? " is-collapsible" : ""}" data-callout="${escapeHtml(type)}"${fold}><div class="callout-title"><span class="callout-icon">${calloutIcon(type)}</span><span class="callout-title-inner">${escapeHtml(title)}</span>${chevron}</div><div class="callout-content">${restHtml}${this.parser.parse(bodyTokens)}</div></div>`;
      },
      link(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, token: Tokens.Link) {
        const text = this.parser.parseInline(token.tokens as Tokens.Generic[]);
        const href = token.href ?? "";
        if (/^[a-z][a-z0-9+.-]*:/i.test(href))
          return `<a class="external-link" href="${escapeHtml(href)}" target="_blank" rel="noopener">${text}</a>`;
        let target = href;
        try {
          target = decodeURI(href);
        } catch {
          /* keep */
        }
        const resolved = ctx.isResolved?.(target.split("#")[0]) ?? true;
        return `<a class="internal-link${resolved ? "" : " is-unresolved"}" data-href="${escapeHtml(target)}" href="#">${text}</a>`;
      },
      listitem(this: { parser: { parse: (t: Tokens.Generic[], loose?: boolean) => string } }, item: Tokens.ListItem) {
        let body = this.parser.parse(item.tokens as Tokens.Generic[], !!item.loose);
        if (item.task) {
          body = body.replace(/^<input[^>]*>\s?/, "");
          return `<li class="task-list-item${item.checked ? " is-checked" : ""}" data-task="${item.checked ? "x" : " "}"><input type="checkbox" class="task-list-item-checkbox"${item.checked ? " checked" : ""}>${body}</li>`;
        }
        return `<li>${body}</li>`;
      },
      paragraph(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, token: Tokens.Paragraph) {
        const text = this.parser.parseInline(token.tokens as Tokens.Generic[]);
        // A note or code embed carries block content (headings, lists); inside <p> the HTML parser
        // would push it out of the embed. Obsidian builds the DOM directly, so we use a block <div>.
        if (/class="internal-embed (markdown-embed|pdf-embed|canvas-embed|file-embed|custom-embed)/.test(text)) return `<div class="el-p">${text}</div>\n`;
        return `<p>${text}</p>\n`;
      },
      heading(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, token: Tokens.Heading) {
        const text = this.parser.parseInline(token.tokens as Tokens.Generic[]);
        return `<h${token.depth} data-heading="${escapeHtml(token.text)}">${text}</h${token.depth}>`;
      },
      image(token: Tokens.Image) {
        // ![250](url), ![250x100](url), ![alt|250](url) — Obsidian's size syntax for external images.
        const m = /^(?:(.*)\|)?(\d+)(?:x(\d+))?$/.exec(token.text ?? "");
        const alt = m ? (m[1] ?? "") : token.text;
        const size = m ? ` width="${m[2]}"${m[3] ? ` height="${m[3]}"` : ""}` : "";
        return `<img src="${escapeHtml(token.href ?? "")}" alt="${escapeHtml(alt ?? "")}"${size}>`;
      },
      code(token: Tokens.Code) {
        const lang = (token.lang ?? "").split(/\s/)[0];
        if (lang === "query") return renderQuery(token.text, ctx);
        if (ctx.codeBlocks?.includes(lang))
          return `<div class="custom-embed block-language-${escapeHtml(lang)}" data-embed-type="${escapeHtml(lang)}" data-embed-source="${escapeHtml(token.text)}"></div>`;
        if (lang === "mermaid") return `<div class="mermaid-block" data-mermaid="${escapeHtml(token.text)}"></div>`;
        if (lang === "math") return `<div class="math math-block">${renderMath(token.text, true)}</div>`;
        return `<pre class="${lang ? `language-${escapeHtml(lang)}` : ""}"><code>${escapeHtml(token.text)}</code><button class="copy-code-button">Copy</button></pre>`;
      },
    },
  });
  return m;
}

export function renderProperties(fm: FrontMatter): string {
  const rows = Object.entries(fm)
    .map(([k, v]) => {
      const values = Array.isArray(v) ? v : v === null || v === "" ? [] : [String(v)];
      const chips = values
        .map((x) => {
          const link = /^\[\[(.+)\]\]$/.exec(x);
          if (link) return `<span class="metadata-chip"><a class="internal-link" data-href="${escapeHtml(parseWikiInner(link[1]).target)}" href="#">${escapeHtml(wikiDisplayText(link[1]))}</a></span>`;
          if (k === "tags") return `<a class="tag" data-tag="${escapeHtml(x)}" href="#">#${escapeHtml(x.replace(/^#/, ""))}</a>`;
          return Array.isArray(v) ? `<span class="metadata-chip">${escapeHtml(x)}</span>` : `<span class="metadata-text">${escapeHtml(x)}</span>`;
        })
        .join("");
      return `<div class="metadata-property" data-property-key="${escapeHtml(k)}"><div class="metadata-property-key">${propertyIcon(k, v)}<span>${escapeHtml(k)}</span></div><div class="metadata-property-value">${chips || '<span class="metadata-empty">Empty</span>'}</div></div>`;
    })
    .join("");
  return `<div class="metadata-container"><div class="metadata-properties-heading">Properties</div><div class="metadata-content">${rows}</div></div>`;
}

function propertyIcon(key: string, v: unknown): string {
  const glyph = key === "tags" ? "#" : key === "aliases" ? "↪" : Array.isArray(v) ? "≡" : typeof v === "number" ? "№" : typeof v === "boolean" ? "☑" : /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? "▦" : "≣";
  return `<span class="metadata-property-icon">${glyph}</span>`;
}

/** Markdown → HTML the way Obsidian's Reading view shows it. */
export function renderMarkdown(text: string, ctx: RenderContext = {}, opts: { frontmatter?: boolean } = {}): string {
  const fm = parseFrontMatter(text);
  const body = fm ? text.slice(fm.range.end) : text;
  const head = fm && opts.frontmatter !== false && Object.keys(fm.data).length ? renderProperties(fm.data) : "";
  // Footnote definitions ("[^id]: text") are pulled out and listed at the end, like Obsidian.
  const defs = new Map<string, string>();
  let inFence = false;
  const kept = body.split("\n").filter((l) => {
    if (/^\s*(```|~~~)/.test(l)) inFence = !inFence;
    const d = !inFence && /^\[\^([^\]\s]+)\]:\s?(.*)$/.exec(l);
    if (!d) return true;
    defs.set(d[1], d[2]);
    return false;
  });
  const notes: FootnoteState = { order: [] };
  const marked = makeMarked(ctx, notes);
  let html = marked.parse(stripBlockIds(kept.join("\n")), { async: false }) as string;
  if (defs.size) {
    const ids = [...notes.order.filter((id) => defs.has(id)), ...[...defs.keys()].filter((id) => !notes.order.includes(id))];
    html += `<section class="footnotes"><hr><ol>${ids
      .map((id) => `<li id="fn-${escapeHtml(id)}" data-footnote-id="${escapeHtml(id)}">${marked.parseInline(defs.get(id) ?? "", { async: false }) as string}</li>`)
      .join("")}</ol></section>`;
  }
  return head + html;
}

/** Embedded search results — a ```query block (Search core plugin). */
function renderQuery(query: string, ctx: RenderContext): string {
  const q = query.trim();
  const results = q && ctx.search ? ctx.search(q) : [];
  const items = results
    .map((r) => {
      const matches = r.matches
        .slice(0, 5)
        .map((m) => {
          const before = escapeHtml(m.text.slice(Math.max(0, m.from - 60), m.from));
          const hit = escapeHtml(m.text.slice(m.from, m.from + m.length));
          const after = escapeHtml(m.text.slice(m.from + m.length, m.from + m.length + 80));
          return `<div class="search-result-file-match">${before}<span class="search-result-file-matched-text">${hit}</span>${after}</div>`;
        })
        .join("");
      return `<div class="search-result"><div class="search-result-file-title"><a class="internal-link" data-href="${escapeHtml(r.path)}" href="#">${escapeHtml(r.title)}</a><span class="search-result-count">${r.matches.length || ""}</span></div><div class="search-result-file-matches">${matches}</div></div>`;
    })
    .join("");
  return `<div class="internal-query"><div class="internal-query-header"><span class="internal-query-header-title">${escapeHtml(q)}</span><span class="internal-query-header-count">${results.length} result${results.length === 1 ? "" : "s"}</span></div><div class="search-results-children">${items || '<div class="search-empty-state">No matches found.</div>'}</div></div>`;
}
