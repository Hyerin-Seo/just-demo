/**
 * PDF viewer, after Obsidian's built-in one (https://obsidian.md/help/pdf), on pdf.js — the engine
 * Obsidian itself uses. The same viewer is used in a tab and for `![[file.pdf#page=3&height=400]]`.
 *
 * Toolbar: toggle sidebar · sidebar options (thumbnails / table of contents) · zoom out · zoom in ·
 * display options (fit width, fit height, adapt to theme) · page box.
 * Ctrl+F searches the text (match case, highlight all). Right-click on selected text offers
 * Copy, Copy as quote and Copy link to selection; right-click on a thumbnail copies a link to the page.
 */
import { openMenu } from "@just-demo/ui";

type PdfJs = typeof import("pdfjs-dist");
type PdfDoc = Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>;
type PdfPage = Awaited<ReturnType<PdfDoc["getPage"]>>;

let pdfjsPromise: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  pdfjsPromise ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = (worker as { default: string }).default;
    return lib;
  });
  return pdfjsPromise;
}

/** `data:application/pdf;base64,…` (how the demo vault stores binaries) → bytes. */
export function dataUrlToBytes(data: string): Uint8Array {
  const comma = data.indexOf(",");
  const meta = data.slice(0, comma);
  const body = data.slice(comma + 1);
  if (/;base64/i.test(meta)) {
    const bin = atob(body);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new TextEncoder().encode(decodeURIComponent(body));
}

/** First page of a PDF as a PNG data URL, `width` pixels wide (thumbnails, covers). */
export async function renderPdfCover(data: string, width: number): Promise<string | null> {
  if (!data.startsWith("data:")) return null;
  try {
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({ data: dataUrlToBytes(data) });
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport: vp }).promise;
    const url = canvas.toDataURL("image/png");
    void task.destroy();
    return url;
  } catch {
    return null;
  }
}

/** One text item of a page; its index is the item number used in `selection=`. */
export interface PdfTextItem {
  str: string;
  /** Letter height, to tell headings from body text. */
  size: number;
  eol: boolean;
}

/** Text of every page. */
export async function readPdfText(data: string): Promise<PdfTextItem[][]> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ data: dataUrlToBytes(data) });
  try {
    const doc = await task.promise;
    const pages: PdfTextItem[][] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const { items } = await (await doc.getPage(i)).getTextContent();
      pages.push(items.map((it) => ("str" in it ? { str: it.str, size: it.height, eol: it.hasEOL } : { str: "", size: 0, eol: false })));
    }
    return pages;
  } finally {
    void task.destroy();
  }
}

/** What an outside toolbar shows. */
export interface PdfViewerState {
  page: number;
  total: number;
  scale: number;
  fit: "width" | "height" | null;
  spread: boolean;
  adapt: boolean;
  sidebar: "thumbnails" | "outline" | null;
  searching: boolean;
}

export interface PdfViewerOptions {
  /** File content: a data URL or raw bytes. */
  data: string | Uint8Array;
  /** Link text of the file, used in copied links: "Paper.pdf". */
  linktext: string;
  /** Shown in quotes' links: "Paper". */
  title: string;
  page?: number;
  /** Obsidian's `#page=N&selection=a,b,c,d` from "Copy link to selection": highlighted on open. */
  selection?: string | null;
  /** Embedded viewers have a fixed height (Obsidian's `#height=`). */
  height?: number;
  embedded?: boolean;
  /** Writes copied text to the clipboard. Defaults to navigator.clipboard. */
  copy?: (text: string) => void;
  /** false: no built-in toolbar; the host draws its own from `onState` and calls the public methods. */
  toolbar?: boolean;
  findPlaceholder?: string;
  /** Sidebar to open with. */
  sidebar?: "thumbnails" | "outline" | null;
  onState?: (state: PdfViewerState) => void;
}

interface PageSlot {
  index: number;
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  textEl: HTMLDivElement;
  renderedScale: number;
  rendering: boolean;
  text: string[] | null;
}

