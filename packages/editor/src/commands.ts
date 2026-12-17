import { EditorSelection, type ChangeSpec, type EditorState, type StateCommand, type Transaction } from "@codemirror/state";
import { indentLess, indentMore } from "@codemirror/commands";

type Dispatch = (tr: Transaction) => void;

/**
 * Toggle a symmetric inline marker around each selection (Obsidian "Toggle bold" etc.).
 * Empty selection: inserts the pair and puts the cursor in the middle — or, when the cursor
 * sits inside a word, wraps that word.
 */
export function toggleWrap(marker: string): StateCommand {
  return ({ state, dispatch }) => {
    const len = marker.length;
    const tr = state.changeByRange((range) => {
      let { from, to } = range;
      if (from === to) {
        const word = state.wordAt(from);
        if (word && word.from < from && word.to > from) {
          from = word.from;
          to = word.to;
        }
      }
      const before = state.sliceDoc(from - len, from);
      const after = state.sliceDoc(to, to + len);
      // Already wrapped from outside → unwrap.
      if (before === marker && after === marker) {
        return {
          changes: [
            { from: from - len, to: from, insert: "" },
            { from: to, to: to + len, insert: "" },
          ],
          range: EditorSelection.range(from - len, to - len),
        };
      }
      // Selection includes the markers → unwrap.
      const inner = state.sliceDoc(from, to);
      if (inner.length >= 2 * len && inner.startsWith(marker) && inner.endsWith(marker)) {
        return {
          changes: { from, to, insert: inner.slice(len, inner.length - len) },
          range: EditorSelection.range(from, to - 2 * len),
        };
      }
      return {
        changes: [
          { from, insert: marker },
          { from: to, insert: marker },
        ],
        range: from === to ? EditorSelection.cursor(from + len) : EditorSelection.range(from + len, to + len),
      };
    });
    dispatch(state.update(tr, { scrollIntoView: true, userEvent: "input.format" }));
    return true;
  };
}

export const toggleBold = toggleWrap("**");
export const toggleItalic = toggleWrap("*");
export const toggleStrikethrough = toggleWrap("~~");
export const toggleHighlight = toggleWrap("==");
export const toggleInlineCode = toggleWrap("`");

/** Ctrl+/ — wrap in %% %% (or remove them). */
export const toggleComment: StateCommand = toggleWrap("%%");

/** Ctrl+K — "[selection]()" with the cursor in the parentheses; a URL selection becomes "[](url)". */
export const insertMarkdownLink: StateCommand = ({ state, dispatch }) => {
  const tr = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    if (/^https?:\/\/\S+$/.test(text)) {
      const insert = `[](${text})`;
      return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(range.from + 1) };
    }
    const insert = `[${text}]()`;
    return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(range.from + text.length + 3) };
  });
  dispatch(state.update(tr, { userEvent: "input.format" }));
  return true;
};

/** Insert "[[" + "]]" around the selection (Obsidian "Add internal link"). */
export const insertWikiLink: StateCommand = ({ state, dispatch }) => {
  const tr = state.changeByRange((range) => {
    const text = state.sliceDoc(range.from, range.to);
    return {
      changes: { from: range.from, to: range.to, insert: `[[${text}]]` },
      range: text ? EditorSelection.range(range.from + 2, range.from + 2 + text.length) : EditorSelection.cursor(range.from + 2),
    };
  });
  dispatch(state.update(tr, { userEvent: "input.format" }));
  return true;
};

const TASK_RE = /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/;
const LIST_RE = /^(\s*)([-*+]|\d+[.)])(\s+)/;

function linesOf(state: EditorState) {
  const seen = new Set<number>();
  const lines: ReturnType<EditorState["doc"]["lineAt"]>[] = [];
  for (const r of state.selection.ranges) {
    for (let pos = r.from; pos <= r.to; ) {
      const line = state.doc.lineAt(pos);
      if (!seen.has(line.number)) {
        seen.add(line.number);
        lines.push(line);
      }
      pos = line.to + 1;
      if (r.from === r.to) break;
    }
  }
  return lines;
}

/**
 * Ctrl+Enter — "Toggle checkbox status": task ↔ done; a plain list item becomes a task;
 * a plain line becomes "- [ ] line".
 */
export const toggleCheckbox: StateCommand = ({ state, dispatch }) => {
  const changes: ChangeSpec[] = [];
  for (const line of linesOf(state)) {
    const task = TASK_RE.exec(line.text);
    if (task) {
      const at = line.from + task[1].length + 1;
      changes.push({ from: at, to: at + 1, insert: task[2] === " " ? "x" : " " });
      continue;
    }
    const list = LIST_RE.exec(line.text);
    if (list) {
      const at = line.from + list[0].length;
      changes.push({ from: at, insert: "[ ] " });
      continue;
    }
    const indent = /^\s*/.exec(line.text)![0].length;
    changes.push({ from: line.from + indent, insert: "- [ ] " });
  }
  if (!changes.length) return false;
  dispatch(state.update({ changes, userEvent: "input.format" }));
  return true;
};

