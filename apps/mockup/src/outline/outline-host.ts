/**
 * What the outliner asks of its host — the mockup's version of the plugin's obsidianHost.ts and
 * obsidianFiles.ts (VibePatchNote apps/outliner-obsidian/src/host/).
 */
import { findNode, generateNodeId, isWebTarget, type OutlineNode } from "@vibe/outliner/core";
import { outlineNodesToMarkdown, type DroppedItem, type OutlineFileHost, type OutlineHost } from "@vibe/outliner/editor";
import { renderMarkdown, embedFor, importAttachments, mountEmbeds, renderPdfCover, searchForEmbed } from "@just-demo/editor";
import { dragManager, notice, openConfirm, openSuggest } from "@just-demo/ui";
import { dirname, type TFile } from "@just-demo/vault";
import { openWebBeside } from "../jenni/store";
import { layout, openFile, openLinkText, openSearch, settings, vault } from "../app/store";
import { addChatContextChip, jenniUi } from "../jenni/store";
import {
  HARVEST_CLIP_MIME,
  clearActiveHarvestDrag,
  getDocLibraryItems,
  migrateOutlineLibraryToDoc,
  setActiveHarvestDrag,
} from "../jenni/doc-library-store";
import { captureHighlightAndOpenPopover } from "../jenni/ReadwiseHighlightPopover";
import { openNewCommentPopover } from "../jenni/comments-store";
import { buildSlotDraft } from "../jenni/SlotMemoOverlay";
import { slotMemoStore, stripInlineRefTokens } from "../jenni/slot-memo-store";
import { buildNodeLink, createSiblingFile } from "./outline-document";
import { attachWikilinkSuggest } from "./outline-suggest";
import {
  getOutlineGhost,
  getOutlineGhostVersion,
  renderOutlineGhostForNode,
  showOutlineGhostForPath,
  subscribeOutlineGhost,
} from "./outline-ghost";
import {
  detachMirrorInTree,
  getMirrorCount,
  insertNodesIntoTree,
  promptExternalOutlineDrop,
  showMirrorLocations,
  subscribeMirrors,
} from "./mirror-registry";
import { promptExtractBulletsToFile } from "./extract-bullet";
import { promptExtractToTemplate, promptInsertTemplateIntoOutline } from "./template-extract";

export interface MockupHostOptions {
  /** The outline file being edited (a tab can change files, so it is asked each time). */
  getFile: () => TFile | null;
  getPortalRoot: () => HTMLElement;
  /** Optional tree accessor/writer for cross-outline drops & Detach Mirror. */
  getRoots?: () => OutlineNode[];
  onCommitRoots?: (roots: OutlineNode[]) => void;
}

const DOC_EXTENSIONS = ["md", "outline", "canvas", "base"];

