import type { CompletionContext, CompletionResult, Completion } from "@codemirror/autocomplete";
import { EditorSelection } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export interface LinkSuggestion {
  /** Link text to insert, e.g. "Note" or "folder/Note" or "image.png". */
  linktext: string;
  /** Shown under the title (folder path). */
  detail: string;
  /** Display title. */
  title: string;
}

export interface CompletionHost {
  linkSuggestions: () => LinkSuggestion[];
  headingSuggestions?: (target: string) => string[];
  tagSuggestions?: () => string[];
}

/**
 * Obsidian's "[[" suggester: typing [[ lists notes; "#" after a target lists its headings;
 * choosing one inserts "Target]]" and swallows an auto-paired "]]".
 */
export function wikiLinkCompletion(host: CompletionHost) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const line = ctx.state.doc.lineAt(ctx.pos);
    const before = line.text.slice(0, ctx.pos - line.from);
    const m = /(!?)\[\[([^\[\]|]*)$/.exec(before);
    if (!m) return null;
    const typed = m[2];
    const from = ctx.pos - typed.length;
    const hashAt = typed.indexOf("#");
    const after = ctx.state.sliceDoc(ctx.pos, ctx.pos + 2);
    const closing = after === "]]" ? 2 : 0;

    // Always replace from just after "[[" so heading completions rewrite "Target#par" as a whole.
    const apply = (insert: string) => (view: EditorView, _c: Completion, _f: number, t: number) => {
      view.dispatch({
        changes: { from, to: t + closing, insert: insert + "]]" },
        selection: EditorSelection.cursor(from + insert.length + 2),
        userEvent: "input.complete",
      });
    };

    if (hashAt !== -1 && host.headingSuggestions) {
      const target = typed.slice(0, hashAt);
      return {
        from: from + hashAt + 1,
        options: host.headingSuggestions(target).map((h) => ({ label: h, type: "heading", apply: apply(`${target}#${h}`) })),
        filter: true,
      };
    }

    const options: Completion[] = host.linkSuggestions().map((s) => ({
      label: s.title,
      detail: s.detail,
      type: "file",
      apply: apply(s.linktext),
    }));
    return { from, options, filter: true, validFor: /^[^\[\]|#]*$/ };
  };
}

/** "#" tag suggestions. */
export function tagCompletion(host: CompletionHost) {
  return (ctx: CompletionContext): CompletionResult | null => {
    if (!host.tagSuggestions) return null;
    const word = ctx.matchBefore(/(^|[\s(])#[\p{L}\p{N}_\-/]*$/u);
    if (!word) return null;
    const hash = word.text.indexOf("#");
    const from = word.from + hash + 1;
    // Don't trigger on a heading line ("# ").
    const line = ctx.state.doc.lineAt(ctx.pos);
    if (/^#+$/.test(line.text.slice(0, ctx.pos - line.from).trim()) && ctx.pos - line.from <= 6) return null;
    return {
      from,
      options: host.tagSuggestions().map((t) => ({ label: t, type: "tag" })),
      validFor: /^[\p{L}\p{N}_\-/]*$/u,
    };
  };
}
