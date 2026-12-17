/**
 * `[[` file suggestions inside a bullet — the plugin's OutlineWikilinkSuggest (an AbstractInputSuggest
 * on the contenteditable). It only works out the new text and caret; the outliner applies them.
 */
import { vault } from "../app/store";
import type { TFile } from "@just-demo/vault";

/** An unclosed `[[query` right before the caret. */
const OPEN_LINK_PATTERN = /\[\[([^\]]*)$/;
const LINKABLE_EXTENSIONS = ["md", "outline", "canvas"];

function textBeforeCaret(el: HTMLElement): string | null {
  const sel = el.ownerDocument.getSelection();
  if (!sel?.anchorNode || !el.contains(sel.anchorNode)) return null;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  range.setEnd(sel.anchorNode, sel.anchorOffset);
  return range.toString();
}

export function attachWikilinkSuggest(el: HTMLDivElement, onSelect: (newText: string, newCaretOffset: number) => void): () => void {
  let box: HTMLDivElement | null = null;
  let items: TFile[] = [];
  let selected = 0;

  const close = () => {
    box?.remove();
    box = null;
    items = [];
  };

  const choose = (file: TFile) => {
    const before = textBeforeCaret(el);
    const match = before?.match(OPEN_LINK_PATTERN);
    if (before != null && match) {
      const text = el.textContent ?? "";
      const start = before.length - match[0].length;
      const link = `[[${file.basename}]]`;
      onSelect(text.slice(0, start) + link + text.slice(before.length), start + link.length);
    }
    close();
  };

  const render = () => {
    if (!items.length) return close();
    if (!box) {
      box = document.createElement("div");
      box.className = "suggestion-container mod-outliner-link";
      box.addEventListener("mousedown", (e) => e.preventDefault());
      document.body.appendChild(box);
    }
    box.innerHTML = "";
    const list = document.createElement("div");
    list.className = "suggestion";
    items.forEach((f, i) => {
      const row = document.createElement("div");
      row.className = `suggestion-item mod-complex${i === selected ? " is-selected" : ""}`;
      const content = document.createElement("div");
      content.className = "suggestion-content";
      const title = document.createElement("div");
      title.className = "suggestion-title";
      title.textContent = f.basename;
      if (f.extension !== "md") {
        const tag = document.createElement("span");
        tag.className = "nav-file-tag";
        tag.textContent = f.extension;
        title.appendChild(tag);
      }
      content.appendChild(title);
      const folder = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
      if (folder) {
        const note = document.createElement("div");
        note.className = "suggestion-note";
        note.textContent = folder;
        content.appendChild(note);
      }
      row.appendChild(content);
      row.addEventListener("mousemove", () => {
        if (selected === i) return;
        selected = i;
        render();
      });
      row.addEventListener("click", () => choose(f));
      list.appendChild(row);
    });
    box.appendChild(list);
    const r = el.getBoundingClientRect();
    const range = el.ownerDocument.getSelection()?.rangeCount ? el.ownerDocument.getSelection()!.getRangeAt(0).getBoundingClientRect() : r;
    const left = range.width || range.left ? range.left : r.left;
    box.style.left = `${Math.max(8, Math.min(left, innerWidth - 320))}px`;
    box.style.top = `${(range.bottom || r.bottom) + 4}px`;
  };

  const update = () => {
    const before = textBeforeCaret(el);
    const match = before?.match(OPEN_LINK_PATTERN);
    if (!match) return close();
    const q = match[1].toLowerCase().trim();
    items = vault
      .getFiles()
      .filter((f) => LINKABLE_EXTENSIONS.includes(f.extension))
      .filter((f) => f.basename.toLowerCase().includes(q) || f.path.toLowerCase().includes(q))
      .slice(0, 20);
    selected = Math.min(selected, Math.max(0, items.length - 1));
    render();
  };

  const onKey = (e: KeyboardEvent) => {
    if (!box || !items.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      selected = (selected + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      render();
    } else if (e.key === "Enter" || e.key === "Tab") {
      choose(items[selected]);
    } else if (e.key === "Escape") {
      close();
    } else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  el.addEventListener("input", update);
  el.addEventListener("keydown", onKey, true);
  el.addEventListener("blur", close);
  return () => {
    close();
    el.removeEventListener("input", update);
    el.removeEventListener("keydown", onKey, true);
    el.removeEventListener("blur", close);
  };
}
