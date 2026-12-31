import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BookMarked, Copy, Highlighter, MessageCircle, MessageSquarePlus, Scan, X } from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { useStore } from "../app/store";
import { openNewCommentPopover } from "./comments-store";
import {
  HARVEST_CLIP_MIME,
  addPdfHighlightMark,
  clearActiveHarvestDrag,
  pdfHighlightStore,
  readwisePrefsStore,
  resolveHarvestTargetDocPath,
  setActiveHarvestDrag,
  setReadwisePrefs,
  type HarvestClipDragPayload,
  type PdfHighlightMark,
  type PdfHighlightRectPct,
} from "./doc-library-store";
import { READWISE_COLORS, ReadwiseHighlightPopover } from "./ReadwiseHighlightPopover";
import { inboxFilterStore, openInboxForSource } from "./ReadwiseNotebookPanel";
import { renderPageToCanvas, wordsInRect } from "./render-page";
import { addChatContextChip, addChatImageAttachment } from "./store";

/** Pages of the PDF viewer, and of the source reader (HTML pages, drawn to a canvas when captured). */
const PAGE = ".page[data-page], .jn-paper-page[data-page]";

const COLORS = READWISE_COLORS;

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PdfTextSel {
  text: string;
  page: number;
  top: number;
  left: number;
  rectsPct: PdfHighlightRectPct[];
}

interface ActiveMarkPop {
  mark: PdfHighlightMark;
  top: number;
  left: number;
}

/** Clean PDF.js textLayer hard line-wrap newlines (e.g. "5\n월" → "5월", "있습니\n다" → "있습니다"). */
function normalizePdfExcerpt(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/-\n\s*/g, "")
    .replace(/([가-힣0-9])\n+([가-힣0-9])/g, "$1$2")
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function findPageNumberOfNode(node: Node | null): number {
  const el = node instanceof HTMLElement ? node : node?.parentElement;
  const pageEl = el?.closest<HTMLElement>(PAGE);
  const num = Number(pageEl?.dataset.page);
  return Number.isFinite(num) && num > 0 ? num : 1;
}

function buildPayloadFromMark(mark: PdfHighlightMark, title: string): HarvestClipDragPayload {
  const snippet = mark.excerpt.slice(0, 64) + (mark.excerpt.length > 64 ? "…" : "");
  return {
    kind: "highlight",
    title: mark.title || snippet || `${title} (p.${mark.page})`,
    excerpt: mark.excerpt,
    insertText: mark.excerpt,
    path: mark.pdfPath,
    page: mark.page,
    sourceRef: `${title} · p.${mark.page}`,
    thumbnailDataUrl: mark.thumbnailDataUrl,
    color: mark.color ?? "yellow",
  };
}

/**
 * Heptabase × Obsidian PDF++ style PDF Harvesting:
 * 1. Minimal toolbar: single clean `영역 캡처` toggle (no target-doc clutter).
 * 2. Selecting text → ultra-slim pill `[🟡 🟢 🔵 | AI | 코멘트 | 복사]`.
 *    Clicking a color saves a persistent draggable highlight right on the PDF page.
 * 3. Dragging an area → immediately saves a draggable cropped highlight box on the PDF page.
 * 4. Every highlight/area mark on the PDF page can be dragged & dropped directly into
 *    the Library panel, `.outline` editor, `.md` editor, or AI Chat!
 */
