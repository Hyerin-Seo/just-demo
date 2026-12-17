import { foldService, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";

const HEADING = /^(#{1,6})\s/;
const LIST = /^(\s*)([-*+]|\d+[.)])\s/;

function isRealHeading(state: EditorState, pos: number): boolean {
  const node = syntaxTree(state).resolveInner(pos, 1);
  for (let n: typeof node | null = node; n; n = n.parent) if (/^ATXHeading/.test(n.name)) return true;
  return false;
}

function indentOf(text: string): number {
  let n = 0;
  for (const ch of text) {
    if (ch === " ") n += 1;
    else if (ch === "\t") n += 4;
    else break;
  }
  return n;
}

/** Fold a heading's section (up to the next heading of the same or higher level). */
export function headingFoldRange(state: EditorState, lineStart: number): { from: number; to: number } | null {
  const line = state.doc.lineAt(lineStart);
  const m = HEADING.exec(line.text);
  if (!m || !isRealHeading(state, line.from)) return null;
  const level = m[1].length;
  let endLine = state.doc.lines;
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const l = state.doc.line(n);
    const mm = HEADING.exec(l.text);
    if (mm && mm[1].length <= level && isRealHeading(state, l.from)) {
      endLine = n - 1;
      break;
    }
  }
  while (endLine > line.number && !state.doc.line(endLine).text.trim()) endLine--;
  if (endLine <= line.number) return null;
  return { from: line.to, to: state.doc.line(endLine).to };
}

/** Fold a list item's nested children (by indentation). */
export function listFoldRange(state: EditorState, lineStart: number): { from: number; to: number } | null {
  const line = state.doc.lineAt(lineStart);
  const m = LIST.exec(line.text);
  if (!m) return null;
  const base = indentOf(line.text);
  let endLine = line.number;
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    const t = state.doc.line(n).text;
    if (!t.trim()) continue;
    if (indentOf(t) > base) endLine = n;
    else break;
  }
  if (endLine === line.number) return null;
  return { from: line.to, to: state.doc.line(endLine).to };
}

const CALLOUT = /^\s*>\s*\[![\w-]+\]([+-]?)/;

/** Fold a callout's body under its title line. `fold` is the title's "+" / "-" marker. */
export function calloutFoldRange(state: EditorState, lineStart: number): { from: number; to: number; fold: string } | null {
  const line = state.doc.lineAt(lineStart);
  const m = CALLOUT.exec(line.text);
  if (!m) return null;
  let endLine = line.number;
  for (let n = line.number + 1; n <= state.doc.lines && /^\s*>/.test(state.doc.line(n).text); n++) endLine = n;
  if (endLine === line.number) return null;
  return { from: line.to, to: state.doc.line(endLine).to, fold: m[1] };
}

/** Callouts written as `> [!note]-` start folded, like Obsidian. */
export function initiallyFoldedCallouts(state: EditorState): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const r = calloutFoldRange(state, state.doc.line(n).from);
    if (r && r.fold === "-") out.push({ from: r.from, to: r.to });
  }
  return out;
}

export const markdownFolding = foldService.of((state, lineStart) => {
  const c = calloutFoldRange(state, lineStart);
  if (c) return { from: c.from, to: c.to };
  return headingFoldRange(state, lineStart) ?? listFoldRange(state, lineStart);
});