/** Collect top-most selected nodes in tree order, skipping descendants whose ancestor is also selected. */
function collectTopSelectedNodes(roots: OutlineNode[], selectedIds: string[]): OutlineNode[] {
  const idSet = new Set(selectedIds);
  const out: OutlineNode[] = [];
  const walk = (list: OutlineNode[]) => {
    for (const n of list) {
      if (idSet.has(n.id)) {
        out.push(n);
        continue;
      }
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(roots);
  return out;
}

function addOutlineNodesToAiChat(roots: OutlineNode[], ids: string[], srcPath: string) {
  const picked = collectTopSelectedNodes(roots, ids);
  if (picked.length === 0) return;
  const firstTitle = (picked[0].text || "빈 불릿").trim();
  const shortFirst = firstTitle.length > 22 ? firstTitle.slice(0, 20) + "…" : firstTitle;
  const totalSelected = ids.length;
  const label =
    totalSelected > 1 ? `${shortFirst} 외 ${totalSelected - 1}개` : shortFirst;

  addChatContextChip({
    kind: "bullet",
    label,
    path: srcPath || undefined,
    detail: outlineNodesToMarkdown(picked),
    nodeIds: ids,
  });
  notice(
    totalSelected > 1
      ? `아웃라인 ${totalSelected}개 항목을 AI 채팅에 추가했습니다.`
      : "불릿을 AI 채팅 컨텍스트에 추가했습니다.",
  );
}

function openOutlineAiEditPopover(
  p: string,
  nodeId: string,
  text: string,
  anchorEl?: HTMLElement | null,
) {
  const rowEl =
    anchorEl ??
    (nodeId ? document.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(nodeId)}"]`) : null);
  const r = rowEl?.getBoundingClientRect();
  const rect = r
    ? {
        top: Math.round(r.bottom + 10),
        left: Math.round(Math.max(16, r.left)),
        width: Math.max(480, Math.min(680, Math.round(r.width || 560))),
      }
    : { top: 240, left: 320, width: 560 };
  window.dispatchEvent(
    new CustomEvent("jenni:open-ghost-refine", {
      detail: {
        rect: {
          ...rect,
          outlineTarget: {
            path: p,
            nodeId,
            text,
          },
        },
      },
    }),
  );
}

function toggleInlineTableForIds(
  roots: OutlineNode[],
  effectiveIds: string[],
  onCommitRoots: (next: OutlineNode[]) => void,
) {
  const picked = collectTopSelectedNodes(roots, effectiveIds);
  if (picked.length === 0) return;

  // Case 1: Single bullet selected -> toggle `viewMode: 'table' | 'bullets'` directly on it
  if (picked.length === 1) {
    const target = picked[0];
    if (target.viewMode === "table") {
      const update = (list: OutlineNode[]): OutlineNode[] =>
        list.map((n) =>
          n.id === target.id
            ? { ...n, viewMode: "bullets" as const }
            : n.children.length > 0
              ? { ...n, children: update(n.children) }
              : n,
        );
      onCommitRoots(update(roots));
      notice("일반 불릿 아웃라인으로 전환했습니다.");
      return;
    }
    if (target.children.length > 0) {
      const update = (list: OutlineNode[]): OutlineNode[] =>
        list.map((n) =>
          n.id === target.id
            ? { ...n, viewMode: "table" as const, isFolded: false }
            : n.children.length > 0
              ? { ...n, children: update(n.children) }
              : n,
        );
      onCommitRoots(update(roots));
      notice("인라인 테이블 뷰(Dataview)로 전환했습니다.");
      return;
    }
  }

  // Case 2: Multiple bullets selected (or leaf bullet) -> group under an inline Table parent right in place
  const pickedIdSet = new Set(picked.map((n) => n.id));
  const now = Date.now();
  const groupTitle =
    picked.length > 1
      ? `${(picked[0].text || "항목").trim().slice(0, 20)} 외 ${picked.length - 1}개 테이블`
      : `${(picked[0].text || "항목").trim().slice(0, 24)} 테이블`;
  const tableParent: OutlineNode = {
    id: generateNodeId(),
    text: groupTitle,
    viewMode: "table",
    isFolded: false,
    children: picked,
    createdAt: now,
    updatedAt: now,
  };
  let inserted = false;
  const wrapInPlace = (list: OutlineNode[]): OutlineNode[] => {
    const out: OutlineNode[] = [];
    for (const n of list) {
      if (pickedIdSet.has(n.id)) {
        if (!inserted) {
          inserted = true;
          out.push(tableParent);
        }
        continue;
      }
      out.push(n.children.length > 0 ? { ...n, children: wrapInPlace(n.children) } : n);
    }
    return out;
  };
  onCommitRoots(wrapInPlace(roots));
  notice(`선택한 ${picked.length}개 불릿을 인라인 테이블 뷰(Dataview)로 묶었습니다.`);
}

export function createMockupHost({ getFile, getPortalRoot, getRoots, onCommitRoots }: MockupHostOptions): OutlineHost {
  const sourcePath = () => getFile()?.path ?? "";
  return {
    confirm: async (message) => (await openConfirm({ title: "확인", message, confirmText: "확인", warning: true })).ok,
    copyNodeLink: async (nodeId) => {
      await navigator.clipboard?.writeText(buildNodeLink(vault, sourcePath(), nodeId)).catch(() => {});
      notice("불릿 주소를 복사했습니다.");
    },
    exportText: (fileName, text) => void createSiblingFile(vault, getFile(), fileName, text),
    getPortalRoot,
    openLink: (link) => {
      // #tag opens search, like the plugin's searchTag.
      if (link.startsWith("#") && !link.includes("[[")) {
        openSearch(`tag:${link}`);
        return;
      }
      openLinkText(link, sourcePath(), false);
    },
    renderMarkdown: (markdown, el) => {
      const src = sourcePath();
      el.innerHTML = renderMarkdown(markdown, {
        isResolved: (t) => !!vault.resolveLink(t, src),
        getEmbed: (t) => {
          const f = vault.resolveLink(t, src);
          return f ? embedFor(vault, f, ["outline"]) : null;
        },
        search: (q) => searchForEmbed(vault, q),
      }, { frontmatter: false });
      // The outliner reads a tag's href for its search ("#tag"), as Obsidian renders it.
      el.querySelectorAll<HTMLAnchorElement>("a.tag[data-tag]").forEach((a) => a.setAttribute("href", `#${a.dataset.tag}`));
      // Render inline citations (`[1]`, `[1..36]`, `(Author, 2026)`, `(문서명, p.1)`) as NotebookLM-style circular chips with 5-per-page pagination (`1 2 3 4 5 ›`)
      const citRe = /\[\d+(?:\s*(?:\.\.|[-–,])\s*\d+)*\]|\([^()]{2,60}?(?:,\s*\d{4}(?:\s*,\s*p\.?\s*\d+)?|(?:,|·)\s*p\.?\s*\d+)\)/g;
      const libItems = src ? getDocLibraryItems(src) : [];
      const parseNumbers = (rawCit: string): number[] => {
        const bracket = rawCit.match(/^\[([\d\s.,\-–]+)\]$/);
        if (bracket) {
          const nums: number[] = [];
          const seen = new Set<number>();
          for (const part of bracket[1].split(",")) {
            const p = part.trim();
            const range = p.match(/^(\d+)\s*(?:\.\.|[-–])\s*(\d+)$/);
            if (range) {
              const start = Math.max(1, Number(range[1]));
              const end = Math.min(Math.max(start, Number(range[2])), start + 99);
              for (let n = start; n <= end; n++) {
                if (!seen.has(n)) {
                  seen.add(n);
                  nums.push(n);
                }
              }
            } else if (/^\d+$/.test(p)) {
              const n = Number(p);
              if (n >= 1 && !seen.has(n)) {
                seen.add(n);
                nums.push(n);
              }
            }
          }
          return nums.length > 0 ? nums : [1];
        }
        const inner = rawCit.replace(/^\(|\)$/g, "").trim();
        const head = inner.split(/[,·]/)[0]?.trim().toLowerCase() || "";
        const idx = libItems.findIndex(
          (it) =>
            it.title.toLowerCase().includes(head) ||
            (it.path && it.path.toLowerCase().includes(head)) ||
            (it.sourceRef && it.sourceRef.toLowerCase().includes(head)),
        );
        return [idx >= 0 ? idx + 1 : 1];
      };

      const buildOutlineChipGroup = (rawCit: string): HTMLSpanElement => {
        const numbers = parseNumbers(rawCit);
        const wrap = el.ownerDocument.createElement("span");
        wrap.className = "ol-nlm-cite-group";
        wrap.dataset.citation = rawCit;
        const pageSize = 5;
        let page = 0;
        const totalPages = Math.max(1, Math.ceil(numbers.length / pageSize));

        const render = () => {
          wrap.innerHTML = "";
          const start = page * pageSize;
          const slice = numbers.slice(start, start + pageSize);
          if (totalPages > 1 && page > 0) {
            const prev = el.ownerDocument.createElement("button");
            prev.type = "button";
            prev.className = "ol-nlm-cite-chip is-nav";
            prev.textContent = "‹";
            prev.title = "이전 출처 목록";
            prev.addEventListener("mousedown", (e) => {
              e.preventDefault();
              e.stopPropagation();
            });
            prev.addEventListener("click", (e) => {
              e.preventDefault();
              e.stopPropagation();
              page = Math.max(0, page - 1);
              render();
            });
            wrap.appendChild(prev);
          }
          for (const num of slice) {
            const chip = el.ownerDocument.createElement("button");
            chip.type = "button";
            chip.className = "ol-nlm-cite-chip";
            chip.dataset.citation = rawCit;
            chip.dataset.sourceIndex = String(num);
            chip.textContent = String(num);
            chip.draggable = true;
            chip.addEventListener("dragstart", (e) => {
              e.stopPropagation();
              if (!e.dataTransfer) return;
              const libItems = getDocLibraryItems(sourcePath());
              const matched = libItems[num - 1];
              const title = matched?.title || `출처 [${num}]`;
              const payload = {
                kind: "highlight" as const,
                title,
                excerpt: matched?.excerpt || `각주 [${num}] (${title})`,
                insertText: `[${num}]`,
                path: matched?.path,
                url: matched?.url,
                sourceRef: `출처 [${num}]`,
              };
              setActiveHarvestDrag(payload);
              e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
              e.dataTransfer.setData("text/plain", title);
              e.dataTransfer.effectAllowed = "copy";
            });
            chip.addEventListener("dragend", () => clearActiveHarvestDrag());
            chip.addEventListener("mouseenter", () => {
              window.dispatchEvent(
                new CustomEvent("jenni:editor-citation-hover-enter", {
                  detail: { label: rawCit, sourceIndex: num, el: chip },
                }),
              );
            });
            chip.addEventListener("mouseleave", () => {
              window.dispatchEvent(new CustomEvent("jenni:editor-citation-hover-leave"));
            });
            chip.addEventListener("mousedown", (e) => {
              e.preventDefault();
              e.stopPropagation();
            });
            wrap.appendChild(chip);
          }
          if (totalPages > 1 && page < totalPages - 1) {
            const next = el.ownerDocument.createElement("button");
            next.type = "button";
            next.className = "ol-nlm-cite-chip is-nav";
            next.textContent = "›";
            next.title = `다음 출처 (${start + pageSize + 1}~${numbers[numbers.length - 1]})`;
            next.addEventListener("mousedown", (e) => {
              e.preventDefault();
              e.stopPropagation();
            });
            next.addEventListener("click", (e) => {
              e.preventDefault();
              e.stopPropagation();
              page = Math.min(totalPages - 1, page + 1);
              render();
            });
            wrap.appendChild(next);
          }
        };
        render();
        return wrap;
      };

      const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const textNodes: Text[] = [];
      let cur: Node | null;
      while ((cur = walker.nextNode())) {
        if (cur.parentElement?.closest("a, code, pre, .ol-inline-citation, .ol-nlm-cite-group")) continue;
        if (citRe.test(cur.textContent ?? "")) textNodes.push(cur as Text);
        citRe.lastIndex = 0;
      }
      for (const tn of textNodes) {
        const raw = tn.textContent ?? "";
        citRe.lastIndex = 0;
        const frag = el.ownerDocument.createDocumentFragment();
        let last = 0;
        let m: RegExpExecArray | null;
        while ((m = citRe.exec(raw)) !== null) {
          if (m.index > last) frag.appendChild(el.ownerDocument.createTextNode(raw.slice(last, m.index)));
          frag.appendChild(buildOutlineChipGroup(m[0]));
          last = m.index + m[0].length;
        }
        if (last < raw.length) frag.appendChild(el.ownerDocument.createTextNode(raw.slice(last)));
        tn.replaceWith(frag);
      }
      mountEmbeds(el, {});
    },
    hoverLink: (_event, targetEl, linktext) => {
      // The app's Page preview picks this up (Ctrl/Cmd + hover, like other editing views).
      targetEl.dataset.hoverLink = linktext;
      targetEl.dataset.hoverSource = sourcePath();
    },
    attachSuggest: (inputEl, onSelect) => attachWikilinkSuggest(inputEl, onSelect),
    getSourcePath: () => sourcePath(),
    mirrorCount: (nodeId) => getMirrorCount(nodeId),
    subscribeMirrors: (listener) => subscribeMirrors(listener),
    showMirrors: (nodeId) => showMirrorLocations(nodeId),
    renderInlineGhost: ({ id, text }) => renderOutlineGhostForNode(sourcePath(), id, text),
    isInlineDiff: (nodeId) => {
      const g = getOutlineGhost(sourcePath());
      return Boolean(g && g.nodeId === nodeId && g.mode === "diff");
    },
    getInlineGhostVersion: () => getOutlineGhostVersion(),
    subscribeInlineGhost: (listener) => subscribeOutlineGhost(listener),
    nodeMenuItems: (nodeId, targetIds) => {
      const items: Array<{ label: string; hint?: string; run: () => void }> = [];
      if (getRoots) {
        const node = findNode(getRoots(), nodeId);
        if (node) {
          const effectiveIds = targetIds && targetIds.length > 0 ? targetIds : [nodeId];
          items.push({
            label: "AI 편집",
            run: () => {
              const p = sourcePath() || layout.getActiveTab()?.view.path || "";
              const orig = (node.text || "").trim();
              openOutlineAiEditPopover(p, nodeId, orig);
            },
          });
          items.push({
            label: "포스트잇",
            hint: "Alt+\\",
            run: () => {
              window.dispatchEvent(
                new CustomEvent("jenni:outline-open-context", {
                  detail: {
                    path: sourcePath() || layout.getActiveTab()?.view.path || "",
                    nodeId,
                  },
                }),
              );
            },
          });
          items.push({
            label: "코멘트 남기기",
            hint: "Ctrl+Shift+M",
            run: () => {
              const rowEl = document.querySelector<HTMLElement>(`[data-node-id="${nodeId}"]`);
              const r = rowEl?.getBoundingClientRect();
              openNewCommentPopover({
                pagePath: sourcePath() || layout.getActiveTab()?.view.path || "",
                targetKind: "node",
                nodeId,
                quote: (node.text || "빈 불릿").trim(),
                rect: r
                  ? { top: r.top, left: r.left, right: r.right, bottom: r.bottom }
                  : { top: 180, left: 420, right: 500, bottom: 204 },
              });
            },
          });
          items.push({
            label:
              effectiveIds.length > 1
                ? `채팅에서 인용 (${effectiveIds.length}개)`
                : "채팅에서 인용",
            hint: "Ctrl+L",
            run: () => {
              addOutlineNodesToAiChat(getRoots(), effectiveIds, sourcePath());
            },
          });
          items.push({
            label:
              effectiveIds.length > 1
                ? `하이라이트 (${effectiveIds.length}개)`
                : "하이라이트",
            hint: "H",
            run: () => {
              const p = sourcePath() || layout.getActiveTab()?.view.path || "";
              const picked = collectTopSelectedNodes(getRoots(), effectiveIds);
              const excerpt =
                picked.length > 0
                  ? outlineNodesToMarkdown(picked)
                  : (node.text || "빈 불릿").trim();
              const title = ((picked[0]?.text || node.text || "아웃라인 발췌").trim()).slice(0, 48);
              const candidates = Array.from(
                document.querySelectorAll<HTMLElement>(`[data-node-id="${CSS.escape(nodeId)}"]`),
              );
              const visibleRow = candidates.find((el) => {
                const rect = el.getBoundingClientRect();
                return rect.width > 0 && rect.height > 0;
              });
              const r = visibleRow?.getBoundingClientRect();
              captureHighlightAndOpenPopover({
                pdfPath: p || "아웃라인.outline",
                page: 1,
                mediaKind: "doc",
                title,
                excerpt,
                anchorRect: r
                  ? { top: r.top, left: r.left, bottom: r.bottom, right: r.right, width: r.width, height: r.height }
                  : null,
              });
            },
          });
          if (onCommitRoots && !sourcePath().endsWith(".md") && (node.children.length > 0 || effectiveIds.length > 1 || node.viewMode === "table")) {
            items.push({
              label:
                node.viewMode === "table" && effectiveIds.length === 1
                  ? "불릿 뷰로 전환"
                  : effectiveIds.length > 1
                    ? `테이블 뷰로 보기 (${effectiveIds.length}개)`
                    : "테이블 뷰로 보기 (Dataview)",
              run: () => {
                toggleInlineTableForIds(getRoots(), effectiveIds, onCommitRoots);
              },
            });
          }
          items.push({
            label:
              effectiveIds.length > 1
                ? `전용 파일로 빼기 (${effectiveIds.length}개)…`
                : "전용 파일로 빼기…",
            run: () => {
              promptExtractBulletsToFile({
                sourceFile: getFile(),
                roots: getRoots(),
                selectedIds: effectiveIds,
                onCommitSourceRoots: onCommitRoots,
              });
            },
          });
          items.push({
            label:
              effectiveIds.length > 1
                ? `템플릿으로 빼기 (${effectiveIds.length}개)…`
                : "템플릿으로 빼기…",
            run: () => {
              promptExtractToTemplate({
                sourceFile: getFile(),
                roots: getRoots(),
                selectedIds: effectiveIds,
              });
            },
          });
          if (onCommitRoots && !sourcePath().endsWith(".md")) {
            items.push({
              label: "템플릿 불러오기…",
              run: () => {
                promptInsertTemplateIntoOutline({
                  roots: getRoots(),
                  targetNodeId: nodeId,
                  onCommitRoots,
                });
              },
            });
          }
          items.push({
            label: "검토",
            run: () => {
              settings.set({ rightOpen: true });
              jenniUi.set({ rightPanelMode: "review" });
            },
          });
        }
      }
      if (getRoots && onCommitRoots && getMirrorCount(nodeId) > 1) {
        items.push({
          label: "미러 분리 (Detach Mirror)",
          run: () => {
            const res = detachMirrorInTree(getRoots(), nodeId);
            if (res.detached) {
              onCommitRoots(res.next);
              notice("미러가 분리되어 독립된 불릿이 되었습니다.");
            }
          },
        });
      }
      return items;
    },
    selectionBarActions: getRoots
      ? (selectedIds) => {
          const resolveIds = (ids: string[]) => (ids.length ? ids : selectedIds);
          const collectCombinedText = (ids: string[]) =>
            ids
              .map((id) => findNode(getRoots(), id)?.text?.trim() ?? "")
              .filter(Boolean)
              .join("\n");
          return [
            {
              id: "ai-edit-multi",
              label: "AI 편집",
              title: "선택한 불릿들을 AI로 한 번에 다듬기",
              primary: true,
              run: (ids) => {
                const eff = resolveIds(ids);
                const firstId = eff[0];
                if (!firstId) return;
                const p = sourcePath() || layout.getActiveTab()?.view.path || "";
                const combined = collectCombinedText(eff);
                const lastId = eff[eff.length - 1] ?? firstId;
                const anchorEl = document.querySelector<HTMLElement>(
                  `[data-node-id="${CSS.escape(lastId)}"]`,
                );
                openOutlineAiEditPopover(p, firstId, combined, anchorEl);
              },
            },
            {
              id: "sticky-multi",
              label: "포스트잇",
              title: "선택한 불릿에 포스트잇 열기 (Alt+\\)",
              run: (ids) => {
                const eff = resolveIds(ids);
                const firstId = eff[0];
                if (!firstId) return;
                window.dispatchEvent(
                  new CustomEvent("jenni:outline-open-context", {
                    detail: {
                      path: sourcePath() || layout.getActiveTab()?.view.path || "",
                      nodeId: firstId,
                    },
                  }),
                );
              },
            },
            {
              id: "comment-multi",
              label: "코멘트",
              title: "선택한 불릿들에 코멘트 남기기 (Ctrl+Shift+M)",
              run: (ids) => {
                const eff = resolveIds(ids);
                const firstId = eff[0];
                if (!firstId) return;
                const rowEl = document.querySelector<HTMLElement>(`[data-node-id="${firstId}"]`);
                const r = rowEl?.getBoundingClientRect();
                const combined = collectCombinedText(eff);
                openNewCommentPopover({
                  pagePath: sourcePath() || layout.getActiveTab()?.view.path || "",
                  targetKind: "node",
                  nodeId: firstId,
                  quote: combined || `${eff.length}개 불릿 선택`,
                  rect: r
                    ? { top: r.top, left: r.left, right: r.right, bottom: r.bottom }
                    : { top: 180, left: 420, right: 500, bottom: 204 },
                });
              },
            },
            {
              id: "highlight-multi",
              label: "하이라이트",
              title: "선택한 불릿들을 하이라이트로 수집 (색상 · 메모 · #태그)",
              run: (ids) => {
                const eff = resolveIds(ids);
                const p = sourcePath() || layout.getActiveTab()?.view.path || "";
                const picked = collectTopSelectedNodes(getRoots(), eff);
                const excerpt =
                  picked.length > 0 ? outlineNodesToMarkdown(picked) : collectCombinedText(eff);
                const title = ((picked[0]?.text || "아웃라인 발췌").trim()).slice(0, 48);
                const visibleRow = eff[0]
                  ? Array.from(
                      document.querySelectorAll<HTMLElement>(`[data-node-id="${CSS.escape(eff[0])}"]`),
                    ).find((el) => {
                      const rect = el.getBoundingClientRect();
                      return rect.width > 0 && rect.height > 0;
                    })
                  : null;
                const barEl = document.querySelector<HTMLElement>(".outline-menu-pop");
                const r = visibleRow?.getBoundingClientRect() ?? barEl?.getBoundingClientRect();
                captureHighlightAndOpenPopover({
                  pdfPath: p || "아웃라인.outline",
                  page: 1,
                  mediaKind: "doc",
                  title,
                  excerpt: excerpt || `${eff.length}개 불릿 발췌`,
                  anchorRect: r
                    ? { top: r.top, left: r.left, bottom: r.bottom, right: r.right, width: r.width, height: r.height }
                    : null,
                });
              },
            },
            ...(onCommitRoots && !sourcePath().endsWith(".md")
              ? [
                  {
                    id: "inline-table-view",
                    label: "테이블 뷰",
                    title: "선택한 불릿들을 아웃라인 안에서 바로 인라인 Dataview 테이블로 보기",
                    run: (ids: string[]) => {
                      toggleInlineTableForIds(getRoots(), resolveIds(ids), onCommitRoots);
                    },
                  },
                ]
              : []),
            {
              id: "extract-to-file",
              label: "파일로 빼기",
              title: "선택한 불릿 묶음을 전용 .outline / .md 파일로 분리하고 원본 자리에 링크/임베드 자동 연결",
              run: (ids) => {
                promptExtractBulletsToFile({
                  sourceFile: getFile(),
                  roots: getRoots(),
                  selectedIds: resolveIds(ids),
                  onCommitSourceRoots: onCommitRoots,
                });
              },
            },
            {
              id: "extract-to-template",
              label: "템플릿 만들기",
              title: "원본은 유지하고, 선택한 불릿 구조를 재사용 가능한 슬롯 템플릿(템플릿/)으로 저장",
              run: (ids) => {
                promptExtractToTemplate({
                  sourceFile: getFile(),
                  roots: getRoots(),
                  selectedIds: resolveIds(ids),
                });
              },
            },
            {
              id: "add-to-ai-chat",
              label: "채팅에서 인용",
              title: "선택한 아웃라인 항목들을 AI 채팅 컨텍스트에 추가 (Ctrl+L)",
              keepSelection: true,
              run: (ids) => {
                addOutlineNodesToAiChat(getRoots(), resolveIds(ids), sourcePath());
              },
            },
          ];
        }
      : undefined,
    onExternalOutlineDrop:
      getRoots && onCommitRoots
        ? (payload, targetId, position, meta) => {
            promptExternalOutlineDrop({
              nodes: payload.nodes,
              meta,
              onInsert: (prepared) => {
                const next = insertNodesIntoTree(getRoots(), prepared, targetId, position);
                onCommitRoots(next);
                const destPath = sourcePath();
                if (destPath.endsWith(".md") && payload.sourcePath && payload.sourcePath !== destPath) {
                  const migrated = migrateOutlineLibraryToDoc(payload.sourcePath, destPath, payload.nodes);
                  if (migrated > 0) {
                    notice(`아웃라인 라이브러리 자료 ${migrated}건을 이 문서로 이식했습니다`);
                  }
                }
              },
            });
          }
        : undefined,
    files: createMockupFiles(getFile),
  };
}

function createMockupFiles(getFile: () => TFile | null): OutlineFileHost {
  const sourcePath = () => getFile()?.path ?? "";
  const resolveFile = (target: string): TFile | null => vault.resolveLink(target.split("#")[0], sourcePath());
  const toTarget = (f: TFile) => vault.generateLinkText(f, sourcePath(), true);
  const importFiles = async (files: File[]): Promise<string[]> => {
    const created = await importAttachments(vault, files, {
      sourcePath: sourcePath(),
      attachmentFolderPath: settings.get().attachmentFolderPath,
      clipboard: true,
    });
    return created.map(toTarget);
  };

  return {
    resolveUrl: (target) => {
      if (isWebTarget(target)) return target;
      const f = resolveFile(target);
      if (!f) return null;
      const data = embedFor(vault, f);
      return data && "src" in data ? data.src : null;
    },
    open: (target, options) => {
      if (isWebTarget(target)) {
        openWebBeside(target);
        return;
      }
      const f = resolveFile(target);
      if (!f) {
        notice(`파일을 찾을 수 없습니다: ${target}`);
        return;
      }
      // The plugin opens attached files in the right sidebar; this mockup's sidebars hold fixed
      // panes, so the file opens to the right instead (the same place Obsidian's "Open to the right" uses).
      const page = typeof options?.page === "number" ? options.page : null;
      const hash = target.indexOf("#");
      const subpath = hash !== -1 ? target.slice(hash) : page ? `#page=${page}` : "";
      if (subpath) openLinkText(`${vault.generateLinkText(f, sourcePath(), true)}${subpath}`, sourcePath(), true);
      else openFile(f.path, "split", { focus: false, state: { beside: true } });
    },
    hoverPreview: (_event, targetEl, target) => {
      if (isWebTarget(target)) return;
      targetEl.dataset.hoverLink = target;
      targetEl.dataset.hoverSource = sourcePath();
    },
    pick: () =>
      new Promise<string | null>((resolve) => {
        const current = getFile();
        let chosen = false;
        openSuggest({
          placeholder: "붙일 파일을 고르세요",
          items: vault
            .getFiles()
            .filter((f) => f !== current)
            .sort((a, b) => b.stat.mtime - a.stat.mtime)
            .map((f) => ({ id: f.path, text: f.name, note: dirname(f.path) || "/", data: f })),
          onChoose: (item) => {
            chosen = true;
            resolve(toTarget(item.data as TFile));
          },
          onClose: () => {
            if (!chosen) resolve(null);
          },
        });
      }),
    importFiles,
    isDraggingFile: (event) => {
      const dt = "dataTransfer" in event ? event.dataTransfer : null;
      if (dt && Array.from(dt.types).includes("Files")) return true;
      const d = dragManager.draggable;
      return d?.type === "file" || d?.type === "files";
    },
    resolveDrop: async (event) => {
      const items: DroppedItem[] = [];
      const d = dragManager.draggable;
      const paths = d?.type === "file" ? [d.path] : d?.type === "files" ? d.paths : [];
      if (paths.length) {
        for (const p of paths) {
          const f = vault.getFileByPath(p);
          if (!f) continue;
          if (DOC_EXTENSIONS.includes(f.extension)) items.push({ text: `[[${vault.generateLinkText(f, sourcePath())}]]` });
          else items.push({ fileTarget: toTarget(f) });
        }
        return items;
      }
      const dt = "dataTransfer" in event ? event.dataTransfer : null;
      if (dt?.files?.length) {
        const created = await importAttachments(vault, Array.from(dt.files), { sourcePath: sourcePath(), attachmentFolderPath: settings.get().attachmentFolderPath });
        for (const f of created) {
          if (DOC_EXTENSIONS.includes(f.extension)) items.push({ text: `[[${vault.generateLinkText(f, sourcePath())}]]` });
          else items.push({ fileTarget: toTarget(f) });
        }
      }
      return items;
    },
    displayOf: (kindId) => settings.get().outlineFileDisplay[kindId] ?? "small",
    subscribeDisplay: (listener) => {
      const offSettings = settings.subscribe(listener);
      // An attached file that appears, disappears, moves or gets new contents looks different too.
      const offVault = vault.subscribe((e) => {
        if (e.type !== "modify" || !DOC_EXTENSIONS.includes(e.file.extension)) listener();
      });
      return () => {
        offSettings();
        offVault();
      };
    },
    thumbnail: async (target, width) => {
      const f = isWebTarget(target) ? null : resolveFile(target);
      if (f?.extension.toLowerCase() !== "pdf") return null;
      return renderPdfCover(vault.read(f), width);
    },
  };
}

/** Used by the tab view and embeds to tell layout where the outline lives. */
export function isOutlineTabActive(path: string): boolean {
  return layout.getActiveTab()?.view.path === path;
}
