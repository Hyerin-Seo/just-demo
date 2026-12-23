import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, MessageSquarePlus, Scan, X } from "lucide-react";
import { notice } from "@just-demo/ui";
import { renderPageToCanvas, wordsInRect } from "./render-page";
import { addChatContextChip, addChatImageAttachment } from "./store";

/** Pages of the PDF viewer, and of the source reader (HTML pages, drawn to a canvas when captured). */
const PAGE = ".page[data-page], .jn-paper-page[data-page]";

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
}

function findPageNumberOfNode(node: Node | null): number {
  const el = node instanceof HTMLElement ? node : node?.parentElement;
  const pageEl = el?.closest<HTMLElement>(PAGE);
  const num = Number(pageEl?.dataset.page);
  return Number.isFinite(num) && num > 0 ? num : 1;
}

/**
 * Jenni AI-style PDF interactions, mounted over Obsidian's PdfViewer and over the source reader:
 * 1. Toolbar button "선택 항목 설명" / "× 선택 종료" → drag rectangle on any PDF page
 *    to crop the actual rendered PDF canvas into a PNG thumbnail attached to AI Chat.
 * 2. Selecting text in the PDF textLayer → floating "AI 채팅에 추가" bar (and Ctrl+L).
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
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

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

  // PDF text selection → floating "AI 채팅에 추가" bar + Ctrl+L shortcut.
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
        const text = sel.toString().trim();
        if (text.length < 2) {
          setTextSel(null);
          return;
        }
        if (!sel.anchorNode || !root.contains(sel.anchorNode)) {
          setTextSel(null);
          return;
        }
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        if (!rect.width && !rect.height) {
          setTextSel(null);
          return;
        }
        setTextSel({
          text,
          page: findPageNumberOfNode(sel.anchorNode),
          top: Math.max(52, rect.top - 42),
          left: Math.min(window.innerWidth - 260, Math.max(24, rect.left)),
        });
      }, 15);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTextSel(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l" && !e.shiftKey) {
        const root = hostRef.current;
        const sel = window.getSelection();
        if (!root || !sel || sel.isCollapsed || !sel.anchorNode || !root.contains(sel.anchorNode)) return;
        const text = sel.toString().trim();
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

    // Find the PDF page whose canvas overlaps the dragged rectangle most.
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

    // Also harvest any overlapping PDF text spans inside the dragged region.
    const spans = Array.from(bestPage.querySelectorAll<HTMLElement>(".textLayer span"));
    const pickedText: string[] = [];
    for (const sp of spans) {
      const sr = sp.getBoundingClientRect();
      if (sr.right >= x1 && sr.left <= x2 && sr.bottom >= y1 && sr.top <= y2) {
        const t = sp.textContent?.trim();
        if (t) pickedText.push(t);
      }
    }

    addChatImageAttachment({
      dataUrl,
      label: `${title} (p.${pageNum})`,
      path,
      page: pageNum,
      extractedText: (isHtmlPage ? pickedWords : pickedText.join(" ").trim()) || undefined,
    });
    notice(`PDF p.${pageNum} 영역을 AI 채팅에 첨부했습니다.`);
    setCaptureMode(false);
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
      const left = Math.min(s.x, ev.clientX);
      const top = Math.min(s.y, ev.clientY);
      const width = Math.abs(ev.clientX - s.x);
      const height = Math.abs(ev.clientY - s.y);
      setDragBox({ left, top, width, height });
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const s = dragStartRef.current;
      dragStartRef.current = null;
      setDragBox(null);
      if (!s) return;
      const box: RectBox = {
        left: Math.min(s.x, ev.clientX),
        top: Math.min(s.y, ev.clientY),
        width: Math.abs(ev.clientX - s.x),
        height: Math.abs(ev.clientY - s.y),
      };
      void finishCapture(box);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <>
      {toolbarTarget &&
        createPortal(
          <button
            type="button"
            className={`pdf-ai-toolbar-btn ${captureMode ? "is-active" : ""}`}
            title={captureMode ? "영역 선택 종료 (Esc)" : "PDF 영역을 드래그해 이미지로 AI 채팅에 첨부"}
            onClick={() => {
              setTextSel(null);
              setCaptureMode((v) => !v);
            }}
          >
            {captureMode ? <X size={13} /> : <Scan size={13} />}
            <span>{captureMode ? "선택 종료" : "선택 항목 설명"}</span>
          </button>,
          toolbarTarget,
        )}

      {captureMode && (
        <div
          className="pdf-ai-capture-overlay"
          onMouseDown={handleOverlayMouseDown}
          title="설명할 PDF 영역을 드래그하세요 (Esc: 취소)"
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

      {textSel && !captureMode && (
        <div
          className="pdf-ai-sel-bar"
          style={{ top: textSel.top, left: textSel.left }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="pdf-ai-sel-btn is-primary"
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
            <MessageSquarePlus size={12} />
            <span>AI 채팅에 추가</span>
          </button>
          <button
            type="button"
            className="pdf-ai-sel-btn"
            title="복사"
            onClick={() => {
              void navigator.clipboard?.writeText(textSel.text);
              window.getSelection()?.removeAllRanges();
              setTextSel(null);
              notice("복사되었습니다.");
            }}
          >
            <Copy size={12} />
          </button>
        </div>
      )}
    </>
  );
}
