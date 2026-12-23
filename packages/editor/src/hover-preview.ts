import type { TFile, Vault } from "@just-demo/vault";
import { embedFor, searchForEmbed } from "./MarkdownView";
import { escapeHtml, renderMarkdown } from "./render";
import { findSection } from "./embeds";
import { mountEmbeds, type CustomEmbedInfo } from "./embed-mount";
import { PdfViewer } from "./pdf-viewer";

export interface HoverPreviewOptions {
  /** Open a link clicked inside the popover. */
  openLink: (linktext: string, sourcePath: string, opts: { newTab: boolean }) => void;
  /** Delay before showing / hiding, ms (Obsidian uses ~300). */
  delay?: number;
  /** File types the host draws itself in embeds (passed through to note previews). */
  customEmbedTypes?: string[];
  customCodeBlocks?: string[];
  mountCustomEmbed?: (el: HTMLElement, info: CustomEmbedInfo, sourcePath: string) => (() => void) | void;
  /** Optional predicate to skip Page Preview for links handled by a dedicated modal (e.g. Library/media items). */
  shouldPreview?: (linktext: string, sourcePath: string, file: TFile) => boolean;
}

interface Candidate {
  el: HTMLElement;
  linktext: string;
  sourcePath: string;
  /** Editing view and the file explorer need Ctrl/Cmd held; Reading view does not. */
  needsMod: boolean;
}

function candidateFrom(target: EventTarget | null): Candidate | null {
  const t = target as HTMLElement | null;
  if (!t || !t.closest) return null;
  const source = t.closest<HTMLElement>("[data-path].markdown-view")?.dataset.path ?? "";
  const reading = t.closest<HTMLElement>(".markdown-reading-view a.internal-link[data-href], .hover-popover a.internal-link[data-href]");
  if (reading) return { el: reading, linktext: reading.dataset.href!, sourcePath: reading.closest<HTMLElement>("[data-source]")?.dataset.source ?? source, needsMod: false };
  const live = t.closest<HTMLElement>(".cm-editor [data-link]");
  if (live) return { el: live, linktext: live.dataset.link!, sourcePath: source, needsMod: false };
  const nav = t.closest<HTMLElement>(".nav-file-title[data-path]");
  if (nav) return { el: nav, linktext: nav.dataset.path!, sourcePath: "", needsMod: true };
  // Other views ask for a preview by marking the element (the outliner's hoverLink does this).
  const other = t.closest<HTMLElement>("[data-hover-link]");
  if (other) return { el: other, linktext: other.dataset.hoverLink!, sourcePath: other.dataset.hoverSource ?? "", needsMod: other.dataset.hoverMod !== "false" };
  return null;
}

/**
 * Obsidian's "Page preview": hovering an internal link shows the note in a popover.
 * Returns a function that removes the listeners.
 */
