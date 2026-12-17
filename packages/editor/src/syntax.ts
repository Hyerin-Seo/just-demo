import type { MarkdownConfig, InlineContext } from "@lezer/markdown";
import { tags as t } from "@lezer/highlight";

/**
 * Obsidian-flavoured inline syntax for the Lezer markdown parser:
 *   [[Wiki link]]  ![[Embed]]  ==highlight==  #tag  %%comment%%
 */

const OPEN_BRACKET = 91; // [
const CLOSE_BRACKET = 93; // ]
const BANG = 33; // !
const EQ = 61; // =
const HASH = 35; // #
const PERCENT = 37; // %

function findClose(cx: InlineContext, from: number, a: number, b: number): number {
  for (let i = from; i < cx.end - 1; i++) {
    const ch = cx.char(i);
    if (ch === 10) return -1;
    if (ch === a && cx.char(i + 1) === b) return i;
  }
  return -1;
}

const TAG_BODY = /^#[\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*/u;

export const obsidianSyntax: MarkdownConfig = {
  defineNodes: [
    { name: "WikiLink", style: t.link },
    { name: "WikiLinkMark", style: t.processingInstruction },
    { name: "Embed", style: t.link },
    { name: "EmbedMark", style: t.processingInstruction },
    { name: "Highlight", style: t.special(t.content) },
    { name: "HighlightMark", style: t.processingInstruction },
    { name: "Hashtag", style: t.labelName },
    { name: "Comment", style: t.comment },
  ],
  parseInline: [
    {
      name: "Embed",
      before: "Image",
      parse(cx, next, pos) {
        if (next !== BANG || cx.char(pos + 1) !== OPEN_BRACKET || cx.char(pos + 2) !== OPEN_BRACKET) return -1;
        const close = findClose(cx, pos + 3, CLOSE_BRACKET, CLOSE_BRACKET);
        if (close <= pos + 3) return -1;
        const end = close + 2;
        return cx.addElement(cx.elt("Embed", pos, end, [cx.elt("EmbedMark", pos, pos + 3), cx.elt("EmbedMark", close, end)]));
      },
    },
    {
      name: "WikiLink",
      before: "Link",
      parse(cx, next, pos) {
        if (next !== OPEN_BRACKET || cx.char(pos + 1) !== OPEN_BRACKET) return -1;
        const close = findClose(cx, pos + 2, CLOSE_BRACKET, CLOSE_BRACKET);
        if (close <= pos + 2) return -1;
        const end = close + 2;
        return cx.addElement(cx.elt("WikiLink", pos, end, [cx.elt("WikiLinkMark", pos, pos + 2), cx.elt("WikiLinkMark", close, end)]));
      },
    },
    {
      name: "Highlight",
      before: "Emphasis",
      parse(cx, next, pos) {
        if (next !== EQ || cx.char(pos + 1) !== EQ || cx.char(pos + 2) === EQ || cx.char(pos + 2) === 32) return -1;
        const close = findClose(cx, pos + 2, EQ, EQ);
        if (close <= pos + 2 || cx.char(close - 1) === 32) return -1;
        const end = close + 2;
        return cx.addElement(cx.elt("Highlight", pos, end, [cx.elt("HighlightMark", pos, pos + 2), cx.elt("HighlightMark", close, end)]));
      },
    },
    {
      name: "Comment",
      before: "Emphasis",
      parse(cx, next, pos) {
        if (next !== PERCENT || cx.char(pos + 1) !== PERCENT) return -1;
        const close = findClose(cx, pos + 2, PERCENT, PERCENT);
        if (close < pos + 2) return -1;
        return cx.addElement(cx.elt("Comment", pos, close + 2));
      },
    },
    {
      name: "Hashtag",
      before: "Emphasis",
      parse(cx, next, pos) {
        if (next !== HASH) return -1;
        const prev = pos > cx.offset ? cx.char(pos - 1) : 10;
        if (!(prev === 10 || prev === 32 || prev === 9 || prev === 40)) return -1;
        const m = TAG_BODY.exec(cx.slice(pos, Math.min(cx.end, pos + 200)));
        if (!m) return -1;
        return cx.addElement(cx.elt("Hashtag", pos, pos + m[0].length));
      },
    },
  ],
};

/** Split the inside of [[target#sub|alias]] into parts with offsets relative to the start of the inside. */
export function parseWikiInner(inner: string): { target: string; subpath: string; alias: string | null; displayFrom: number } {
  const pipe = inner.indexOf("|");
  const linkPart = pipe === -1 ? inner : inner.slice(0, pipe);
  const hash = linkPart.indexOf("#");
  return {
    target: hash === -1 ? linkPart : linkPart.slice(0, hash),
    subpath: hash === -1 ? "" : linkPart.slice(hash),
    alias: pipe === -1 ? null : inner.slice(pipe + 1),
    displayFrom: pipe === -1 ? 0 : pipe + 1,
  };
}

/** What a wikilink shows when rendered: alias, else "target > heading", else target. */
export function wikiDisplayText(inner: string): string {
  const p = parseWikiInner(inner);
  if (p.alias !== null) return p.alias;
  const sub = p.subpath.replace(/^#\^?/, "").replace(/#/g, " > ");
  if (!p.target) return sub;
  return sub ? `${p.target} > ${sub}` : p.target;
}
