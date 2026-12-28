import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Plus } from "lucide-react";
import { importAttachments } from "@just-demo/editor";
import { OUTLINE_DRAG_MIME, outlineNodesToMarkdown, type ExternalOutlineDragPayload } from "@vibe/outliner/editor";
import { DRAG_MIME, cx, dragManager } from "@just-demo/ui";
import { settings, vault } from "../app/store";
import {
  InlinePromptEditor,
  classifyRefKind,
  type InlinePromptEditorHandle,
} from "./InlinePromptEditor";
import type { InlinePromptRef } from "./slot-memo-store";

interface OutlineBullet {
  id: string;
  depth: number;
  text: string;
  collapsed?: boolean;
  /** When true, bullet is toggled OFF (strikethrough, excluded from AI generation). Serialized as `- [x] `. */
  excluded?: boolean;
}

let bulletSeq = 1;
function nextBulletId(): string {
  return `ob-${Date.now().toString(36)}-${bulletSeq++}`;
}

function parseMemoToBullets(memo: string): OutlineBullet[] {
  if (!memo.trim()) {
    return [{ id: nextBulletId(), depth: 0, text: "" }];
  }
  const lines = memo.split("\n");
  const out: OutlineBullet[] = [];
  for (const raw of lines) {
    const indentMatch = raw.match(/^([ \t]*)/);
    const indentStr = indentMatch?.[1] ?? "";
    const spaces = indentStr.replace(/\t/g, "  ").length;
    const depth = Math.min(5, Math.floor(spaces / 2));
    const rawAfterIndent = raw.slice(indentStr.length);
    const excluded = /^[-*•]\s*\[[xX]\]\s*/.test(rawAfterIndent);
    const cleaned = rawAfterIndent.replace(/^[-*•]\s*(?:\[[ xX]\]\s*)?/, "");
    out.push({
      id: nextBulletId(),
      depth,
      text: cleaned,
      excluded,
    });
  }
  return out.length > 0 ? out : [{ id: nextBulletId(), depth: 0, text: "" }];
}

function serializeBulletsToMemo(items: OutlineBullet[]): string {
  return items
    .map((b) => `${"  ".repeat(Math.max(0, b.depth))}- ${b.excluded ? "[x] " : ""}${b.text}`)
    .join("\n");
}

/** Convert Obsidian `![[...]]`, `[[...]]`, and `[label](https://...)` inside outline markdown into live `@[label](ref:id)` inline chips */
function convertMarkdownLinksToInlineRefs(
  md: string,
  sourcePath: string,
  existingRefs: Record<string, InlinePromptRef>,
): { text: string; refs: Record<string, InlinePromptRef> } {
  const refs: Record<string, InlinePromptRef> = { ...existingRefs };
  let seq = 0;

  // 1) Wikilinks & embeds: ![[target|alias]] or [[target#sub|alias]]
  let out = md.replace(/!?\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]/g, (_m, rawTarget: string, alias?: string) => {
    const trimmed = rawTarget.trim();
    const resolved = vault.getFileByPath(trimmed) ?? vault.resolveLink(trimmed, sourcePath);
    const target = resolved?.path ?? trimmed;
    const label = (alias?.trim() || resolved?.name || trimmed.split("/").pop() || trimmed).replace(/[\]\(\)]/g, "");
    const kind = classifyRefKind(target, label);
    const id = `ref-${Date.now()}-${seq++}-${Math.random().toString(36).slice(2, 5)}`;
    refs[id] = { id, kind, target, label };
    return `@[${label}](ref:${id})`;
  });

  // 2) Markdown web links: [label](https://...)
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, rawLabel: string, url: string) => {
    const label = rawLabel.trim().replace(/[\]\(\)]/g, "") || url;
    const id = `ref-${Date.now()}-${seq++}-${Math.random().toString(36).slice(2, 5)}`;
    refs[id] = { id, kind: "link", target: url, label };
    return `@[${label}](ref:${id})`;
  });

  return { text: out, refs };
}

export interface InlineOutlinePromptHandle {
  insertRef: (ref: InlinePromptRef) => void;
  openMentionMenu: (trigger?: "@" | "/") => void;
  addBullet: () => void;
}

interface InlineOutlinePromptProps {
  value: string;
  inlineRefs: Record<string, InlinePromptRef>;
  sourcePath: string;
  compact?: boolean;
  placeholder?: string;
  className?: string;
  onChange: (nextValue: string, nextRefs: Record<string, InlinePromptRef>) => void;
  onOpenLightbox?: (src: string, name: string) => void;
}