export function installHoverPreview(vault: Vault, opts: HoverPreviewOptions): () => void {
  const delay = opts.delay ?? 300;
  let hovered: Candidate | null = null;
  let shown: { cand: Candidate; el: HTMLElement } | null = null;
  let showTimer = 0;
  let hideTimer = 0;
  let insidePopover = false;

  let disposeShown: (() => void) | null = null;
  const hide = () => {
    disposeShown?.();
    disposeShown = null;
    shown?.el.remove();
    shown = null;
  };
  const scheduleHide = () => {
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      if (!insidePopover && (!hovered || hovered.el !== shown?.cand.el)) hide();
    }, delay);
  };

  const show = (cand: Candidate) => {
    const hash = cand.linktext.indexOf("#");
    const target = hash === -1 ? cand.linktext : cand.linktext.slice(0, hash);
    const sub = hash === -1 ? "" : cand.linktext.slice(hash + 1);
    const file = vault.getFileByPath(target) ?? (target ? vault.resolveLink(target, cand.sourcePath) : vault.getFileByPath(cand.sourcePath));
    if (!file) return;
    if (opts.shouldPreview && !opts.shouldPreview(cand.linktext, cand.sourcePath, file)) return;
    if (shown?.cand.el === cand.el) return;
    hide();
    const pop = document.createElement("div");
    pop.className = "popover hover-popover";
    const data = embedFor(vault, file, opts.customEmbedTypes);
    const mounter = {
      readFile: (p: string) => {
        const f = vault.getFileByPath(p);
        return f ? vault.read(f) : null;
      },
      linkTextFor: (p: string) => {
        const f = vault.getFileByPath(p);
        return f ? vault.generateLinkText(f, cand.sourcePath) : p;
      },
      mountCustom: (el: HTMLElement, info: CustomEmbedInfo) => opts.mountCustomEmbed?.(el, info, file.path),
    };
    if (data?.kind === "image") {
      pop.innerHTML = `<div class="hover-popover-image"><img src="${escapeHtml(data.src)}" alt=""></div>`;
    } else if (data?.kind === "pdf") {
      // #page=N opens the preview on that page, like Obsidian.
      const page = Number(new URLSearchParams(sub).get("page")) || 1;
      pop.classList.add("mod-pdf");
      const viewer = new PdfViewer(pop, { data: data.src, linktext: vault.generateLinkText(file, cand.sourcePath), title: file.basename, page, embedded: true });
      disposeShown = () => viewer.destroy();
    } else if (data?.kind === "custom") {
      pop.innerHTML = `<span class="internal-embed custom-embed" data-embed-type="${escapeHtml(data.type)}" data-embed-path="${escapeHtml(file.path)}" data-embed-subpath="${escapeHtml(sub ? `#${sub}` : "")}"></span>`;
    } else if (file.extension === "md") {
      const text = vault.read(file);
      // [[Note#^id]] and [[Note#Heading]] preview just that part when it is a block id.
      const section = sub.startsWith("^") ? findSection(text, `#${sub}`) : null;
      const body = renderMarkdown(section ? section.text : text, {
        isResolved: (t) => !!vault.resolveLink(t, file.path),
        getEmbed: (t) => {
          const f = vault.resolveLink(t, file.path);
          return f ? embedFor(vault, f, opts.customEmbedTypes) : null;
        },
        search: (q) => searchForEmbed(vault, q),
        codeBlocks: opts.customCodeBlocks,
      }, { frontmatter: !section });
      pop.innerHTML = `<div class="markdown-embed" data-source="${escapeHtml(file.path)}"><button type="button" class="hover-popover-open-btn" title="페이지 열기" aria-label="페이지 열기"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></button><div class="markdown-embed-content"><div class="markdown-preview-view markdown-rendered"><div class="hover-popover-title">${escapeHtml(file.basename)}</div>${body}</div></div></div>`;
    } else return;

    pop.addEventListener("mouseenter", () => {
      insidePopover = true;
      clearTimeout(hideTimer);
    });
    pop.addEventListener("mouseleave", () => {
      insidePopover = false;
      scheduleHide();
    });
    pop.addEventListener("click", (e) => {
      const openBtn = (e.target as HTMLElement).closest<HTMLElement>(".hover-popover-open-btn");
      if (openBtn) {
        e.preventDefault();
        hide();
        opts.openLink(cand.linktext, cand.sourcePath, { newTab: e.ctrlKey || e.metaKey });
        return;
      }
      const a = (e.target as HTMLElement).closest<HTMLElement>("a.internal-link[data-href]");
      if (!a) return;
      e.preventDefault();
      hide();
      opts.openLink(a.dataset.href!, file.path, { newTab: e.ctrlKey || e.metaKey });
    });
    document.body.appendChild(pop);
    const disposeEmbeds = mountEmbeds(pop, mounter);
    const disposePdf = disposeShown;
    disposeShown = () => {
      disposeEmbeds();
      disposePdf?.();
    };

    // Below the link, flipped above when there is no room; kept inside the window.
    const r = cand.el.getBoundingClientRect();
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    let top = r.bottom + 6;
    if (top + h > innerHeight - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
    const left = Math.max(8, Math.min(r.left, innerWidth - w - 8));
    pop.style.left = `${left}px`;
    pop.style.top = `${Math.max(8, Math.min(top, innerHeight - h - 8))}px`;

    if (sub && !sub.startsWith("^") && !sub.startsWith("page=")) {
      const want = sub.split("#").pop()!.toLowerCase();
      const heading = [...pop.querySelectorAll<HTMLElement>("[data-heading]")].find((el) => el.dataset.heading!.toLowerCase() === want);
      const scroller = pop.querySelector<HTMLElement>(".markdown-embed-content");
      if (heading && scroller) scroller.scrollTop = heading.offsetTop - 8;
    }
    shown = { cand, el: pop };
  };

  const trigger = (cand: Candidate, mod: boolean) => {
    if (cand.needsMod && !mod) return;
    clearTimeout(showTimer);
    showTimer = window.setTimeout(() => {
      if (hovered?.el === cand.el) show(cand);
    }, delay);
  };

  const onOver = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest?.(".hover-popover") && !(e.target as HTMLElement).closest("a.internal-link")) return;
    const cand = candidateFrom(e.target);
    hovered = cand;
    if (cand) {
      clearTimeout(hideTimer);
      trigger(cand, e.ctrlKey || e.metaKey);
    } else if (shown) scheduleHide();
  };
  const onOut = (e: MouseEvent) => {
    if (hovered && !hovered.el.contains(e.relatedTarget as Node | null)) {
      hovered = null;
      clearTimeout(showTimer);
      if (shown) scheduleHide();
    }
  };
  // Pressing Ctrl/Cmd while already hovering a link shows it, like Obsidian.
  const onKey = (e: KeyboardEvent) => {
    if ((e.key === "Control" || e.key === "Meta") && hovered) trigger(hovered, true);
    if (e.key === "Escape") hide();
  };
  const onDown = (e: MouseEvent) => {
    if (shown && !shown.el.contains(e.target as Node)) hide();
  };

  const onForceHide = () => {
    clearTimeout(showTimer);
    hide();
  };

  document.addEventListener("mouseover", onOver);
  document.addEventListener("mouseout", onOut);
  document.addEventListener("keydown", onKey);
  document.addEventListener("mousedown", onDown, true);
  window.addEventListener("hover-preview:hide", onForceHide);
  return () => {
    hide();
    document.removeEventListener("mouseover", onOver);
    document.removeEventListener("mouseout", onOut);
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("mousedown", onDown, true);
    window.removeEventListener("hover-preview:hide", onForceHide);
  };
}
