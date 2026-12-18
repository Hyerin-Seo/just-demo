/**
 * What the outliner asks of its host — the mockup's version of the plugin's obsidianHost.ts and
 * obsidianFiles.ts (VibePatchNote apps/outliner-obsidian/src/host/).
 */
import { isWebTarget, type OutlineNode } from "@vibe/outliner/core";
import type { DroppedItem, OutlineFileHost, OutlineHost } from "@vibe/outliner/editor";
import { renderMarkdown, embedFor, importAttachments, mountEmbeds, renderPdfCover, searchForEmbed } from "@just-demo/editor";
import { dragManager, notice, openConfirm, openSuggest } from "@just-demo/ui";
import { dirname, type TFile } from "@just-demo/vault";
import { layout, openFile, openLinkText, openSearch, settings, vault } from "../app/store";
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
    nodeMenuItems: (nodeId) => {
      if (!getRoots || !onCommitRoots || getMirrorCount(nodeId) <= 1) return [];
      return [
        {
          label: "미러 분리 (Detach Mirror)",
          run: () => {
            const res = detachMirrorInTree(getRoots(), nodeId);
            if (res.detached) {
              onCommitRoots(res.next);
              notice("미러가 분리되어 독립된 불릿이 되었습니다.");
            }
          },
        },
      ];
    },
    onExternalOutlineDrop:
      getRoots && onCommitRoots
        ? (payload, targetId, position, meta) => {
            promptExternalOutlineDrop({
              nodes: payload.nodes,
              meta,
              onInsert: (prepared) => {
                const next = insertNodesIntoTree(getRoots(), prepared, targetId, position);
                onCommitRoots(next);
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
  const listeners = new Set<() => void>();
  settings.subscribe(() => listeners.forEach((l) => l()));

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
        window.open(target, "_blank", "noopener");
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
      else openFile(f.path, "split", { focus: false });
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
      listeners.add(listener);
      return () => listeners.delete(listener);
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
