/**
 * What the outliner asks of its host — the mockup's version of the plugin's obsidianHost.ts and
 * obsidianFiles.ts (VibePatchNote apps/outliner-obsidian/src/host/).
 */
import { findNode, isWebTarget, type OutlineNode } from "@vibe/outliner/core";
import { outlineNodesToMarkdown, type DroppedItem, type OutlineFileHost, type OutlineHost } from "@vibe/outliner/editor";
import { renderMarkdown, embedFor, importAttachments, mountEmbeds, renderPdfCover, searchForEmbed } from "@just-demo/editor";
import { dragManager, notice, openConfirm, openSuggest } from "@just-demo/ui";
import { dirname, type TFile } from "@just-demo/vault";
import { openWebBeside } from "../jenni/store";
import { layout, openFile, openLinkText, openSearch, settings, vault } from "../app/store";
import { addChatContextChip } from "../jenni/store";
import { openNewCommentPopover } from "../jenni/comments-store";
import { migrateOutlineLibraryToDoc } from "../jenni/doc-library-store";
import { buildNodeLink, createSiblingFile } from "./outline-document";
import { attachWikilinkSuggest } from "./outline-suggest";
import {
  detachMirrorInTree,
  getMirrorCount,
  insertNodesIntoTree,
  promptExternalOutlineDrop,
  showMirrorLocations,
  subscribeMirrors,
} from "./mirror-registry";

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
  });
  notice(
    totalSelected > 1
      ? `아웃라인 ${totalSelected}개 항목을 AI 채팅에 추가했습니다.`
      : "불릿을 AI 채팅 컨텍스트에 추가했습니다.",
  );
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
    nodeMenuItems: (nodeId, targetIds) => {
      const items: Array<{ label: string; run: () => void }> = [];
      if (getRoots) {
        const node = findNode(getRoots(), nodeId);
        if (node) {
          const effectiveIds = targetIds && targetIds.length > 0 ? targetIds : [nodeId];
          items.push({
            label: "코멘트 남기기",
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
                ? `AI 채팅에 추가 (${effectiveIds.length}개)`
                : "AI 채팅 컨텍스트에 추가",
            run: () => {
              addOutlineNodesToAiChat(getRoots(), effectiveIds, sourcePath());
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
      ? (selectedIds) => [
          {
            id: "add-to-ai-chat",
            label: "AI 채팅에 추가",
            title: "선택한 아웃라인 항목들을 AI 채팅 컨텍스트에 추가 (Ctrl+L)",
            primary: true,
            run: (ids) => {
              addOutlineNodesToAiChat(getRoots(), ids.length ? ids : selectedIds, sourcePath());
            },
          },
        ]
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