export const InlineOutlinePrompt = forwardRef<InlineOutlinePromptHandle, InlineOutlinePromptProps>(
  function InlineOutlinePrompt(
    { value, inlineRefs, sourcePath, compact, placeholder, className, onChange, onOpenLightbox },
    fwdRef,
  ) {
    const [bullets, setBullets] = useState<OutlineBullet[]>(() => parseMemoToBullets(value));
    const [focusedId, setFocusedId] = useState<string | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const [dragOverCanvas, setDragOverCanvas] = useState(false);

    const lastEmittedRef = useRef<string>(value);
    const editorRefs = useRef<Map<string, InlinePromptEditorHandle | null>>(new Map());
    const pendingFocusRef = useRef<string | null>(null);
    const rootDivRef = useRef<HTMLDivElement>(null);
    const dragSelectAnchorRef = useRef<number | null>(null);
    const isMultiDraggingRef = useRef(false);

    // Sync from external value changes (e.g., edited in inline popover or another view)
    useEffect(() => {
      if (value === lastEmittedRef.current) return;
      lastEmittedRef.current = value;
      setBullets(parseMemoToBullets(value));
    }, [value]);

    // Apply deferred focus after inserting/deleting a bullet
    useEffect(() => {
      const targetId = pendingFocusRef.current;
      if (!targetId) return;
      pendingFocusRef.current = null;
      requestAnimationFrame(() => {
        editorRefs.current.get(targetId)?.focusEnd();
      });
    }, [bullets]);

    const commit = useCallback(
      (nextBullets: OutlineBullet[], nextRefs?: Record<string, InlinePromptRef>) => {
        const safe = nextBullets.length > 0 ? nextBullets : [{ id: nextBulletId(), depth: 0, text: "" }];
        setBullets(safe);
        const serialized = serializeBulletsToMemo(safe);
        lastEmittedRef.current = serialized;
        onChange(serialized, nextRefs ?? inlineRefs);
      },
      [inlineRefs, onChange],
    );

    // Global mouseup to end cross-bullet drag selection
    useEffect(() => {
      const onUp = () => {
        dragSelectAnchorRef.current = null;
        isMultiDraggingRef.current = false;
      };
      window.addEventListener("mouseup", onUp);
      return () => window.removeEventListener("mouseup", onUp);
    }, []);

    // Keyboard shortcuts when multiple bullets are selected (Backspace/Delete, Tab/Shift+Tab, Copy, Escape)
    useEffect(() => {
      if (selectedIds.size === 0) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          setSelectedIds(new Set());
          return;
        }
        if (e.key === "Backspace" || e.key === "Delete") {
          e.preventDefault();
          const remaining = bullets.filter((b) => !selectedIds.has(b.id));
          if (remaining.length === 0) {
            const freshId = nextBulletId();
            pendingFocusRef.current = freshId;
            setFocusedId(freshId);
            setSelectedIds(new Set());
            commit([{ id: freshId, depth: 0, text: "" }]);
          } else {
            const firstDeletedIdx = bullets.findIndex((b) => selectedIds.has(b.id));
            const focusTarget =
              remaining[Math.max(0, Math.min(remaining.length - 1, firstDeletedIdx - 1))] ?? remaining[0];
            pendingFocusRef.current = focusTarget.id;
            setFocusedId(focusTarget.id);
            setSelectedIds(new Set());
            commit(remaining);
          }
          return;
        }
        if (e.key === "Tab") {
          e.preventDefault();
          const delta = e.shiftKey ? -1 : 1;
          const updated = bullets.map((b) =>
            selectedIds.has(b.id)
              ? { ...b, depth: Math.max(0, Math.min(5, b.depth + delta)) }
              : b,
          );
          commit(updated);
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
          const picked = bullets.filter((b) => selectedIds.has(b.id));
          if (picked.length > 0) {
            e.preventDefault();
            void navigator.clipboard?.writeText(serializeBulletsToMemo(picked)).catch(() => {});
          }
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
          e.preventDefault();
          setSelectedIds(new Set(bullets.map((b) => b.id)));
        }
      };
      const onDownOutside = (e: MouseEvent) => {
        const t = e.target as HTMLElement | null;
        if (!t || !rootDivRef.current?.contains(t)) {
          setSelectedIds(new Set());
        }
      };
      window.addEventListener("keydown", onKey);
      document.addEventListener("mousedown", onDownOutside);
      return () => {
        window.removeEventListener("keydown", onKey);
        document.removeEventListener("mousedown", onDownOutside);
      };
    }, [selectedIds, bullets, commit]);

    // Compute visible rows + parent flags (for collapse/expand)
    const visibleRows = useMemo(() => {
      const result: Array<{ item: OutlineBullet; index: number; hasChildren: boolean }> = [];
      let hiddenBelowDepth: number | null = null;
      for (let i = 0; i < bullets.length; i++) {
        const item = bullets[i];
        if (hiddenBelowDepth !== null) {
          if (item.depth > hiddenBelowDepth) continue;
          hiddenBelowDepth = null;
        }
        const next = bullets[i + 1];
        const hasChildren = Boolean(next && next.depth > item.depth);
        result.push({ item, index: i, hasChildren });
        if (hasChildren && item.collapsed) {
          hiddenBelowDepth = item.depth;
        }
      }
      return result;
    }, [bullets]);

    const getTargetBulletId = useCallback((): string => {
      if (focusedId && bullets.some((b) => b.id === focusedId)) return focusedId;
      return bullets[bullets.length - 1]?.id ?? "";
    }, [focusedId, bullets]);

    useImperativeHandle(
      fwdRef,
      () => ({
        insertRef: (ref: InlinePromptRef) => {
          const id = getTargetBulletId();
          const handle = editorRefs.current.get(id);
          if (handle) {
            handle.insertRef(ref);
          } else {
            const newId = nextBulletId();
            const next = [
              ...bullets,
              { id: newId, depth: 0, text: `@[${ref.label}](ref:${ref.id}) ` },
            ];
            commit(next, { ...inlineRefs, [ref.id]: ref });
          }
        },
        openMentionMenu: (trigger?: "@" | "/") => {
          const id = getTargetBulletId();
          editorRefs.current.get(id)?.openMentionMenu(trigger);
        },
        addBullet: () => {
          const newId = nextBulletId();
          pendingFocusRef.current = newId;
          setFocusedId(newId);
          commit([...bullets, { id: newId, depth: 0, text: "" }]);
        },
      }),
      [bullets, commit, getTargetBulletId, inlineRefs],
    );

    const handleEnterAt = (index: number) => {
      const cur = bullets[index];
      if (!cur) return;
      const next = bullets[index + 1];
      const hasExpandedChildren = Boolean(next && next.depth > cur.depth && !cur.collapsed);
      const newDepth = hasExpandedChildren ? cur.depth + 1 : cur.depth;
      const newId = nextBulletId();
      const updated = [
        ...bullets.slice(0, index + 1),
        { id: newId, depth: newDepth, text: "" },
        ...bullets.slice(index + 1),
      ];
      pendingFocusRef.current = newId;
      setFocusedId(newId);
      commit(updated);
    };

    const handleTabAt = (index: number, shift: boolean) => {
      const cur = bullets[index];
      if (!cur) return;
      let nextDepth = cur.depth;
      if (shift) {
        nextDepth = Math.max(0, cur.depth - 1);
      } else {
        const prev = bullets[index - 1];
        const maxAllowed = prev ? Math.min(5, prev.depth + 1) : 0;
        nextDepth = Math.min(maxAllowed, cur.depth + 1);
      }
      if (nextDepth === cur.depth) return;
      const updated = bullets.map((b, i) => (i === index ? { ...b, depth: nextDepth } : b));
      commit(updated);
    };

    const handleBackspaceEmptyAt = (index: number) => {
      if (bullets.length <= 1) return;
      const prev = bullets[index - 1] ?? bullets[index + 1];
      const updated = bullets.filter((_, i) => i !== index);
      if (prev) {
        pendingFocusRef.current = prev.id;
        setFocusedId(prev.id);
      }
      commit(updated);
    };

    const handleArrowAt = (visibleIdx: number, dir: "up" | "down") => {
      const target = visibleRows[dir === "up" ? visibleIdx - 1 : visibleIdx + 1];
      if (!target) return;
      setFocusedId(target.item.id);
      editorRefs.current.get(target.item.id)?.focusEnd();
    };

    const handleDropOutlineAt = (index: number, md: string) => {
      const baseDepth = bullets[index]?.depth ?? 0;
      const { text: converted, refs: nextRefs } = convertMarkdownLinksToInlineRefs(md, sourcePath, inlineRefs);
      const parsed = parseMemoToBullets(converted).map((b) => ({
        ...b,
        depth: Math.min(5, baseDepth + b.depth),
      }));
      const curEmpty = !bullets[index]?.text.trim();
      const updated = curEmpty
        ? [...bullets.slice(0, index), ...parsed, ...bullets.slice(index + 1)]
        : [...bullets.slice(0, index + 1), ...parsed, ...bullets.slice(index + 1)];
      commit(updated, nextRefs);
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
        types.includes("text/uri-list")
      );
    };

    const handleCanvasDrop = async (e: React.DragEvent) => {
      if (!canAcceptDrop(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setDragOverCanvas(false);

      // 1) Outline drag -> append real nested bullets (auto-converting [[links]] & ![[embeds]] into live inline chips)
      const outlineRaw = e.dataTransfer.getData(OUTLINE_DRAG_MIME);
      if (outlineRaw) {
        try {
          const payload = JSON.parse(outlineRaw) as ExternalOutlineDragPayload;
          const md = outlineNodesToMarkdown(payload.nodes ?? []).trim();
          if (md) {
            const { text: converted, refs: nextRefs } = convertMarkdownLinksToInlineRefs(md, sourcePath, inlineRefs);
            const parsed = parseMemoToBullets(converted);
            const hasOnlyEmpty = bullets.length === 1 && !bullets[0].text.trim();
            commit(hasOnlyEmpty ? parsed : [...bullets, ...parsed], nextRefs);
            return;
          }
        } catch {
          /* fall through */
        }
      }

      // 2) Vault files -> append bullet with inline chips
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
        const addedRefs: Record<string, InlinePromptRef> = { ...inlineRefs };
        const addedBullets: OutlineBullet[] = vaultPaths.filter(Boolean).map((p, idx) => {
          const f = vault.getFileByPath(p);
          const name = f?.name ?? p.split("/").pop() ?? p;
          const id = `ref-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
          addedRefs[id] = { id, kind: classifyRefKind(p, name), target: p, label: name };
          return { id: nextBulletId(), depth: 0, text: `@[${name}](ref:${id}) ` };
        });
        const hasOnlyEmpty = bullets.length === 1 && !bullets[0].text.trim();
        commit(hasOnlyEmpty ? addedBullets : [...bullets, ...addedBullets], addedRefs);
        return;
      }

      // 3) OS files
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        try {
          const created = await importAttachments(vault, Array.from(e.dataTransfer.files), {
            sourcePath,
            attachmentFolderPath: settings.get().attachmentFolderPath,
          });
          const addedRefs: Record<string, InlinePromptRef> = { ...inlineRefs };
          const addedBullets: OutlineBullet[] = created.map((f, idx) => {
            const id = `ref-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
            addedRefs[id] = {
              id,
              kind: classifyRefKind(f.path, f.name),
              target: f.path,
              label: f.name,
            };
            return { id: nextBulletId(), depth: 0, text: `@[${f.name}](ref:${id}) ` };
          });
          const hasOnlyEmpty = bullets.length === 1 && !bullets[0].text.trim();
          commit(hasOnlyEmpty ? addedBullets : [...bullets, ...addedBullets], addedRefs);
          return;
        } catch {
          /* ignore */
        }
      }

      // 4) Web URL
      const uriRaw = e.dataTransfer.getData("text/uri-list")?.trim();
      const url = uriRaw && /^https?:\/\//i.test(uriRaw.split("\n")[0] ?? "") ? uriRaw.split("\n")[0].trim() : null;
      if (url) {
        let label = url;
        try {
          const u = new URL(url);
          label = u.hostname.replace(/^www\./, "") + (u.pathname !== "/" ? u.pathname.slice(0, 20) : "");
        } catch {
          /* ignore */
        }
        const id = `ref-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const addedRefs = { ...inlineRefs, [id]: { id, kind: "link" as const, target: url, label } };
        const hasOnlyEmpty = bullets.length === 1 && !bullets[0].text.trim();
        const nb = { id: nextBulletId(), depth: 0, text: `@[${label}](ref:${id}) ` };
        commit(hasOnlyEmpty ? [nb] : [...bullets, nb], addedRefs);
      }
    };

    return (
      <div
        ref={rootDivRef}
        className={cx("io-root", compact && "is-compact", dragOverCanvas && "is-drag-over", className)}
        onDragOver={(e) => {
          if (canAcceptDrop(e)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            if (!dragOverCanvas) setDragOverCanvas(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverCanvas(false);
        }}
        onDrop={(e) => void handleCanvasDrop(e)}
      >
        {visibleRows.map(({ item, index, hasChildren }, visIdx) => {
          const isSelected = selectedIds.has(item.id);
          return (
          <div
            key={item.id}
            className={cx(
              "io-row",
              focusedId === item.id && "is-focused",
              isSelected && "is-selected",
              item.excluded && "is-excluded",
            )}
            style={{ paddingLeft: `${item.depth * 18}px` }}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              if (e.shiftKey && dragSelectAnchorRef.current !== null) {
                e.preventDefault();
                const lo = Math.min(dragSelectAnchorRef.current, visIdx);
                const hi = Math.max(dragSelectAnchorRef.current, visIdx);
                setSelectedIds(new Set(visibleRows.slice(lo, hi + 1).map((r) => r.item.id)));
                return;
              }
              dragSelectAnchorRef.current = visIdx;
              isMultiDraggingRef.current = false;
              if (selectedIds.size > 0) setSelectedIds(new Set());
            }}
            onMouseEnter={(e) => {
              if (e.buttons !== 1 || dragSelectAnchorRef.current === null) return;
              const anchor = dragSelectAnchorRef.current;
              if (anchor === visIdx && !isMultiDraggingRef.current) return;
              isMultiDraggingRef.current = true;
              window.getSelection()?.removeAllRanges();
              const lo = Math.min(anchor, visIdx);
              const hi = Math.max(anchor, visIdx);
              setSelectedIds(new Set(visibleRows.slice(lo, hi + 1).map((r) => r.item.id)));
            }}
          >
            {Array.from({ length: item.depth }).map((_, lvl) => (
              <span
                key={lvl}
                className="io-guide"
                style={{ left: `${lvl * 18 + 8}px` }}
                aria-hidden="true"
              />
            ))}
            <button
              type="button"
              className={cx(
                "io-dot-btn",
                hasChildren && "is-parent",
                hasChildren && item.collapsed && "is-collapsed",
                item.excluded && "is-excluded",
              )}
              title={
                item.text.trim()
                  ? item.excluded
                    ? "꺼짐 (제외됨) — 클릭해서 다시 포함"
                    : "켜짐 (근거에 포함) — 클릭해서 제외 (취소선)"
                  : "항목"
              }
              aria-pressed={!item.excluded}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (!item.text.trim()) {
                  setFocusedId(item.id);
                  editorRefs.current.get(item.id)?.focusEnd();
                  return;
                }
                const updated = bullets.map((b, i) => (i === index ? { ...b, excluded: !b.excluded } : b));
                commit(updated);
              }}
            >
              <span className="io-dot" />
            </button>
            <InlinePromptEditor
              ref={(h) => {
                editorRefs.current.set(item.id, h);
              }}
              singleLine
              compact={compact}
              className="io-line-editor"
              value={item.text}
              inlineRefs={inlineRefs}
              sourcePath={sourcePath}
              placeholder={
                placeholder ?? "@ 라이브러리 · / 볼트 파일 검색 · Enter 새 불릿"
              }
              onFocusEditor={() => setFocusedId(item.id)}
              onChange={(nextText, nextRefs) => {
                const updated = bullets.map((b, i) => (i === index ? { ...b, text: nextText } : b));
                commit(updated, nextRefs);
              }}
              onEnter={() => handleEnterAt(index)}
              onTab={(shift) => handleTabAt(index, shift)}
              onBackspaceEmpty={() => handleBackspaceEmptyAt(index)}
              onArrowVertical={(dir) => handleArrowAt(visIdx, dir)}
              onSelectAllBullets={() => setSelectedIds(new Set(bullets.map((b) => b.id)))}
              onDropOutlineMarkdown={(md) => handleDropOutlineAt(index, md)}
              onOpenLightbox={onOpenLightbox}
            />
          </div>
          );
        })}

        {!compact && (
          <button
            type="button"
            className="io-add-row"
            onClick={() => {
              const newId = nextBulletId();
              pendingFocusRef.current = newId;
              setFocusedId(newId);
              commit([...bullets, { id: newId, depth: 0, text: "" }]);
            }}
          >
            <Plus size={12} />
            <span>항목 추가</span>
          </button>
        )}
      </div>
    );
  },
);