/** Toggle "- " bullet on the selected lines (Obsidian "Toggle bullet list"). */
export const toggleBulletList: StateCommand = ({ state, dispatch }) => {
  const lines = linesOf(state);
  const allBullets = lines.every((l) => /^\s*[-*+]\s/.test(l.text));
  const changes: ChangeSpec[] = lines.map((line) => {
    const m = /^(\s*)([-*+]\s(?:\[[ xX]\]\s)?)/.exec(line.text);
    if (allBullets && m) return { from: line.from + m[1].length, to: line.from + m[0].length, insert: "" };
    const indent = /^\s*/.exec(line.text)![0].length;
    return { from: line.from + indent, insert: "- " };
  });
  dispatch(state.update({ changes, userEvent: "input.format" }));
  return true;
};

/** Toggle "1. " numbered list on the selected lines. */
export const toggleNumberedList: StateCommand = ({ state, dispatch }) => {
  const lines = linesOf(state);
  const all = lines.every((l) => /^\s*\d+[.)]\s/.test(l.text));
  const changes: ChangeSpec[] = lines.map((line, i) => {
    const m = /^(\s*)(\d+[.)]\s)/.exec(line.text);
    if (all && m) return { from: line.from + m[1].length, to: line.from + m[0].length, insert: "" };
    const indent = /^\s*/.exec(line.text)![0].length;
    return { from: line.from + indent, insert: `${i + 1}. ` };
  });
  dispatch(state.update({ changes, userEvent: "input.format" }));
  return true;
};

/** Ctrl+1…6 style: set heading level (0 removes). */
export function setHeading(level: number): StateCommand {
  return ({ state, dispatch }) => {
    const changes: ChangeSpec[] = linesOf(state).map((line) => {
      const m = /^#{1,6}\s+/.exec(line.text);
      const insert = level ? "#".repeat(level) + " " : "";
      return { from: line.from, to: line.from + (m ? m[0].length : 0), insert };
    });
    dispatch(state.update({ changes, userEvent: "input.format" }));
    return true;
  };
}

/** Ctrl+D — Obsidian "Delete paragraph": removes the current line(s). */
export const deleteParagraph: StateCommand = ({ state, dispatch }) => {
  const lines = linesOf(state);
  const changes: ChangeSpec[] = lines.map((line) => {
    const to = line.to < state.doc.length ? line.to + 1 : line.to;
    const from = line.to >= state.doc.length && line.from > 0 ? line.from - 1 : line.from;
    return { from, to };
  });
  dispatch(state.update({ changes, userEvent: "delete.line", scrollIntoView: true }));
  return true;
};

/** Tab inside a list item indents it; elsewhere a tab character is inserted. */
export const smartIndent: StateCommand = (target) => {
  const { state, dispatch } = target;
  const inList = linesOf(state).some((l) => LIST_RE.test(l.text));
  if (inList || !state.selection.main.empty) return indentMore(target);
  dispatch(state.update(state.replaceSelection("\t"), { userEvent: "input" }));
  return true;
};
export const smartOutdent: StateCommand = (target) => indentLess(target);

/** Typing a markdown marker with a selection wraps the selection (Obsidian "Auto pair Markdown syntax"). */
export const WRAP_CHARS: Record<string, string> = { "*": "*", _: "_", "=": "=", "~": "~", "`": "`", "%": "%" };

export function wrapSelectionWith(state: EditorState, ch: string): Transaction | null {
  const close = WRAP_CHARS[ch];
  if (!close || state.selection.ranges.every((r) => r.empty)) return null;
  return state.update(
    state.changeByRange((r) =>
      r.empty
        ? { changes: { from: r.from, insert: ch }, range: EditorSelection.cursor(r.from + 1) }
        : {
            changes: [
              { from: r.from, insert: ch },
              { from: r.to, insert: close },
            ],
            range: EditorSelection.range(r.from + 1, r.to + 1),
          },
    ),
    { userEvent: "input.type" },
  );
}

/** Pasting a URL over selected text makes a markdown link. */
export function linkifyPaste(state: EditorState, pasted: string): Transaction | null {
  const url = pasted.trim();
  if (!/^https?:\/\/\S+$/.test(url)) return null;
  const main = state.selection.main;
  if (main.empty) return null;
  const text = state.sliceDoc(main.from, main.to);
  if (/\n/.test(text) || /^https?:\/\//.test(text)) return null;
  const insert = `[${text}](${url})`;
  return state.update({ changes: { from: main.from, to: main.to, insert }, selection: EditorSelection.cursor(main.from + insert.length), userEvent: "input.paste" });
}

export function runOn(state: EditorState, cmd: StateCommand): EditorState {
  let next = state;
  cmd({ state, dispatch: (tr: Transaction) => (next = tr.state) } as { state: EditorState; dispatch: Dispatch });
  return next;
}
