import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { embedFor, importAttachments, renderPdfCover } from "@just-demo/editor";
import { OUTLINE_DRAG_MIME, outlineNodesToMarkdown, type ExternalOutlineDragPayload } from "@vibe/outliner/editor";
import { DRAG_MIME, cx, dragManager, notice } from "@just-demo/ui";
import { settings, vault } from "../app/store";
import { DUMMY_CITATIONS } from "./dummy-data";
import { getDocLibraryItems } from "./doc-library-store";
import { openFileBeside, openSourceReader, openWebBeside } from "./store";
import { INLINE_REF_RE, type InlinePromptRef } from "./slot-memo-store";

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;

export function classifyRefKind(target: string, name?: string): InlinePromptRef["kind"] {
  const t = target.trim();
  const n = (name ?? "").trim();
  if (/^https?:\/\//i.test(t)) return "link";
  if (IMAGE_EXT_RE.test(t) || IMAGE_EXT_RE.test(n)) return "image";
  if (/\.pdf$/i.test(t) || /\.pdf$/i.test(n)) return "pdf";
  if (/\.outline$/i.test(t) || /\.outline$/i.test(n)) return "outline";
  if (/\.md$/i.test(t) || /\.md$/i.test(n)) return "md";

  const f = vault.getFileByPath(t) ?? vault.resolveLink(t, "") ?? (n ? vault.resolveLink(n, "") : null);
  if (f) {
    const ext = f.extension.toLowerCase();
    if (ext === "pdf") return "pdf";
    if (ext === "outline") return "outline";
    if (ext === "md") return "md";
    if (/^(png|jpe?g|gif|webp|svg|bmp|avif)$/.test(ext)) return "image";
  }

  const cit = Object.values(DUMMY_CITATIONS).find(
    (c) => c.narrativeLabel === n || c.title === n || c.inlineLabel === n,
  );
  if (cit) return cit.type === "볼트 자료" ? "md" : "pdf";
  return "md";
}

export function resolveImageSrc(target: string, sourcePath: string): string | null {
  const f = vault.getFileByPath(target) ?? vault.resolveLink(target, sourcePath);
  if (!f) return null;
  const data = embedFor(vault, f);
  return data && "src" in data ? data.src : null;
}

export function openInlineRef(
  ref: InlinePromptRef,
  sourcePath: string,
  onOpenLightbox?: (src: string, name: string) => void,
) {
  if (ref.kind === "image") {
    const imgFile = vault.getFileByPath(ref.target) ?? vault.resolveLink(ref.target, sourcePath);
    if (imgFile) {
      openFileBeside(imgFile.path);
      return;
    }
    const src = resolveImageSrc(ref.target, sourcePath);
    if (src && onOpenLightbox) {
      onOpenLightbox(src, ref.label);
      return;
    }
  }
  if (ref.kind === "link" || /^https?:\/\//i.test(ref.target)) {
    openWebBeside(ref.target);
    return;
  }
  if (ref.kind === "bullet" || ref.kind === "quote") {
    const f = vault.getFileByPath(ref.target);
    if (f && f.path !== sourcePath) {
      openFileBeside(f.path);
    }
    return;
  }
  const f = vault.getFileByPath(ref.target) ?? vault.resolveLink(ref.target, sourcePath);
  if (f) {
    openFileBeside(f.path);
    return;
  }
  const matchedCit = Object.values(DUMMY_CITATIONS).find(
    (c) => c.narrativeLabel === ref.label || c.title === ref.label || c.inlineLabel === ref.label,
  );
  if (matchedCit) {
    openSourceReader(matchedCit);
    return;
  }
  notice(`"${ref.label}" 원문을 찾을 수 없습니다`);
}

function createChipElement(
  ref: InlinePromptRef | undefined,
  fallbackId: string,
  fallbackLabel: string,
  sourcePath: string,
): HTMLSpanElement {
  const kind = ref?.kind ?? "md";
  const label = ref?.label ?? fallbackLabel;
  const span = document.createElement("span");
  span.contentEditable = "false";
  span.className = `ip-chip is-${kind}`;
  span.dataset.refId = fallbackId;
  span.dataset.refLabel = label;

  if (kind === "image" && ref) {
    const src = resolveImageSrc(ref.target, sourcePath);
    if (src) {
      const img = document.createElement("img");
      img.src = src;
      img.alt = label;
      img.className = "ip-chip-thumb";
      span.appendChild(img);
    } else {
      const badge = document.createElement("span");
      badge.className = "ip-chip-badge is-image";
      badge.textContent = "IMG";
      span.appendChild(badge);
    }
  } else {
    const badge = document.createElement("span");
    badge.className = `ip-chip-badge is-${kind}`;
    badge.textContent =
      kind === "pdf"
        ? "PDF"
        : kind === "outline" || kind === "bullet"
          ? "•"
          : kind === "link"
            ? "↗"
            : kind === "quote"
              ? "“"
              : "M↓";
    span.appendChild(badge);
  }

  const txt = document.createElement("span");
  txt.className = "ip-chip-label";
  txt.textContent = label;
  span.appendChild(txt);

  const rm = document.createElement("button");
  rm.type = "button";
  rm.className = "ip-chip-x";
  rm.setAttribute("aria-label", "참조 제거");
  rm.textContent = "×";
  span.appendChild(rm);

  return span;
}

function hydrateEditorDom(
  root: HTMLElement,
  value: string,
  inlineRefs: Record<string, InlinePromptRef>,
  sourcePath: string,
) {
  root.innerHTML = "";
  if (!value) return;

  const lines = value.split("\n");
  lines.forEach((line, lineIdx) => {
    if (lineIdx > 0) {
      root.appendChild(document.createElement("br"));
    }
    const re = new RegExp(INLINE_REF_RE.source, "g");
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null) {
      if (m.index > last) {
        root.appendChild(document.createTextNode(line.slice(last, m.index)));
      }
      const label = m[1];
      const id = m[2];
      root.appendChild(createChipElement(inlineRefs[id], id, label, sourcePath));
      last = m.index + m[0].length;
    }
    if (last < line.length) {
      root.appendChild(document.createTextNode(line.slice(last)));
    }
  });
}

