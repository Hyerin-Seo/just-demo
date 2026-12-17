/**
 * Turns embed placeholders (from `renderEmbedHtml`) into live views after they are in the DOM:
 * the PDF viewer, Mermaid diagrams, and host-provided views such as an outline.
 */
import { renderMermaidIn } from "./mermaid";
import { PdfViewer } from "./pdf-viewer";

export interface CustomEmbedInfo {
  type: string;
  path: string;
  subpath: string;
  /** Code block text, for host-drawn code blocks. */
  source?: string;
}

export interface EmbedMounter {
  /** Raw file content (a data: URL for binary files). */
  readFile?: (path: string) => string | null;
  /** Link text for copied links (`Paper.pdf`). */
  linkTextFor?: (path: string) => string;
  /** Host-drawn embeds: a file type (`path`) or a code block (`source`). */
  mountCustom?: (el: HTMLElement, info: CustomEmbedInfo) => (() => void) | void;
}

/** Obsidian's default height for an embedded PDF. */
export const PDF_EMBED_HEIGHT = 800;

/** `root` and its descendants matching `selector` (a Live Preview widget is itself the embed). */
function within(root: HTMLElement, selector: string): HTMLElement[] {
  return [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll<HTMLElement>(selector)];
}

export function mountEmbeds(root: HTMLElement, m: EmbedMounter): () => void {
  renderMermaidIn(root);
  const disposers: Array<() => void> = [];
  within(root, ".pdf-embed[data-pdf-path]:not([data-mounted])").forEach((el) => {
    el.dataset.mounted = "true";
    const path = el.dataset.pdfPath!;
    const data = m.readFile?.(path);
    if (!data || !data.startsWith("data:")) {
      el.innerHTML = `<div class="pdf-error">This PDF could not be opened.</div>`;
      return;
    }
    const height = Number(el.dataset.pdfHeight) || PDF_EMBED_HEIGHT;
    el.style.height = `${height}px`;
    const name = path.slice(path.lastIndexOf("/") + 1);
    const viewer = new PdfViewer(el, {
      data,
      linktext: m.linkTextFor?.(path) ?? name,
      title: name.replace(/\.pdf$/i, ""),
      page: Number(el.dataset.pdfPage) || 1,
      embedded: true,
    });
    disposers.push(() => viewer.destroy());
  });
  if (m.mountCustom) {
    within(root, ".custom-embed[data-embed-type]:not([data-mounted])").forEach((el) => {
      el.dataset.mounted = "true";
      const dispose = m.mountCustom!(el, { type: el.dataset.embedType!, path: el.dataset.embedPath ?? "", subpath: el.dataset.embedSubpath ?? "", source: el.dataset.embedSource });
      if (dispose) disposers.push(dispose);
    });
  }
  return () => {
    for (const d of disposers.splice(0)) d();
  };
}