const ZOOMS = [0.25, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

export class PdfViewer {
  readonly el: HTMLDivElement;
  private doc: PdfDoc | null = null;
  private task: ReturnType<PdfJs["getDocument"]> | null = null;
  private pages: PageSlot[] = [];
  private pageSizes: Array<{ w: number; h: number }> = [];
  private scale = 1;
  private fit: "width" | "height" | null = "width";
  /** "Two pages" display: pages side by side, as in Obsidian's display options. */
  private spread = false;
  private sidebar: "thumbnails" | "outline" | null = null;
  private darkAdapt = false;
  private destroyed = false;
  private observer: IntersectionObserver | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private linkSelection: { page: number; from: number; fromOffset: number; to: number; toOffset: number } | null = null;
  private search = { query: "", matchCase: false, highlightAll: true, hits: [] as Array<{ page: number; item: number }>, current: -1 };

  private readonly toolbar: HTMLDivElement;
  private readonly container: HTMLDivElement;
  private readonly sidebarEl: HTMLDivElement;
  private readonly pageInput: HTMLInputElement;
  private readonly pageCount: HTMLSpanElement;
  private readonly searchBar: HTMLDivElement;
  private readonly searchInput: HTMLInputElement;
  private readonly searchCount: HTMLSpanElement;

  constructor(parent: HTMLElement, private readonly opts: PdfViewerOptions) {
    this.el = document.createElement("div");
    this.el.className = `pdf-viewer-container${opts.embedded ? " is-embed" : ""}`;
    if (opts.height) this.el.style.height = `${opts.height}px`;
    this.el.tabIndex = -1;
    this.el.innerHTML = `
      <div class="pdf-toolbar">
        <div class="pdf-toolbar-left">
          <button class="clickable-icon" data-act="sidebar" aria-label="Toggle sidebar">${ICONS.sidebar}</button>
          <button class="clickable-icon" data-act="sidebar-options" aria-label="Sidebar options">${ICONS.chevron}</button>
          <span class="pdf-toolbar-spacer"></span>
          <button class="clickable-icon" data-act="zoom-out" aria-label="Zoom out">${ICONS.minus}</button>
          <button class="clickable-icon" data-act="zoom-in" aria-label="Zoom in">${ICONS.plus}</button>
          <button class="clickable-icon" data-act="display" aria-label="Display options">${ICONS.display}</button>
        </div>
        <div class="pdf-toolbar-right">
          <input class="pdf-page-input" type="number" min="1" value="1" aria-label="Page">
          <span class="pdf-page-numbers">of 0</span>
          <button class="clickable-icon" data-act="search" aria-label="Search">${ICONS.search}</button>
        </div>
      </div>
      <div class="pdf-findbar" hidden>
        <input class="pdf-find-input" type="search" placeholder="Search..." spellcheck="false">
        <button class="clickable-icon" data-act="match-case" aria-label="Match case">Aa</button>
        <button class="clickable-icon" data-act="find-prev" aria-label="Previous">${ICONS.up}</button>
        <button class="clickable-icon" data-act="find-next" aria-label="Next">${ICONS.down}</button>
        <button class="clickable-icon" data-act="find-settings" aria-label="Search settings">${ICONS.settings}</button>
        <span class="pdf-find-count"></span>
        <button class="clickable-icon" data-act="find-close" aria-label="Close">${ICONS.x}</button>
      </div>
      <div class="pdf-body">
        <div class="pdf-sidebar-container" hidden></div>
        <div class="pdf-viewer-scroller"><div class="pdf-viewer"></div></div>
      </div>`;
    parent.appendChild(this.el);
    this.toolbar = this.el.querySelector(".pdf-toolbar")!;
    this.container = this.el.querySelector(".pdf-viewer-scroller")!;
    this.sidebarEl = this.el.querySelector(".pdf-sidebar-container")!;
    this.pageInput = this.el.querySelector(".pdf-page-input")!;
    this.pageCount = this.el.querySelector(".pdf-page-numbers")!;
    this.searchBar = this.el.querySelector(".pdf-findbar")!;
    this.searchInput = this.el.querySelector(".pdf-find-input")!;
    this.searchCount = this.el.querySelector(".pdf-find-count")!;
    if (opts.toolbar === false) this.toolbar.remove();
    if (opts.findPlaceholder) this.searchInput.placeholder = opts.findPlaceholder;
    this.wire();
    void this.load();
  }

  destroy(): void {
    this.destroyed = true;
    this.observer?.disconnect();
    this.resizeObserver?.disconnect();
    void this.task?.destroy();
    this.el.remove();
  }

  /* ---------------- for an outside toolbar ---------------- */

  zoom(dir: 1 | -1): void {
    const next = dir > 0 ? ZOOMS.find((z) => z > this.scale + 0.001) : [...ZOOMS].reverse().find((z) => z < this.scale - 0.001);
    this.setScale(next ?? this.scale, true);
  }

  setDisplay(patch: { fit?: "width" | "height" | null; spread?: boolean; adapt?: boolean }): void {
    if (patch.fit !== undefined) {
      this.fit = patch.fit;
      this.applyFit();
    }
    if (patch.spread !== undefined) this.setSpread(patch.spread);
    if (patch.adapt !== undefined) {
      this.darkAdapt = patch.adapt;
      this.el.classList.toggle("mod-adapt-theme", this.darkAdapt);
    }
    this.emit();
  }

  toggleSearch(): void {
    if (this.searchBar.hidden) this.openSearch();
    else this.closeSearch();
  }

  private lastState = "";
  private emit() {
    if (!this.opts.onState || this.destroyed) return;
    const state: PdfViewerState = {
      page: this.currentPage(),
      total: this.pages.length,
      scale: this.scale,
      fit: this.fit,
      spread: this.spread,
      adapt: this.darkAdapt,
      sidebar: this.sidebar,
      searching: !this.searchBar.hidden,
    };
    const key = JSON.stringify(state);
    if (key === this.lastState) return;
    this.lastState = key;
    this.opts.onState(state);
  }

  /** Scroll to a page (1-based). */
  goToPage(page: number, smooth = false): void {
    const slot = this.pages[Math.max(0, Math.min(this.pages.length - 1, page - 1))];
    if (!slot) return;
    const max = this.container.scrollHeight - this.container.clientHeight;
    const top = Math.max(0, Math.min(slot.el.offsetTop - 8, max));
    // Near the end, a page cannot reach the top; remember which page was asked for.
    this.jump = { page: slot.index + 1, top };
    this.container.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
    this.pageInput.value = String(slot.index + 1);
    this.emit();
  }

  /* ---------------- loading & layout ---------------- */

  private async load() {
    try {
      const pdfjs = await loadPdfJs();
      const data = typeof this.opts.data === "string" ? dataUrlToBytes(this.opts.data) : this.opts.data;
      this.task = pdfjs.getDocument({ data });
      const doc = await this.task.promise;
      if (this.destroyed) return void this.task.destroy();
      this.doc = doc;
      for (let i = 1; i <= doc.numPages; i++) {
        const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
        this.pageSizes.push({ w: vp.width, h: vp.height });
      }
      this.pageCount.textContent = `of ${doc.numPages}`;
      this.pageInput.max = String(doc.numPages);
      this.buildPages();
      this.applyFit();
      if (this.opts.sidebar) this.setSidebar(this.opts.sidebar);
      this.goToPage(this.opts.page ?? 1);
      this.showSelection(this.opts.page ?? 1, this.opts.selection);
    } catch (err) {
      this.container.innerHTML = `<div class="pdf-error">This PDF could not be opened.</div>`;
      console.warn(err);
    }
  }

  private buildPages() {
    const viewer = this.container.querySelector<HTMLDivElement>(".pdf-viewer")!;
    viewer.innerHTML = "";
    this.observer?.disconnect();
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) void this.renderPage(this.pages[Number((e.target as HTMLElement).dataset.page) - 1]);
      },
      { root: this.container, rootMargin: "400px 0px" },
    );
    this.pages = this.pageSizes.map((_, index) => {
      const el = document.createElement("div");
      el.className = "page";
      el.dataset.page = String(index + 1);
      const canvas = document.createElement("canvas");
      const textEl = document.createElement("div");
      textEl.className = "textLayer";
      el.append(canvas, textEl);
      viewer.appendChild(el);
      this.observer!.observe(el);
      return { index, el, canvas, textEl, renderedScale: 0, rendering: false, text: null };
    });
    this.resizeObserver?.disconnect();
    let hidden = !this.container.clientHeight;
    this.resizeObserver = new ResizeObserver(() => {
      if (!this.container.clientHeight) return;
      if (hidden) {
        // Opened behind another tab: only now can it scroll to the page it was asked for.
        hidden = false;
        const page = this.jump?.page;
        if (this.fit) this.applyFit();
        if (page) this.goToPage(page);
        return;
      }
      if (this.fit) this.applyFit();
    });
    this.resizeObserver.observe(this.container);
  }

  private setSpread(on: boolean) {
    this.spread = on;
    this.container.querySelector(".pdf-viewer")?.classList.toggle("mod-spread", on);
    this.applyFit();
  }

  private applyFit() {
    if (!this.pageSizes.length) return;
    const first = this.pageSizes[0];
    const availW = (this.container.clientWidth - 34 - (this.spread ? 12 : 0)) / (this.spread ? 2 : 1);
    const availH = this.container.clientHeight - 24;
    if (this.fit === "width" && availW > 0) this.setScale(availW / first.w, false);
    else if (this.fit === "height" && availH > 0) this.setScale(availH / first.h, false);
    else this.setScale(this.scale, false);
  }

  private setScale(scale: number, userAction: boolean) {
    const page = this.currentPage();
    // Where we are inside that page, so a re-fit (pane resized) keeps the same spot.
    const slotBefore = this.pages[page - 1];
    const within = slotBefore && slotBefore.el.offsetHeight ? (this.container.scrollTop - slotBefore.el.offsetTop) / slotBefore.el.offsetHeight : 0;
    const jumped = this.jump;
    const changed = Math.abs(scale - this.scale) > 1e-4;
    if (userAction) this.fit = null;
    this.scale = Math.max(0.1, Math.min(8, scale));
    this.pages.forEach((slot) => {
      const { w, h } = this.pageSizes[slot.index];
      slot.el.style.width = `${Math.floor(w * this.scale)}px`;
      slot.el.style.height = `${Math.floor(h * this.scale)}px`;
      slot.el.style.setProperty("--scale-factor", String(this.scale));
      slot.el.style.setProperty("--total-scale-factor", String(this.scale));
    });
    for (const slot of this.pages) if (slot.renderedScale && slot.renderedScale !== this.scale && this.isNearView(slot)) void this.renderPage(slot);
    if (userAction) this.goToPage(page);
    else if (changed && slotBefore && this.container.scrollTop > 0) {
      if (jumped && jumped.page === page) this.goToPage(page);
      else this.container.scrollTop = slotBefore.el.offsetTop + Math.max(0, within) * slotBefore.el.offsetHeight;
    }
    this.emit();
  }

  private isNearView(slot: PageSlot) {
    const top = slot.el.offsetTop;
    const bottom = top + slot.el.offsetHeight;
    return bottom > this.container.scrollTop - 400 && top < this.container.scrollTop + this.container.clientHeight + 400;
  }

  private jump: { page: number; top: number } | null = null;

  private currentPage(): number {
    const st = this.container.scrollTop;
    if (this.jump && Math.abs(st - this.jump.top) < 4) return this.jump.page;
    this.jump = null;
    if (st > 0 && st + this.container.clientHeight >= this.container.scrollHeight - 2) return this.pages.length || 1;
    const mid = st + 40;
    let current = 1;
    for (const slot of this.pages) if (slot.el.offsetTop <= mid) current = slot.index + 1;
    return current;
  }

  private async renderPage(slot: PageSlot | undefined) {
    if (!slot || !this.doc || slot.rendering || slot.renderedScale === this.scale) return;
    slot.rendering = true;
    const scale = this.scale;
    try {
      const page = await this.doc.getPage(slot.index + 1);
      const vp = page.getViewport({ scale });
      const ratio = window.devicePixelRatio || 1;
      slot.canvas.width = Math.floor(vp.width * ratio);
      slot.canvas.height = Math.floor(vp.height * ratio);
      slot.canvas.style.width = `${Math.floor(vp.width)}px`;
      slot.canvas.style.height = `${Math.floor(vp.height)}px`;
      const ctx = slot.canvas.getContext("2d")!;
      await page.render({ canvas: slot.canvas, canvasContext: ctx, viewport: vp, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined }).promise;
      await this.renderText(page, slot, vp);
      slot.renderedScale = scale;
    } catch {
      /* page render cancelled or failed; it will retry on the next scroll */
    } finally {
      slot.rendering = false;
    }
    if (slot.renderedScale !== this.scale && this.isNearView(slot)) void this.renderPage(slot);
  }

  private async renderText(page: PdfPage, slot: PageSlot, vp: ReturnType<PdfPage["getViewport"]>) {
    const pdfjs = await loadPdfJs();
    slot.textEl.innerHTML = "";
    const layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: slot.textEl, viewport: vp });
    await layer.render();
    slot.text ??= await this.pageText(slot.index);
    this.paintHighlights(slot);
  }

  private async pageText(index: number): Promise<string[]> {
    const slot = this.pages[index];
    if (slot?.text) return slot.text;
    const page = await this.doc!.getPage(index + 1);
    const content = await page.getTextContent();
    const items = content.items.map((it) => ("str" in it ? it.str : ""));
    if (slot) slot.text = items;
    return items;
  }

  /* ---------------- toolbar ---------------- */

  private wire() {
    this.toolbar.addEventListener("click", (e) => this.onAction(e));
    this.searchBar.addEventListener("click", (e) => this.onAction(e));
    this.pageInput.addEventListener("change", () => this.goToPage(Number(this.pageInput.value) || 1));
    this.pageInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") this.goToPage(Number(this.pageInput.value) || 1);
    });
    this.container.addEventListener("scroll", () => {
      if (document.activeElement !== this.pageInput) this.pageInput.value = String(this.currentPage());
      this.markActiveThumb();
      this.emit();
    });
    this.el.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        this.openSearch();
      } else if (e.key === "Escape" && !this.searchBar.hidden) {
        e.stopPropagation();
        this.closeSearch();
      }
    });
    this.searchInput.addEventListener("input", () => void this.runSearch());
    this.searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.step(e.shiftKey ? -1 : 1);
      }
    });
    this.container.addEventListener("contextmenu", (e) => this.onContextMenu(e));
    this.container.addEventListener("mousedown", () => this.el.focus({ preventScroll: true }));
  }

  private onAction(e: MouseEvent) {
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!btn) return;
    const act = btn.dataset.act;
    const r = btn.getBoundingClientRect();
    const at = { x: r.left, y: r.bottom + 4 };
    switch (act) {
      case "sidebar":
        this.setSidebar(this.sidebar ? null : "thumbnails");
        break;
      case "sidebar-options":
        openMenu(at, [
          { title: "Thumbnails", checked: this.sidebar === "thumbnails", onClick: () => this.setSidebar("thumbnails") },
          { title: "Table of contents", checked: this.sidebar === "outline", onClick: () => this.setSidebar("outline") },
          { separator: true },
          { title: "Reveal page in table of contents", onClick: () => this.setSidebar("outline", true) },
        ]);
        break;
      case "zoom-in":
        this.zoom(1);
        break;
      case "zoom-out":
        this.zoom(-1);
        break;
      case "display":
        openMenu(at, [
          { title: "Fit width", checked: this.fit === "width", onClick: () => this.setDisplay({ fit: "width" }) },
          { title: "Fit height", checked: this.fit === "height", onClick: () => this.setDisplay({ fit: "height" }) },
          { separator: true },
          { title: "Single page", checked: !this.spread, onClick: () => this.setDisplay({ spread: false }) },
          { title: "Two pages", checked: this.spread, onClick: () => this.setDisplay({ spread: true }) },
          { separator: true },
          { title: "Adapt to theme", checked: this.darkAdapt, onClick: () => this.setDisplay({ adapt: !this.darkAdapt }) },
        ]);
        break;
      case "search":
        this.toggleSearch();
        break;
      case "match-case":
        this.search.matchCase = !this.search.matchCase;
        btn.classList.toggle("is-active", this.search.matchCase);
        void this.runSearch();
        break;
      case "find-settings":
        openMenu(at, [{ title: "Highlight all", checked: this.search.highlightAll, onClick: () => ((this.search.highlightAll = !this.search.highlightAll), this.repaintAll()) }]);
        break;
      case "find-prev":
        this.step(-1);
        break;
      case "find-next":
        this.step(1);
        break;
      case "find-close":
        this.closeSearch();
        break;
    }
  }

  /* ---------------- sidebar ---------------- */

  setSidebar(mode: "thumbnails" | "outline" | null, reveal = false) {
    this.sidebar = mode;
    this.sidebarEl.hidden = !mode;
    this.sidebarEl.innerHTML = "";
    this.el.classList.toggle("has-sidebar", !!mode);
    if (mode === "thumbnails") void this.buildThumbnails();
    if (mode === "outline") void this.buildOutline(reveal);
    if (this.fit) requestAnimationFrame(() => this.applyFit());
    this.emit();
  }

  private async buildThumbnails() {
    if (!this.doc) return;
    const list = document.createElement("div");
    list.className = "pdf-thumbnails";
    this.sidebarEl.appendChild(list);
    for (let i = 1; i <= this.doc.numPages; i++) {
      const item = document.createElement("div");
      item.className = "pdf-thumbnail";
      item.dataset.page = String(i);
      const canvas = document.createElement("canvas");
      const label = document.createElement("div");
      label.className = "pdf-thumbnail-label";
      label.textContent = String(i);
      item.append(canvas, label);
      item.addEventListener("click", () => this.goToPage(i));
      item.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        openMenu({ x: e.clientX, y: e.clientY }, [{ title: `Copy link to page ${i}`, onClick: () => this.copy(`[[${this.opts.linktext}#page=${i}]]`) }]);
      });
      list.appendChild(item);
      const page = await this.doc.getPage(i);
      const vp = page.getViewport({ scale: 120 / page.getViewport({ scale: 1 }).width });
      canvas.width = vp.width;
      canvas.height = vp.height;
      await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport: vp }).promise.catch(() => {});
      if (this.destroyed || this.sidebar !== "thumbnails") return;
    }
    this.markActiveThumb();
  }

  private markActiveThumb() {
    if (this.sidebar !== "thumbnails") return;
    const current = String(this.currentPage());
    this.sidebarEl.querySelectorAll<HTMLElement>(".pdf-thumbnail").forEach((t) => t.classList.toggle("is-active", t.dataset.page === current));
  }

  private async buildOutline(reveal: boolean) {
    if (!this.doc) return;
    const outline = await this.doc.getOutline();
    const box = document.createElement("div");
    box.className = "pdf-outline";
    this.sidebarEl.appendChild(box);
    if (!outline?.length) {
      box.innerHTML = `<div class="pdf-outline-empty">No table of contents</div>`;
      return;
    }
    const current = this.currentPage();
    const add = async (items: NonNullable<typeof outline>, depth: number) => {
      for (const it of items) {
        const page = await this.destPage(it.dest);
        const row = document.createElement("div");
        row.className = "pdf-outline-item tree-item-self is-clickable";
        row.style.paddingInlineStart = `${8 + depth * 14}px`;
        row.textContent = it.title;
        if (page) {
          row.addEventListener("click", () => this.goToPage(page));
          row.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            openMenu({ x: e.clientX, y: e.clientY }, [{ title: `Copy link to “${it.title}”`, onClick: () => this.copy(`[[${this.opts.linktext}#page=${page}|${it.title}]]`) }]);
          });
          if (reveal && page === current) row.classList.add("is-active");
        }
        box.appendChild(row);
        if (it.items?.length) await add(it.items, depth + 1);
      }
    };
    await add(outline, 0);
  }

  private async destPage(dest: unknown): Promise<number | null> {
    if (!this.doc || !dest) return null;
    try {
      const explicit = typeof dest === "string" ? await this.doc.getDestination(dest) : (dest as unknown[]);
      const ref = explicit?.[0];
      if (ref === undefined || ref === null) return null;
      if (typeof ref === "number") return ref + 1;
      return (await this.doc.getPageIndex(ref as Parameters<PdfDoc["getPageIndex"]>[0])) + 1;
    } catch {
      return null;
    }
  }

  /* ---------------- search ---------------- */

  private openSearch() {
    this.searchBar.hidden = false;
    this.searchInput.focus();
    this.searchInput.select();
    this.emit();
  }

  private closeSearch() {
    this.searchBar.hidden = true;
    this.search.query = "";
    this.search.hits = [];
    this.search.current = -1;
    this.searchCount.textContent = "";
    this.repaintAll();
    this.emit();
  }

  private async runSearch() {
    const q = this.searchInput.value;
    this.search.query = q;
    this.search.hits = [];
    this.search.current = -1;
    if (q && this.doc) {
      const needle = this.search.matchCase ? q : q.toLowerCase();
      for (let i = 0; i < this.doc.numPages; i++) {
        const items = await this.pageText(i);
        if (this.search.query !== q) return;
        items.forEach((s, item) => {
          const hay = this.search.matchCase ? s : s.toLowerCase();
          if (hay.includes(needle)) this.search.hits.push({ page: i, item });
        });
      }
    }
    this.searchCount.textContent = q ? (this.search.hits.length ? `0 / ${this.search.hits.length}` : "0 / 0") : "";
    if (this.search.hits.length) this.step(1);
    else this.repaintAll();
  }

  private step(dir: 1 | -1) {
    const n = this.search.hits.length;
    if (!n) return;
    this.search.current = (this.search.current + dir + n) % n;
    const hit = this.search.hits[this.search.current];
    this.searchCount.textContent = `${this.search.current + 1} / ${n}`;
    this.goToPage(hit.page + 1);
    this.repaintAll();
  }

  /** Highlight the text items of a `selection=` link (whole items, as pdf.js text spans). */
  showSelection(page: number, selection: string | null | undefined) {
    const m = selection ? /^(\d+),(\d+),(\d+),(\d+)$/.exec(selection) : null;
    this.linkSelection = m ? { page, from: Number(m[1]), fromOffset: Number(m[2]), to: Number(m[3]), toOffset: Number(m[4]) } : null;
    this.revealSelection = !!m;
    this.repaintAll();
  }

  /** The selected text is drawn after its page; scroll to it then, once, if it is out of view. */
  private revealSelection = false;

  private repaintAll() {
    for (const slot of this.pages) this.paintHighlights(slot);
  }

  private paintHighlights(slot: PageSlot) {
    const spans = [...slot.textEl.querySelectorAll<HTMLElement>(":scope > span, .markedContent > span")];
    spans.forEach((s) => {
      s.classList.remove("highlight", "selected");
      // Undo an earlier selection mark (the span's text was split around the selected part).
      if (s.dataset.linkText !== undefined) {
        s.textContent = s.dataset.linkText;
        delete s.dataset.linkText;
      }
    });
    const sel = this.linkSelection;
    if (sel && sel.page === slot.index + 1) {
      // Exactly the selected characters, like Obsidian: whole items in between, cut at both ends.
      (slot.text ?? [])
        .map((t, i) => [t, i] as const)
        .filter(([t]) => t.length > 0)
        .forEach(([, item], spanIndex) => {
          const span = spans[spanIndex];
          if (!span || item < sel.from || item > sel.to) return;
          const text = span.textContent ?? "";
          const start = item === sel.from ? Math.min(sel.fromOffset, text.length) : 0;
          const end = item === sel.to ? Math.min(sel.toOffset, text.length) : text.length;
          if (end <= start) return;
          span.dataset.linkText = text;
          const mark = document.createElement("span");
          mark.className = "mod-link-selection";
          mark.textContent = text.slice(start, end);
          span.replaceChildren(text.slice(0, start), mark, text.slice(end));
        });
      const mark = this.revealSelection ? slot.textEl.querySelector(".mod-link-selection") : null;
      if (mark) {
        this.revealSelection = false;
        const m = mark.getBoundingClientRect();
        const box = this.container.getBoundingClientRect();
        if (m.top < box.top || m.bottom > box.bottom) this.container.scrollTop += m.top - box.top - box.height / 3;
      }
    }
    if (!this.search.query) return;
    const current = this.search.hits[this.search.current];
    // TextLayer adds one span per non-empty text item, in order.
    const items = slot.text ?? [];
    const nonEmpty = items.map((s, i) => [s, i] as const).filter(([s]) => s.length > 0);
    nonEmpty.forEach(([, itemIndex], spanIndex) => {
      const isHit = this.search.hits.some((h) => h.page === slot.index && h.item === itemIndex);
      if (!isHit) return;
      const isCurrent = current?.page === slot.index && current.item === itemIndex;
      if (isCurrent || this.search.highlightAll) spans[spanIndex]?.classList.add("highlight", ...(isCurrent ? ["selected"] : []));
    });
  }

  /* ---------------- copy ---------------- */

  private onContextMenu(e: MouseEvent) {
    const sel = window.getSelection();
    const text = sel?.toString() ?? "";
    if (!text.trim() || !sel?.rangeCount || !this.container.contains(sel.anchorNode)) return;
    e.preventDefault();
    const range = sel.getRangeAt(0);
    const loc = this.selectionLocation(range);
    const page = loc?.page ?? this.currentPage();
    const link = `[[${this.opts.linktext}#page=${page}${loc ? `&selection=${loc.selection}` : ""}|${this.opts.title}, page ${page}]]`;
    openMenu({ x: e.clientX, y: e.clientY }, [
      { title: "Copy", onClick: () => this.copy(text) },
      { title: "Copy as quote", onClick: () => this.copy(`> ${text.replace(/\n/g, "\n> ")}\n\n${link}`) },
      { title: "Copy link to selection", onClick: () => this.copy(link) },
    ]);
  }

  /** Obsidian's `selection=startItem,startOffset,endItem,endOffset` (text item indexes on the page). */
  private selectionLocation(range: Range): { page: number; selection: string } | null {
    const spanOf = (n: Node) =>
      (n.nodeType === Node.TEXT_NODE ? n.parentElement : (n as HTMLElement))?.closest<HTMLElement>(".textLayer span:not(.mod-link-selection)");
    // Character offset inside the item's span, even when a highlight split its text.
    const offsetIn = (span: HTMLElement, node: Node, offset: number) => {
      const r = document.createRange();
      r.setStart(span, 0);
      r.setEnd(node, offset);
      return r.toString().length;
    };
    const a = spanOf(range.startContainer);
    const b = spanOf(range.endContainer);
    const pageEl = a?.closest<HTMLElement>(".page");
    if (!a || !b || !pageEl) return null;
    const slot = this.pages[Number(pageEl.dataset.page) - 1];
    const spans = [...slot.textEl.querySelectorAll<HTMLElement>(":scope > span, .markedContent > span")];
    const nonEmpty = (slot.text ?? []).map((s, i) => [s, i] as const).filter(([s]) => s.length > 0).map(([, i]) => i);
    const ia = nonEmpty[spans.indexOf(a)] ?? 0;
    const ib = nonEmpty[spans.indexOf(b)] ?? ia;
    const sa = offsetIn(a, range.startContainer, range.startOffset);
    const sb = offsetIn(b, range.endContainer, range.endOffset);
    return { page: slot.index + 1, selection: `${ia},${sa},${ib},${sb}` };
  }

  private copy(text: string) {
    if (this.opts.copy) this.opts.copy(text);
    else void navigator.clipboard?.writeText(text);
  }
}

const svg = (d: string) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  sidebar: svg('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>'),
  chevron: svg('<path d="m6 9 6 6 6-6"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  plus: svg('<path d="M5 12h14M12 5v14"/>'),
  display: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'),
  search: svg('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>'),
  up: svg('<path d="m18 15-6-6-6 6"/>'),
  down: svg('<path d="m6 9 6 6 6-6"/>'),
  settings: svg('<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-2.82 1.17V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-2.82-1.17l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 3 15.08H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6V4.5a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 2.82 1.17l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9v.09a2 2 0 0 1 0 4Z"/>'),
  x: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
};