function serializeEditorDom(root: HTMLElement): string {
  const parts: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent ?? "").replace(/\u200B/g, "");
      if (txt) parts.push(txt);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.dataset.refId) {
      const lbl = (el.dataset.refLabel ?? "").replace(/[\]\(\)]/g, "");
      parts.push(`@[${lbl}](ref:${el.dataset.refId})`);
      return;
    }
    if (el.tagName === "BR") {
      parts.push("\n");
      return;
    }
    if (el.tagName === "DIV" || el.tagName === "P") {
      if (parts.length > 0 && !parts[parts.length - 1].endsWith("\n")) {
        parts.push("\n");
      }
      el.childNodes.forEach(walk);
      return;
    }
    el.childNodes.forEach(walk);
  };

  root.childNodes.forEach(walk);
  return parts.join("").replace(/\n+$/, (m) => (m.length > 1 ? "\n" : ""));
}

export interface InlinePromptEditorHandle {
  focus: () => void;
  focusEnd: () => void;
  insertRef: (ref: InlinePromptRef) => void;
  openMentionMenu: (trigger?: "@" | "/") => void;
}

interface InlinePromptEditorProps {
  value: string;
  inlineRefs: Record<string, InlinePromptRef>;
  sourcePath: string;
  placeholder?: string;
  className?: string;
  compact?: boolean;
  singleLine?: boolean;
  onChange: (nextValue: string, nextRefs: Record<string, InlinePromptRef>) => void;
  onOpenLightbox?: (src: string, name: string) => void;
  onEnter?: () => void;
  onTab?: (shift: boolean) => void;
  onBackspaceEmpty?: () => void;
  onArrowVertical?: (dir: "up" | "down") => void;
  onSelectAllBullets?: () => void;
  onFocusEditor?: () => void;
  onDropOutlineMarkdown?: (md: string) => void;
}