export function PdfAiOverlay({
  hostRef,
  path,
  title,
}: {
  hostRef: React.RefObject<HTMLDivElement | null>;
  path?: string;
  title: string;
}) {
  const [toolbarTarget, setToolbarTarget] = useState<HTMLElement | null>(null);
  const [captureMode, setCaptureMode] = useState(false);
  const [dragBox, setDragBox] = useState<RectBox | null>(null);
  const [textSel, setTextSel] = useState<PdfTextSel | null>(null);
  const [activeMarkPop, setActiveMarkPop] = useState<ActiveMarkPop | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const hlState = useStore(pdfHighlightStore);
  const rwPrefs = useStore(readwisePrefsStore);
  const pdfMarksCount = path ? hlState.marks.filter((m) => m.pdfPath === path).length : 0;

  // Sync draggable highlight & captured-area marks directly onto each rendered PDF page.
  useEffect(() => {
    const root = hostRef.current;
    if (!root || !path) return;
    let syncing = false;
    const syncMarks = () => {
      if (syncing) return;
      syncing = true;
      mo.disconnect();
      try {
        const pageEls = Array.from(root.querySelectorAll<HTMLElement>(PAGE));
        const marksForPdf = hlState.marks.filter((m) => m.pdfPath === path);
        for (const pageEl of pageEls) {
          const pageNum = Number(pageEl.dataset.page) || 1;
          let layer = pageEl.querySelector<HTMLElement>(":scope > .pdf-harvest-marks-layer");
          const pageMarks = marksForPdf.filter((m) => m.page === pageNum);
          if (pageMarks.length === 0) {
            layer?.remove();
            continue;
          }
          if (!layer) {
            layer = document.createElement("div");
            layer.className = "pdf-harvest-marks-layer";
            pageEl.appendChild(layer);
          }
          layer.replaceChildren();
          for (const m of pageMarks) {
            const colorClass = `mod-${m.color ?? "yellow"}`;
            const isArea = Boolean(m.thumbnailDataUrl);
            const payload = buildPayloadFromMark(m, title);
            for (const rc of m.rects) {
              const box = document.createElement("div");
              box.className = `pdf-harvest-mark ${colorClass}${isArea ? " is-area" : ""}`;
              box.dataset.hlId = m.id;
              box.dataset.hlExcerpt = m.excerpt;
              box.draggable = true;
              box.style.left = `${rc.leftPct}%`;
              box.style.top = `${rc.topPct}%`;
              box.style.width = `${rc.widthPct}%`;
              box.style.height = `${rc.heightPct}%`;
              box.title = "드래그해 문서·라이브러리로 끌어다 놓기 (클릭: 옵션)";

              box.addEventListener("dragstart", (ev) => {
                ev.stopPropagation();
                setActiveMarkPop(null);
                setActiveHarvestDrag(payload);
                ev.dataTransfer?.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
                ev.dataTransfer?.setData("text/plain", `> ${payload.excerpt} (${title} p.${m.page})`);
                if (ev.dataTransfer) ev.dataTransfer.effectAllowed = "copy";
                box.classList.add("is-dragging");
              });
              box.addEventListener("dragend", () => {
                box.classList.remove("is-dragging");
                clearActiveHarvestDrag();
              });
              box.addEventListener("click", (ev) => {
                ev.stopPropagation();
                const r = box.getBoundingClientRect();
                setTextSel(null);
                setActiveMarkPop({
                  mark: m,
                  top: Math.min(window.innerHeight - 52, r.bottom + 6),
                  left: Math.min(window.innerWidth - 280, Math.max(16, r.left)),
                });
              });
              layer.appendChild(box);
            }
          }
        }
      } finally {
        syncing = false;
        mo.observe(root, { childList: true, subtree: true });
      }
    };
    const mo = new MutationObserver((records) => {
      if (syncing) return;
      const relevant = records.some((rec) => {
        const target = rec.target as HTMLElement | null;
        if (target?.closest?.(".pdf-harvest-marks-layer")) return false;
        return rec.addedNodes.length > 0;
      });
      if (relevant) syncMarks();
    });
    syncMarks();
    return () => mo.disconnect();
  }, [hostRef, path, title, hlState.marks]);

  // Listen for `jenni:pdf-scroll-highlight` (from Library "분할 탭에서 크게 보기 ↗") → scroll to exact highlight or draw Jenni-style yellow spotlight box over matched PDF text!
  useEffect(() => {
    const onScrollToHighlight = (e: Event) => {
      const d = (e as CustomEvent<{ path?: string; page?: number; excerpt?: string }>).detail;
      if (!d || (d.path && path && d.path !== path)) return;
      const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
      const fullNeedle = norm(d.excerpt ?? "");
      const shortNeedle = fullNeedle.slice(0, 18);

      const tryFocus = (attempt: number) => {
        const root = hostRef.current;
        if (!root) return;

        // Clear any previous temporary spotlight box
        for (const old of root.querySelectorAll(".pdf-jenni-spotlight-box")) old.remove();

        // 1. Try matching an existing saved `.pdf-harvest-mark` by normalized excerpt
        if (shortNeedle.length >= 4) {
          const marks = Array.from(root.querySelectorAll<HTMLElement>(".pdf-harvest-mark"));
          const matchedMark = marks.find((el) => {
            const hay = norm(el.dataset.hlExcerpt ?? "");
            return hay.includes(shortNeedle) || (hay.length >= 6 && fullNeedle.includes(hay.slice(0, 18)));
          });
          if (matchedMark) {
            matchedMark.scrollIntoView({ behavior: "smooth", block: "center" });
            matchedMark.classList.remove("is-flash");
            void matchedMark.offsetWidth;
            matchedMark.classList.add("is-flash");
            window.setTimeout(() => matchedMark.classList.remove("is-flash"), 1600);
            return;
          }
        }

        // 2. Otherwise locate the exact passage in `.textLayer span` on the target page and draw a Jenni AI yellow spotlight box!
        const pageSelector = d.page
          ? `.page[data-page="${d.page}"], .jn-paper-page[data-page="${d.page}"]`
          : PAGE;
        const pageEls = Array.from(root.querySelectorAll<HTMLElement>(pageSelector));
        if (pageEls.length === 0) {
          if (attempt < 10) window.setTimeout(() => tryFocus(attempt + 1), 160);
          return;
        }

        if (shortNeedle.length >= 4) {
          for (const pageEl of pageEls) {
            const spans = Array.from(pageEl.querySelectorAll<HTMLElement>(".textLayer span"));
            if (spans.length === 0) continue;
            // Build concatenated normalized text with span index mapping
            let concat = "";
            const spanRanges: Array<{ span: HTMLElement; start: number; end: number }> = [];
            for (const sp of spans) {
              const t = norm(sp.textContent ?? "");
              if (!t) continue;
              const start = concat.length;
              concat += t;
              spanRanges.push({ span: sp, start, end: concat.length });
            }
            const hitIdx = concat.indexOf(shortNeedle);
            if (hitIdx >= 0) {
              const hitEnd = Math.min(concat.length, hitIdx + fullNeedle.length);
              const matchedSpans = spanRanges
                .filter((sr) => sr.end > hitIdx && sr.start < hitEnd)
                .map((sr) => sr.span);
              if (matchedSpans.length > 0) {
                const pr = pageEl.getBoundingClientRect();
                let minL = Infinity;
                let minT = Infinity;
                let maxR = -Infinity;
                let maxB = -Infinity;
                for (const sp of matchedSpans) {
                  const r = sp.getBoundingClientRect();
                  if (r.width < 1 || r.height < 1) continue;
                  minL = Math.min(minL, r.left);
                  minT = Math.min(minT, r.top);
                  maxR = Math.max(maxR, r.right);
                  maxB = Math.max(maxB, r.bottom);
                }
                if (Number.isFinite(minL) && pr.width > 0 && pr.height > 0) {
                  const pad = 4;
                  const box = document.createElement("div");
                  box.className = "pdf-jenni-spotlight-box";
                  box.style.left = `${Math.max(0, ((minL - pad - pr.left) / pr.width) * 100)}%`;
                  box.style.top = `${Math.max(0, ((minT - pad - pr.top) / pr.height) * 100)}%`;
                  box.style.width = `${Math.min(100, ((maxR - minL + pad * 2) / pr.width) * 100)}%`;
                  box.style.height = `${Math.min(100, ((maxB - minT + pad * 2) / pr.height) * 100)}%`;
                  pageEl.appendChild(box);
                  box.scrollIntoView({ behavior: "smooth", block: "center" });
                  return;
                }
              }
            }
          }
          // Text layer may still be rendering — retry briefly before falling back to page scroll
          if (attempt < 8) {
            window.setTimeout(() => tryFocus(attempt + 1), 160);
            return;
          }
        }

        // 3. Clean fallback: scroll to the target page (never highlight an unrelated mark)
        pageEls[0]?.scrollIntoView({ behavior: "smooth", block: "start" });
      };
      tryFocus(0);
    };
    window.addEventListener("jenni:pdf-scroll-highlight", onScrollToHighlight);
    return () => window.removeEventListener("jenni:pdf-scroll-highlight", onScrollToHighlight);
  }, [hostRef, path]);

  // Close active mark popover on outside click / Escape.
  useEffect(() => {
    if (!activeMarkPop) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest(".pdf-hl-pill, .rw-hl-pop-wrap, .pdf-harvest-mark")) return;
      setActiveMarkPop(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveMarkPop(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [activeMarkPop]);

  // Locate `.pdf-toolbar-left` created by PdfViewer once mounted.
  useEffect(() => {
    const root = hostRef.current;
    if (!root) return;
    const findTarget = () => {
      const el = root.querySelector<HTMLElement>(".pdf-toolbar-left, .jn-reader-ai-slot");
      if (el) setToolbarTarget(el);
    };
    findTarget();
    const mo = new MutationObserver(findTarget);
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [hostRef, path]);

  // Escape exits capture mode cleanly.
  useEffect(() => {
    if (!captureMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCaptureMode(false);
        setDragBox(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [captureMode]);

  // PDF text selection → ultra-slim highlight/AI/comment pill + Ctrl+L shortcut.
  useEffect(() => {
    const onMouseUp = () => {
      if (captureMode) return;
      window.setTimeout(() => {
        const root = hostRef.current;
        const sel = window.getSelection();
        if (!root || !sel || sel.isCollapsed || !sel.rangeCount) {
          setTextSel(null);
          return;
        }
        const text = normalizePdfExcerpt(sel.toString());
        if (text.length < 2) {
          setTextSel(null);
          return;
        }
        if (!sel.anchorNode || !root.contains(sel.anchorNode)) {
          setTextSel(null);
          return;
        }
        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) {
          setTextSel(null);
          return;
        }
        const anchorEl = sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode.parentElement;
        const pageEl = anchorEl?.closest<HTMLElement>(PAGE);
        const pageRect = pageEl?.getBoundingClientRect();
        const rectsPct: PdfHighlightRectPct[] = [];
        if (pageRect && pageRect.width > 0 && pageRect.height > 0) {
          for (const cr of Array.from(range.getClientRects())) {
            if (cr.width < 2 || cr.height < 2) continue;
            rectsPct.push({
              leftPct: Math.max(0, ((cr.left - pageRect.left) / pageRect.width) * 100),
              topPct: Math.max(0, ((cr.top - pageRect.top) / pageRect.height) * 100),
              widthPct: Math.min(100, (cr.width / pageRect.width) * 100),
              heightPct: Math.min(100, (cr.height / pageRect.height) * 100),
            });
          }
        }
        const pageNum = findPageNumberOfNode(sel.anchorNode);
        const popTop = Math.max(52, rect.top - 40);
        const popLeft = Math.min(window.innerWidth - 280, Math.max(20, rect.left));
        if (readwisePrefsStore.get().autoHighlight && path && rectsPct.length > 0) {
          const created = addPdfHighlightMark({
            pdfPath: path,
            page: pageNum,
            rects: rectsPct,
            color: readwisePrefsStore.get().defaultColor,
            mediaKind: "pdf",
            excerpt: text,
          });
          sel.removeAllRanges();
          setTextSel(null);
          setActiveMarkPop({ mark: created, top: Math.min(window.innerHeight - 60, rect.bottom + 8), left: popLeft });
          return;
        }
        setActiveMarkPop(null);
        setTextSel({
          text,
          page: pageNum,
          top: popTop,
          left: popLeft,
          rectsPct,
        });
      }, 15);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (e.key === "Escape") {
        setTextSel(null);
        return;
      }
      if (!typing && e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "h") {
        const root = hostRef.current;
        if (!root || root.offsetParent === null) return;
        e.preventDefault();
        const next = !readwisePrefsStore.get().autoHighlight;
        setReadwisePrefs({ autoHighlight: next });
        notice(next ? "Readwise 자동 하이라이트 켜짐 (Shift+H)" : "Readwise 자동 하이라이트 꺼짐");
        return;
      }
      if (!typing && e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === "!" || e.code === "Digit1")) {
        const root = hostRef.current;
        if (!root || root.offsetParent === null) return;
        e.preventDefault();
        setReadwisePrefs({ notebookOpen: !readwisePrefsStore.get().notebookOpen });
        return;
      }
      if (!typing && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "h" && textSel && path) {
        e.preventDefault();
        const created = addPdfHighlightMark({
          pdfPath: path,
          page: textSel.page,
          rects: textSel.rectsPct,
          color: readwisePrefsStore.get().defaultColor,
          mediaKind: "pdf",
          excerpt: textSel.text,
        });
        window.getSelection()?.removeAllRanges();
        setTextSel(null);
        setActiveMarkPop({ mark: created, top: textSel.top + 44, left: textSel.left });
        notice("하이라이트 저장 (H) — N: 메모 · T: 태그");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l" && !e.shiftKey) {
        const root = hostRef.current;
        const sel = window.getSelection();
        if (!root || !sel || sel.isCollapsed || !sel.anchorNode || !root.contains(sel.anchorNode)) return;
        const text = normalizePdfExcerpt(sel.toString());
        if (!text) return;
        e.preventDefault();
        const page = findPageNumberOfNode(sel.anchorNode);
        addChatContextChip({
          kind: "pdf",
          label: `${title} (p.${page})`,
          path,
          detail: `${title} (p.${page})\n${text}`,
        });
        setTextSel(null);
        sel.removeAllRanges();
        notice("선택한 PDF 텍스트를 AI 채팅에 추가했습니다.");
      }
    };

    document.addEventListener("mouseup", onMouseUp);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mouseup", onMouseUp);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [captureMode, hostRef, path, title]);

  const finishCapture = async (clientRect: RectBox) => {
    const root = hostRef.current;
    if (!root || clientRect.width < 12 || clientRect.height < 12) return;

    const selRight = clientRect.left + clientRect.width;
    const selBottom = clientRect.top + clientRect.height;

    const pageEls = Array.from(root.querySelectorAll<HTMLElement>(PAGE));
    let bestPage: HTMLElement | null = null;
    let bestArea = 0;
    for (const p of pageEls) {
      const r = p.getBoundingClientRect();
      const ix = Math.max(0, Math.min(selRight, r.right) - Math.max(clientRect.left, r.left));
      const iy = Math.max(0, Math.min(selBottom, r.bottom) - Math.max(clientRect.top, r.top));
      const area = ix * iy;
      if (area > bestArea) {
        bestArea = area;
        bestPage = p;
      }
    }

    if (!bestPage) {
      notice("PDF 페이지 영역 위에서 드래그해 주세요.");
      return;
    }

    const pageNum = Number(bestPage.dataset.page) || 1;
    const isHtmlPage = bestPage.classList.contains("jn-paper-page");
    const cRect = bestPage.querySelector("canvas")?.getBoundingClientRect() ?? bestPage.getBoundingClientRect();
    const canvas = isHtmlPage
      ? await renderPageToCanvas(bestPage, Math.max(2, window.devicePixelRatio)).catch(() => null)
      : bestPage.querySelector("canvas");
    if (!canvas || !canvas.width || !canvas.height) {
      notice("페이지 렌더링 완료 후 다시 선택해 주세요.");
      return;
    }

    const x1 = Math.max(cRect.left, clientRect.left);
    const y1 = Math.max(cRect.top, clientRect.top);
    const x2 = Math.min(cRect.right, selRight);
    const y2 = Math.min(cRect.bottom, selBottom);
    const w = x2 - x1;
    const h = y2 - y1;
    if (w < 8 || h < 8) return;
    const pickedWords = isHtmlPage ? wordsInRect(bestPage, x1, y1, x2, y2) : "";

    const scaleX = canvas.width / cRect.width;
    const scaleY = canvas.height / cRect.height;
    const sx = Math.max(0, Math.floor((x1 - cRect.left) * scaleX));
    const sy = Math.max(0, Math.floor((y1 - cRect.top) * scaleY));
    const sw = Math.min(canvas.width - sx, Math.ceil(w * scaleX));
    const sh = Math.min(canvas.height - sy, Math.ceil(h * scaleY));

    const off = document.createElement("canvas");
    off.width = Math.max(1, sw);
    off.height = Math.max(1, sh);
    const ctx = off.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, off.width, off.height);
    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, off.width, off.height);
    const dataUrl = off.toDataURL("image/png");

    const spans = Array.from(bestPage.querySelectorAll<HTMLElement>(".textLayer span"));
    const pickedText: string[] = [];
    for (const sp of spans) {
      const sr = sp.getBoundingClientRect();
      if (sr.right >= x1 && sr.left <= x2 && sr.bottom >= y1 && sr.top <= y2) {
        const t = sp.textContent?.trim();
        if (t) pickedText.push(t);
      }
    }

    const extractedText = normalizePdfExcerpt(isHtmlPage ? pickedWords : pickedText.join(" "));
    const pageRect = bestPage.getBoundingClientRect();
    const rectPct: PdfHighlightRectPct = {
      leftPct: pageRect.width > 0 ? Math.max(0, ((x1 - pageRect.left) / pageRect.width) * 100) : 0,
      topPct: pageRect.height > 0 ? Math.max(0, ((y1 - pageRect.top) / pageRect.height) * 100) : 0,
      widthPct: pageRect.width > 0 ? Math.min(100, (w / pageRect.width) * 100) : 0,
      heightPct: pageRect.height > 0 ? Math.min(100, (h / pageRect.height) * 100) : 0,
    };

    const created = addPdfHighlightMark({
      pdfPath: path ?? title,
      page: pageNum,
      rects: [rectPct],
      color: "yellow",
      title: extractedText
        ? extractedText.slice(0, 56) + (extractedText.length > 56 ? "…" : "")
        : `${title} 영역 캡처 (p.${pageNum})`,
      excerpt: extractedText || `${title} p.${pageNum} 영역 캡처`,
      thumbnailDataUrl: dataUrl,
    });

    setCaptureMode(false);
    setActiveMarkPop({
      mark: created,
      top: Math.min(window.innerHeight - 52, y2 + 6),
      left: Math.min(window.innerWidth - 280, Math.max(16, x1)),
    });
    notice("영역 하이라이트를 저장했습니다 — 그대로 드래그해 문서나 라이브러리에 끌어다 놓으세요.");
  };

  const handleOverlayMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    dragStartRef.current = { x: startX, y: startY };
    setDragBox({ left: startX, top: startY, width: 0, height: 0 });

    const onMove = (ev: MouseEvent) => {
      const s = dragStartRef.current;
      if (!s) return;
      setDragBox({
        left: Math.min(s.x, ev.clientX),
        top: Math.min(s.y, ev.clientY),
        width: Math.abs(ev.clientX - s.x),
        height: Math.abs(ev.clientY - s.y),
      });
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const s = dragStartRef.current;
      dragStartRef.current = null;
      setDragBox(null);
      if (!s) return;
      void finishCapture({
        left: Math.min(s.x, ev.clientX),
        top: Math.min(s.y, ev.clientY),
        width: Math.abs(ev.clientX - s.x),
        height: Math.abs(ev.clientY - s.y),
      });
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const openCommentForExcerpt = (quote: string, page: number, top: number, left: number) => {
    const targetDoc = path || resolveHarvestTargetDocPath() || "";
    openNewCommentPopover({
      pagePath: targetDoc,
      targetKind: "selection",
      quote: `${quote} (${title} p.${page})`,
      rect: { top, left, right: left + 160, bottom: top + 24 },
    });
  };

  return (
    <>
      {/* Readwise + PDF++ Toolbar: Area Capture | Auto-Highlight (Shift+H) | Notebook (Shift+1) */}
      {toolbarTarget &&
        createPortal(
          <span className="rw-pdf-toolbar-group">
            <button
              type="button"
              className={cx("pdf-ai-toolbar-btn", captureMode && "is-active")}
              title={captureMode ? "영역 캡처 종료 (Esc)" : "영역 캡처 (드래그해 하이라이트 생성)"}
              onClick={() => {
                setTextSel(null);
                setActiveMarkPop(null);
                setCaptureMode((v) => !v);
              }}
            >
              {captureMode ? <X size={13} /> : <Scan size={13} />}
              <span>{captureMode ? "선택 종료" : "영역 캡처"}</span>
            </button>
            <button
              type="button"
              className={cx("pdf-ai-toolbar-btn", rwPrefs.autoHighlight && "is-active")}
              title="Readwise 자동 하이라이트 (Shift+H) — 드래그 즉시 형광펜 저장"
              onClick={() => {
                const next = !rwPrefs.autoHighlight;
                setReadwisePrefs({ autoHighlight: next });
                notice(next ? "자동 하이라이트 켜짐 (Shift+H)" : "자동 하이라이트 꺼짐");
              }}
            >
              <Highlighter size={13} />
              <span>자동 하이라이트</span>
            </button>
            <button
              type="button"
              className={cx("pdf-ai-toolbar-btn", inboxFilterStore.get().sourcePath === path && "is-active")}
              title="좌측 수집함에서 이 문서의 하이라이트만 모아보기"
              onClick={() => path && openInboxForSource(path, title)}
            >
              <BookMarked size={13} />
              <span>수집함{pdfMarksCount > 0 ? ` (${pdfMarksCount})` : ""}</span>
            </button>
          </span>,
          toolbarTarget,
        )}

      {captureMode && (
        <div
          className="pdf-ai-capture-overlay"
          onMouseDown={handleOverlayMouseDown}
          title="캡처할 영역을 드래그하세요 (Esc: 취소)"
        >
          {dragBox && dragBox.width > 2 && dragBox.height > 2 && (
            <div
              className="pdf-ai-capture-rect"
              style={{
                left: dragBox.left,
                top: dragBox.top,
                width: dragBox.width,
                height: dragBox.height,
              }}
            />
          )}
        </div>
      )}

      {/* Ultra-slim Heptabase/PDF++ pill on text selection: [🟡 🟢 🔵 | ✨ AI | 💬 코멘트 | 📋] */}
      {textSel &&
        !captureMode &&
        createPortal(
          <div
            className="pdf-hl-pill"
            style={{ top: textSel.top, left: textSel.left }}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="pdf-hl-dots">
              {COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={cx("pdf-hl-dot", `mod-${c.id}`)}
                  title={`${c.label} 하이라이트 저장 (이후 드래그해 문서·라이브러리에 끌어다 놓기)`}
                  onClick={() => {
                    if (path && textSel.rectsPct.length > 0) {
                      const created = addPdfHighlightMark({
                        pdfPath: path,
                        page: textSel.page,
                        rects: textSel.rectsPct,
                        color: c.id,
                        mediaKind: "pdf",
                        excerpt: textSel.text,
                      });
                      setActiveMarkPop({ mark: created, top: textSel.top + 44, left: textSel.left });
                    }
                    window.getSelection()?.removeAllRanges();
                    setTextSel(null);
                    notice("형광펜 저장 완료 — N: 메모 · T: 태그 · 드래그로 인용");
                  }}
                />
              ))}
            </div>
            <span className="pdf-hl-sep" />
            <button
              type="button"
              className="pdf-hl-btn"
              title="AI 채팅에서 인용 (Ctrl+L)"
              onClick={() => {
                addChatContextChip({
                  kind: "pdf",
                  label: `${title} (p.${textSel.page})`,
                  path,
                  detail: `${title} (p.${textSel.page})\n${textSel.text}`,
                });
                window.getSelection()?.removeAllRanges();
                setTextSel(null);
                notice("선택한 PDF 텍스트를 AI 채팅에 추가했습니다.");
              }}
            >
              <MessageCircle size={15} strokeWidth={1.75} />
              <span>채팅에서 인용</span>
            </button>
            <button
              type="button"
              className="pdf-hl-btn"
              title="코멘트 남기기 (@리서치·@레퍼런스·@리소스 매니저 호출)"
              onClick={() => {
                const { text, page, top, left } = textSel;
                window.getSelection()?.removeAllRanges();
                setTextSel(null);
                openCommentForExcerpt(text, page, top, left);
              }}
            >
              <MessageSquarePlus size={15} strokeWidth={1.75} />
              <span>코멘트</span>
            </button>
            <button
              type="button"
              className="pdf-hl-btn"
              title="복사 및 인용"
              onClick={() => {
                void navigator.clipboard?.writeText(`> ${textSel.text} (${title} p.${textSel.page})`);
                window.getSelection()?.removeAllRanges();
                setTextSel(null);
                notice("인용문으로 복사되었습니다.");
              }}
            >
              <Copy size={15} strokeWidth={1.75} />
              <span>복사</span>
            </button>
          </div>,
          document.body,
        )}

      {/* Full Readwise Highlight Popover (Colors, Note N, Tags T, .h1/.c1, Ghostreader AI, Favorite, Comment) */}
      {activeMarkPop && (
        <ReadwiseHighlightPopover
          markId={activeMarkPop.mark.id}
          top={activeMarkPop.top}
          left={activeMarkPop.left}
          onClose={() => setActiveMarkPop(null)}
          onQuoteToChat={(m) => {
            addChatContextChip({
              kind: "pdf",
              label: `${title} (p.${m.page})`,
              path,
              detail: `${title} (p.${m.page})\n${m.excerpt}${m.note ? `\n메모: ${m.note}` : ""}`,
            });
            if (m.thumbnailDataUrl) {
              addChatImageAttachment({
                dataUrl: m.thumbnailDataUrl,
                label: `${title} (p.${m.page})`,
                path,
                page: m.page,
                extractedText: m.excerpt,
              });
            }
            notice("AI 채팅 입력창에 인라인 칩으로 추가했습니다.");
          }}
          onComment={(m, rect) => {
            setActiveMarkPop(null);
            openCommentForExcerpt(m.excerpt, m.page, rect.top, rect.left);
          }}
        />
      )}
    </>
  );
}