export const InlinePromptEditor = forwardRef<InlinePromptEditorHandle, InlinePromptEditorProps>(
  function InlinePromptEditor(
    {
      value,
      inlineRefs,
      sourcePath,
      placeholder,
      className,
      compact,
      singleLine,
      onChange,
      onOpenLightbox,
      onEnter,
      onTab,
      onBackspaceEmpty,
      onArrowVertical,
      onSelectAllBullets,
      onFocusEditor,
      onDropOutlineMarkdown,
    },
    fwdRef,
  ) {
    const rootRef = useRef<HTMLDivElement>(null);
    const composingRef = useRef(false);
    const lastValueRef = useRef<string | null>(null);
    const lastRefsKeyRef = useRef<string>("");
    const savedRangeRef = useRef<Range | null>(null);

    const [dragOver, setDragOver] = useState(false);
    const [mentionState, setMentionState] = useState<{
      trigger: "@" | "/";
      query: string;
      top: number;
      left: number;
      range: Range;
      replaceAt: boolean;
      index: number;
    } | null>(null);
    const [hoverPreview, setHoverPreview] = useState<{
      ref: InlinePromptRef;
      top: number;
      left: number;
    } | null>(null);
    const [pdfCovers, setPdfCovers] = useState<Record<string, string>>({});
    const mentionPopRef = useRef<HTMLDivElement>(null);

    const refsKey = useMemo(() => Object.keys(inlineRefs).sort().join(","), [inlineRefs]);

    // Hydrate DOM when external value changes
    useEffect(() => {
      const el = rootRef.current;
      if (!el || composingRef.current) return;
      if (value === lastValueRef.current && refsKey === lastRefsKeyRef.current) return;
      hydrateEditorDom(el, value, inlineRefs, sourcePath);
      lastValueRef.current = value;
      lastRefsKeyRef.current = refsKey;
    }, [value, inlineRefs, refsKey, sourcePath]);

    // Separate candidate pools:
    // `@` -> ONLY this document's Library items
    // `/` -> Entire Vault file tree
    const mentionCandidates = useMemo(() => {
      if (!mentionState) return [];
      const out: Array<{
        target: string;
        label: string;
        kind: InlinePromptRef["kind"];
        sub: string;
      }> = [];
      const seen = new Set<string>();

      if (mentionState.trigger === "@") {
        const libItems = sourcePath ? getDocLibraryItems(sourcePath) : [];
        for (const it of libItems) {
          const target = it.path ?? it.url ?? it.title;
          const kind: InlinePromptRef["kind"] =
            it.kind === "web"
              ? "link"
              : it.kind === "citation"
                ? "quote"
                : classifyRefKind(target, it.title);
          if (!seen.has(target)) {
            seen.add(target);
            out.push({
              target,
              label: it.title,
              kind,
              sub: it.meta || "라이브러리",
            });
          }
        }
        return out;
      }

      // `/` -> Vault-wide file tree search
      for (const f of vault.getFiles()) {
        if (f.path === sourcePath) continue;
        if (!seen.has(f.path)) {
          seen.add(f.path);
          out.push({
            target: f.path,
            label: f.name,
            kind: classifyRefKind(f.path, f.name),
            sub: f.path.includes("/") ? f.path.split("/").slice(0, -1).join("/") : "볼트 루트",
          });
        }
      }
      return out;
    }, [sourcePath, mentionState?.trigger, mentionState !== null]);

    const filteredCandidates = useMemo(() => {
      if (!mentionState) return [];
      const q = mentionState.query.trim().toLowerCase();
      if (!q) return mentionCandidates.slice(0, 12);
      return mentionCandidates
        .filter((c) => c.label.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q))
        .slice(0, 12);
    }, [mentionCandidates, mentionState]);

    // Lazy PDF cover render for hover preview
    useEffect(() => {
      if (!hoverPreview || hoverPreview.ref.kind !== "pdf") return;
      const key = hoverPreview.ref.target;
      if (pdfCovers[key]) return;
      const f =
        vault.getFileByPath(key) ??
        vault.resolveLink(key, sourcePath) ??
        vault.resolveLink(hoverPreview.ref.label, sourcePath);
      if (!f || f.extension.toLowerCase() !== "pdf") return;
      let stale = false;
      void renderPdfCover(vault.read(f), 180).then((src) => {
        if (!stale && src) setPdfCovers((prev) => ({ ...prev, [key]: src }));
      });
      return () => {
        stale = true;
      };
    }, [hoverPreview, pdfCovers, sourcePath]);

    // Close mention popup on outside click
    useEffect(() => {
      if (!mentionState) return;
      const onDown = (e: MouseEvent) => {
        const t = e.target as HTMLElement | null;
        if (!t) return;
        if (mentionPopRef.current?.contains(t)) return;
        if (rootRef.current?.contains(t)) return;
        setMentionState(null);
      };
      document.addEventListener("mousedown", onDown);
      return () => document.removeEventListener("mousedown", onDown);
    }, [mentionState]);

    const emitCurrent = useCallback(
      (extraRefs?: Record<string, InlinePromptRef>) => {
        const el = rootRef.current;
        if (!el) return;
        const serialized = serializeEditorDom(el);
        const mergedRefs = extraRefs ? { ...inlineRefs, ...extraRefs } : inlineRefs;
        lastValueRef.current = serialized;
        lastRefsKeyRef.current = Object.keys(mergedRefs).sort().join(",");
        onChange(serialized, mergedRefs);
      },
      [inlineRefs, onChange],
    );

    const saveSelection = () => {
      const el = rootRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0) return;
      const r = sel.getRangeAt(0);
      if (el.contains(r.commonAncestorContainer)) {
        savedRangeRef.current = r.cloneRange();
      }
    };

    const insertChipAtRange = useCallback(
      (ref: InlinePromptRef, rangeOverride?: Range | null) => {
        const el = rootRef.current;
        if (!el) return;
        el.focus();

        const sel = window.getSelection();
        let range = rangeOverride ?? savedRangeRef.current;
        if (!range || !el.contains(range.commonAncestorContainer)) {
          range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
        }

        range.deleteContents();
        const chipEl = createChipElement(ref, ref.id, ref.label, sourcePath);
        const space = document.createTextNode(" ");
        range.insertNode(space);
        range.insertNode(chipEl);

        const after = document.createRange();
        after.setStartAfter(space);
        after.collapse(true);
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(after);
        }
        savedRangeRef.current = after.cloneRange();
        emitCurrent({ [ref.id]: ref });
      },
      [emitCurrent, sourcePath],
    );

    const pickMentionCandidate = useCallback(
      (cand: { target: string; label: string; kind: InlinePromptRef["kind"] }) => {
        if (!mentionState) return;
        const ref: InlinePromptRef = {
          id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: cand.kind,
          target: cand.target,
          label: cand.label,
        };
        insertChipAtRange(ref, mentionState.range);
        setMentionState(null);
      },
      [insertChipAtRange, mentionState],
    );

    useImperativeHandle(
      fwdRef,
      () => ({
        focus: () => rootRef.current?.focus(),
        focusEnd: () => {
          const el = rootRef.current;
          if (!el) return;
          el.focus();
          const r = document.createRange();
          r.selectNodeContents(el);
          r.collapse(false);
          const sel = window.getSelection();
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(r);
          }
          savedRangeRef.current = r.cloneRange();
        },
        insertRef: (ref: InlinePromptRef) => insertChipAtRange(ref),
        openMentionMenu: (trigger: "@" | "/" = "@") => {
          const el = rootRef.current;
          if (!el) return;
          el.focus();
          const sel = window.getSelection();
          let r = savedRangeRef.current;
          if (!r || !el.contains(r.commonAncestorContainer)) {
            r = document.createRange();
            r.selectNodeContents(el);
            r.collapse(false);
          }
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(r);
          }
          const rect = r.getBoundingClientRect();
          const hostRect = el.getBoundingClientRect();
          const top = Math.min(
            window.innerHeight - 240,
            Math.round((rect.height > 0 ? rect.bottom : hostRect.top + 28) + 6),
          );
          const left = Math.max(
            12,
            Math.min(window.innerWidth - 252, Math.round(rect.width > 0 || rect.left > 0 ? rect.left : hostRect.left)),
          );
          setMentionState({
            trigger,
            query: "",
            top,
            left,
            range: r.cloneRange(),
            replaceAt: false,
            index: 0,
          });
        },
      }),
      [insertChipAtRange],
    );

    const detectAtTrigger = () => {
      const el = rootRef.current;
      const sel = window.getSelection();
      if (!el || !sel || sel.rangeCount === 0 || !sel.isCollapsed) {
        setMentionState(null);
        return;
      }
      const r = sel.getRangeAt(0);
      if (!el.contains(r.startContainer) || r.startContainer.nodeType !== Node.TEXT_NODE) {
        setMentionState(null);
        return;
      }
      const textNode = r.startContainer as Text;
      const before = textNode.data.slice(0, r.startOffset);
      if (/https?:\/\/\S*$/i.test(before)) {
        setMentionState(null);
        return;
      }
      const m = before.match(/([@/])([^\s@/]{0,28})$/);
      if (!m) {
        setMentionState(null);
        return;
      }
      const trigger = m[1] as "@" | "/";
      const query = m[2] ?? "";
      const atStart = r.startOffset - query.length - 1;
      const replaceRange = document.createRange();
      replaceRange.setStart(textNode, Math.max(0, atStart));
      replaceRange.setEnd(textNode, r.startOffset);

      const rect = r.getBoundingClientRect();
      const hostRect = el.getBoundingClientRect();
      const top = Math.min(
        window.innerHeight - 240,
        Math.round((rect.bottom > 0 ? rect.bottom : hostRect.top + 24) + 6),
      );
      const left = Math.max(
        12,
        Math.min(window.innerWidth - 252, Math.round(rect.left > 0 ? rect.left : hostRect.left)),
      );
      setMentionState({
        trigger,
        query,
        top,
        left,
        range: replaceRange,
        replaceAt: true,
        index: 0,
      });
    };

    const canAcceptDrop = (e: React.DragEvent) => {
      const types = Array.from(e.dataTransfer.types);
      const d = dragManager.draggable;
      return (
        d?.type === "file" ||
        d?.type === "files" ||
        types.includes(DRAG_MIME) ||
        types.includes(OUTLINE_DRAG_MIME) ||
        types.includes("Files") ||
        types.includes("text/uri-list") ||
        types.includes("text/plain")
      );
    };

    const getDropRange = (e: React.DragEvent): Range | null => {
      const el = rootRef.current;
      if (!el) return null;
      const docWithCaret = document as Document & {
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
      };
      let r: Range | null = null;
      if (docWithCaret.caretRangeFromPoint) {
        r = docWithCaret.caretRangeFromPoint(e.clientX, e.clientY);
      } else if (docWithCaret.caretPositionFromPoint) {
        const pos = docWithCaret.caretPositionFromPoint(e.clientX, e.clientY);
        if (pos) {
          r = document.createRange();
          r.setStart(pos.offsetNode, pos.offset);
          r.collapse(true);
        }
      }
      if (r && el.contains(r.commonAncestorContainer)) return r;
      return null;
    };

    const handleDrop = async (e: React.DragEvent) => {
      if (!canAcceptDrop(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setDragOver(false);

      const dropRange = getDropRange(e);

      // 1) Outline bullet(s) -> if parent handles nested outline drop, delegate; else inline bullet chip
      const outlineRaw = e.dataTransfer.getData(OUTLINE_DRAG_MIME);
      if (outlineRaw) {
        try {
          const payload = JSON.parse(outlineRaw) as ExternalOutlineDragPayload;
          const md = outlineNodesToMarkdown(payload.nodes ?? []).trim();
          if (md) {
            if (onDropOutlineMarkdown && (md.includes("\n") || !serializeEditorDom(rootRef.current!).trim())) {
              onDropOutlineMarkdown(md);
              return;
            }
            const firstLine = md.split("\n")[0]?.replace(/^\s*[-*•]\s*/, "").trim() || "아웃라인 불릿";
            insertChipAtRange(
              {
                id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                kind: "bullet",
                target: sourcePath,
                label: firstLine.slice(0, 26),
                detail: md,
              },
              dropRange,
            );
            return;
          }
        } catch {
          /* fall through */
        }
      }

      // 2) Vault file(s) -> inline chip(s) at drop position
      const d = dragManager.draggable;
      const dragPaths = d?.type === "file" ? [d.path] : d?.type === "files" ? d.paths : [];
      let vaultPaths = [...dragPaths];
      const vaultRaw = e.dataTransfer.getData(DRAG_MIME);
      if (vaultPaths.length === 0 && vaultRaw) {
        try {
          const parsed = JSON.parse(vaultRaw) as string[];
          if (Array.isArray(parsed)) vaultPaths = parsed;
        } catch {
          /* ignore */
        }
      }
      if (vaultPaths.length > 0) {
        vaultPaths.filter(Boolean).forEach((p, idx) => {
          const f = vault.getFileByPath(p);
          const name = f?.name ?? p.split("/").pop() ?? p;
          insertChipAtRange(
            {
              id: `ref-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
              kind: classifyRefKind(p, name),
              target: p,
              label: name,
            },
            idx === 0 ? dropRange : undefined,
          );
        });
        return;
      }

      // 3) External OS file(s) (images, PDFs, etc.) -> import to vault & insert inline chip
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        try {
          const created = await importAttachments(vault, Array.from(e.dataTransfer.files), {
            sourcePath,
            attachmentFolderPath: settings.get().attachmentFolderPath,
          });
          created.forEach((f, idx) => {
            insertChipAtRange(
              {
                id: `ref-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
                kind: classifyRefKind(f.path, f.name),
                target: f.path,
                label: f.name,
              },
              idx === 0 ? dropRange : undefined,
            );
          });
          return;
        } catch {
          /* ignore */
        }
      }

      // 4) Web URL -> inline link chip
      const uriRaw = e.dataTransfer.getData("text/uri-list")?.trim();
      const plain = e.dataTransfer.getData("text/plain")?.trim();
      const url =
        uriRaw && /^https?:\/\//i.test(uriRaw.split("\n")[0] ?? "")
          ? uriRaw.split("\n")[0].trim()
          : plain && /^https?:\/\/\S+$/i.test(plain)
            ? plain
            : null;
      if (url) {
        let label = url;
        try {
          const u = new URL(url);
          label = u.hostname.replace(/^www\./, "") + (u.pathname !== "/" ? u.pathname.slice(0, 20) : "");
        } catch {
          /* ignore */
        }
        insertChipAtRange(
          {
            id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            kind: "link",
            target: url,
            label,
          },
          dropRange,
        );
        return;
      }

      // 5) Plain text snippet -> insert as inline quote chip if long, or plain text
      if (plain) {
        if (plain.length >= 24 || plain.includes("\n")) {
          const first = plain.split("\n")[0]?.trim() || "인용";
          insertChipAtRange(
            {
              id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              kind: "quote",
              target: sourcePath,
              label: first.slice(0, 24),
              detail: plain,
            },
            dropRange,
          );
        } else {
          const el = rootRef.current;
          if (el) {
            el.focus();
            const r = dropRange ?? savedRangeRef.current;
            if (r && el.contains(r.commonAncestorContainer)) {
              r.deleteContents();
              r.insertNode(document.createTextNode(plain));
            } else {
              el.appendChild(document.createTextNode(plain));
            }
            emitCurrent();
          }
        }
      }
    };

    const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const xBtn = target.closest(".ip-chip-x");
      if (xBtn) {
        e.preventDefault();
        e.stopPropagation();
        const chipEl = xBtn.closest(".ip-chip");
        if (chipEl) {
          chipEl.remove();
          setHoverPreview(null);
          emitCurrent();
        }
        return;
      }

      const chipEl = target.closest<HTMLElement>(".ip-chip");
      if (chipEl?.dataset.refId) {
        e.preventDefault();
        e.stopPropagation();
        const ref = inlineRefs[chipEl.dataset.refId];
        if (ref) {
          openInlineRef(ref, sourcePath, onOpenLightbox);
        }
        return;
      }

      saveSelection();
    };

    const handleMouseOver = (e: React.MouseEvent<HTMLDivElement>) => {
      const chipEl = (e.target as HTMLElement | null)?.closest<HTMLElement>(".ip-chip");
      if (!chipEl?.dataset.refId) return;
      const ref = inlineRefs[chipEl.dataset.refId];
      if (!ref) return;
      const r = chipEl.getBoundingClientRect();
      setHoverPreview({
        ref,
        top: Math.max(12, Math.round(r.top - 8)),
        left: Math.max(12, Math.min(window.innerWidth - 230, Math.round(r.left))),
      });
    };

    const handleMouseOut = (e: React.MouseEvent<HTMLDivElement>) => {
      const chipEl = (e.target as HTMLElement | null)?.closest<HTMLElement>(".ip-chip");
      if (!chipEl) return;
      const next = e.relatedTarget as HTMLElement | null;
      if (next && chipEl.contains(next)) return;
      setHoverPreview(null);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (mentionState && filteredCandidates.length > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setMentionState((s) => (s ? { ...s, index: (s.index + 1) % filteredCandidates.length } : s));
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setMentionState((s) =>
            s ? { ...s, index: (s.index - 1 + filteredCandidates.length) % filteredCandidates.length } : s,
          );
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          const chosen = filteredCandidates[mentionState.index] ?? filteredCandidates[0];
          if (chosen) pickMentionCandidate(chosen);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          setMentionState(null);
          return;
        }
      }

      if (composingRef.current || e.nativeEvent.isComposing) return;

      // 2-step Ctrl/Cmd+A: if current bullet is empty or already fully selected, escalate to select all bullets
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && onSelectAllBullets) {
        const el = rootRef.current;
        const sel = window.getSelection();
        if (el) {
          const fullText = (el.textContent ?? "").trim();
          const selectedText = sel ? sel.toString().trim() : "";
          if (!fullText || (selectedText.length >= fullText.length && fullText.length > 0)) {
            e.preventDefault();
            sel?.removeAllRanges();
            onSelectAllBullets();
            return;
          }
        }
      }

      if (singleLine && e.key === "Enter" && !e.shiftKey && onEnter) {
        e.preventDefault();
        onEnter();
        return;
      }
      if (e.key === "Tab" && onTab) {
        e.preventDefault();
        onTab(e.shiftKey);
        return;
      }
      if (e.key === "Backspace" && onBackspaceEmpty) {
        const el = rootRef.current;
        if (el && serializeEditorDom(el).length === 0) {
          e.preventDefault();
          onBackspaceEmpty();
          return;
        }
      }
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && onArrowVertical) {
        e.preventDefault();
        onArrowVertical(e.key === "ArrowUp" ? "up" : "down");
        return;
      }
    };

    return (
      <>
        <div
          ref={rootRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          data-placeholder={placeholder ?? "@로 자료를 불러오거나 불릿·이미지·PDF를 글 사이에 끌어다 놓으세요..."}
          className={cx("ip-editor", compact && "is-compact", dragOver && "is-drag-over", className)}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
            saveSelection();
            emitCurrent();
            detectAtTrigger();
          }}
          onInput={() => {
            if (composingRef.current) return;
            saveSelection();
            emitCurrent();
            detectAtTrigger();
          }}
          onKeyUp={() => {
            if (!composingRef.current) saveSelection();
          }}
          onKeyDown={handleKeyDown}
          onFocus={() => onFocusEditor?.()}
          onClick={handleClick}
          onMouseOver={handleMouseOver}
          onMouseOut={handleMouseOut}
          onDragOver={(e) => {
            if (canAcceptDrop(e)) {
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              if (!dragOver) setDragOver(true);
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
          }}
          onDrop={(e) => void handleDrop(e)}
        />

        {mentionState &&
          createPortal(
            <div
              ref={mentionPopRef}
              className="ip-mention-pop"
              style={{ top: mentionState.top, left: mentionState.left }}
              onMouseDown={(e) => e.preventDefault()}
            >
              <div className="ip-mention-head">
                <span>{mentionState.trigger === "@" ? "@ 라이브러리 자료" : "/ 볼트 전체 파일"}</span>
                {mentionState.query && (
                  <span className="ip-mention-q">
                    {mentionState.trigger}
                    {mentionState.query}
                  </span>
                )}
              </div>
              <div className="ip-mention-list">
                {filteredCandidates.length === 0 ? (
                  <div className="ip-mention-empty">
                    {mentionState.trigger === "@"
                      ? "라이브러리에 일치하는 자료가 없습니다 (/ 로 볼트 전체 검색)"
                      : "볼트에 일치하는 파일이 없습니다"}
                  </div>
                ) : (
                  filteredCandidates.map((cand, i) => (
                    <button
                      key={`${cand.target}-${i}`}
                      type="button"
                      className={cx("ip-mention-opt", i === mentionState.index && "is-active")}
                      onClick={() => pickMentionCandidate(cand)}
                    >
                      <span className={`ip-chip-badge is-${cand.kind}`}>
                        {cand.kind === "pdf"
                          ? "PDF"
                          : cand.kind === "image"
                            ? "IMG"
                            : cand.kind === "outline"
                              ? "•"
                              : cand.kind === "link"
                                ? "↗"
                                : "M↓"}
                      </span>
                      <span className="ip-mention-label">{cand.label}</span>
                    </button>
                  ))
                )}
              </div>
            </div>,
            document.body,
          )}

        {hoverPreview &&
          createPortal(
            <div
              className="ip-hover-card"
              style={{ top: hoverPreview.top, left: hoverPreview.left }}
            >
              {hoverPreview.ref.kind === "image" ? (() => {
                const src = resolveImageSrc(hoverPreview.ref.target, sourcePath);
                return src ? (
                  <img src={src} alt={hoverPreview.ref.label} className="ip-hover-img" />
                ) : null;
              })() : hoverPreview.ref.kind === "pdf" && pdfCovers[hoverPreview.ref.target] ? (
                <img
                  src={pdfCovers[hoverPreview.ref.target]}
                  alt={hoverPreview.ref.label}
                  className="ip-hover-pdf"
                />
              ) : null}
              <div className="ip-hover-title">{hoverPreview.ref.label}</div>
              {hoverPreview.ref.detail && (
                <div className="ip-hover-detail">{hoverPreview.ref.detail}</div>
              )}
              <div className="ip-hover-hint">
                {hoverPreview.ref.kind === "image"
                  ? "클릭해 크게 보기"
                  : hoverPreview.ref.kind === "bullet" || hoverPreview.ref.kind === "quote"
                    ? "인라인 참조 내용"
                    : "클릭해 우측에서 열기"}
              </div>
            </div>,
            document.body,
          )}
      </>
    );
  },
);
