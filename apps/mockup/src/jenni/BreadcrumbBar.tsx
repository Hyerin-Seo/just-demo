import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronRight,
  Crosshair,
  File,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  ListTree,
} from "lucide-react";
import { dirname, type TEntry, type TFile, type TFolder } from "@just-demo/vault";
import { sortChildren } from "@just-demo/file-explorer";
import { cx } from "@just-demo/ui";
import { explorer, layout, openFile, settings, vault } from "../app/store";

interface BreadcrumbSegment {
  key: string;
  label: string;
  /** Folder whose children are listed at the top level of the dropdown. */
  listRootPath: string;
  /** Path to highlight and initially expand in the dropdown (if folder). */
  focusPath: string;
  /** Folder path to zoom the File Explorer into from the dropdown header. */
  zoomTargetPath: string;
  kind: "root" | "folder" | "file";
}

interface OpenPopover {
  segment: BreadcrumbSegment;
  left: number;
  top: number;
}

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);

function fileIcon(ext: string) {
  if (ext === "md") return <FileText size={13} className="vds-bc-item-icon" />;
  if (ext === "outline") return <ListTree size={13} className="vds-bc-item-icon" />;
  if (IMAGE_EXTS.has(ext.toLowerCase())) return <ImageIcon size={13} className="vds-bc-item-icon" />;
  return <File size={13} className="vds-bc-item-icon" />;
}

/**
 * VSCode / Antigravity-style document path breadcrumb with an interactive
 * directory tree dropdown for instant file switching and explorer zoom-in.
 */
export function BreadcrumbBar({
  path,
  tabId,
}: {
  path: string;
  tabId: string;
}) {
  const [open, setOpen] = useState<OpenPopover | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const barRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const file = path ? vault.getFileByPath(path) : null;

  const segments = useMemo<BreadcrumbSegment[]>(() => {
    if (!path) return [];
    const parentDir = dirname(path);
    const parentParts = parentDir ? parentDir.split("/") : [];
    const list: BreadcrumbSegment[] = [
      {
        key: "__root__",
        label: "전체",
        listRootPath: "",
        focusPath: parentParts[0] ?? path,
        zoomTargetPath: "",
        kind: "root",
      },
    ];
    parentParts.forEach((part, idx) => {
      const folderPath = parentParts.slice(0, idx + 1).join("/");
      const listRootPath = idx === 0 ? "" : parentParts.slice(0, idx).join("/");
      list.push({
        key: `folder:${folderPath}`,
        label: part,
        listRootPath,
        focusPath: folderPath,
        zoomTargetPath: folderPath,
        kind: "folder",
      });
    });
    list.push({
      key: `file:${path}`,
      label: file ? (file.extension === "md" ? file.basename : file.name) : path.split("/").pop() ?? path,
      listRootPath: parentDir,
      focusPath: path,
      zoomTargetPath: parentDir,
      kind: "file",
    });
    return list;
  }, [path, file]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (popRef.current?.contains(target) || barRef.current?.contains(target)) return;
      setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  if (!segments.length) return null;

  const handleSegmentClick = (seg: BreadcrumbSegment, btn: HTMLButtonElement) => {
    if (open && open.segment.key === seg.key) {
      setOpen(null);
      return;
    }
    const rect = btn.getBoundingClientRect();
    const popWidth = 280;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - popWidth - 12));
    const top = Math.min(rect.bottom + 4, window.innerHeight - 160);
    // Auto-expand the clicked folder so both its siblings and its children are immediately visible.
    const nextExpanded = new Set<string>();
    if (seg.kind === "folder") {
      nextExpanded.add(seg.focusPath);
    }
    setExpanded(nextExpanded);
    setOpen({ segment: seg, left, top });
  };

  const toggleFolder = (folderPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  };

  const handleSelectFile = (filePath: string) => {
    setOpen(null);
    if (filePath === path) return;
    layout.activateTab(tabId);
    openFile(filePath, "current");
  };

  const handleZoomExplorer = (folderPath: string) => {
    setOpen(null);
    settings.set({ leftOpen: true, leftTab: "files" });
    explorer.setZoomRoot(folderPath);
  };

  const renderTree = (folder: TFolder, depth: number): React.ReactNode => {
    const order = explorer.getState().sortOrder;
    const children: TEntry[] = sortChildren(vault.listChildren(folder), order);
    if (!children.length && depth === 0) {
      return <div className="vds-bc-empty">비어 있는 폴더입니다</div>;
    }
    const hasFolders = children.some((c) => c.kind === "folder");
    return children.map((child) => {
      if (child.kind === "folder") {
        const isOpen = expanded.has(child.path);
        const isFocused = open?.segment.focusPath === child.path;
        return (
          <div key={child.path} className="vds-bc-node">
            <div
              className={cx("vds-bc-row is-folder", isFocused && "is-focused")}
              style={{ paddingLeft: 10 + depth * 16 }}
              onClick={() => toggleFolder(child.path)}
            >
              <span className="vds-bc-chev">
                {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </span>
              {isOpen ? (
                <FolderOpen size={14} className="vds-bc-item-icon is-folder" />
              ) : (
                <Folder size={14} className="vds-bc-item-icon is-folder" />
              )}
              <span className="vds-bc-row-label">{child.name}</span>
              <button
                type="button"
                className="vds-bc-row-zoom"
                title="탐색기에서 이 폴더로 줌인"
                aria-label="탐색기에서 이 폴더로 줌인"
                onClick={(e) => {
                  e.stopPropagation();
                  handleZoomExplorer(child.path);
                }}
              >
                <Crosshair size={12} />
              </button>
            </div>
            {isOpen && <div className="vds-bc-children">{renderTree(child, depth + 1)}</div>}
          </div>
        );
      }
      const f = child as TFile;
      const isActive = f.path === path;
      const fileIndent = (hasFolders ? 28 : 10) + depth * 16;
      return (
        <div
          key={f.path}
          className={cx("vds-bc-row is-file", isActive && "is-active")}
          style={{ paddingLeft: fileIndent }}
          onClick={() => handleSelectFile(f.path)}
        >
          {fileIcon(f.extension)}
          <span className="vds-bc-row-label">{f.extension === "md" ? f.basename : f.name}</span>
          {f.extension !== "md" && f.extension && <span className="vds-bc-row-ext">{f.extension}</span>}
        </div>
      );
    });
  };

  const rootFolder = open
    ? (open.segment.listRootPath ? vault.getFolderByPath(open.segment.listRootPath) : vault.getRoot()) ?? vault.getRoot()
    : null;

  return (
    <div ref={barRef} className="vds-bc-bar" aria-label="문서 경로">
      {segments.map((seg, i) => {
        const isLast = i === segments.length - 1;
        const isOpen = open?.segment.key === seg.key;
        return (
          <span key={seg.key} className="vds-bc-seg-wrap">
            {i > 0 && <ChevronRight size={11} className="vds-bc-sep" />}
            <button
              type="button"
              className={cx("vds-bc-seg", isLast && "is-current", isOpen && "is-open")}
              title={seg.kind === "root" ? "전체 폴더 보기" : seg.focusPath}
              onClick={(e) => handleSegmentClick(seg, e.currentTarget)}
            >
              {seg.label}
            </button>
          </span>
        );
      })}

      {open &&
        rootFolder &&
        createPortal(
          <div
            ref={popRef}
            className="vds-bc-popover"
            style={{ left: open.left, top: open.top }}
            role="menu"
          >
            <div className="vds-bc-pop-head">
              <span className="vds-bc-pop-title">
                {open.segment.listRootPath || "전체 볼트"}
              </span>
              {open.segment.zoomTargetPath && (
                <button
                  type="button"
                  className="vds-bc-pop-zoom"
                  title="왼쪽 파일 탐색기를 이 폴더로 Zoom"
                  onClick={() => handleZoomExplorer(open.segment.zoomTargetPath)}
                >
                  <Crosshair size={11} />
                  <span>Zoom</span>
                </button>
              )}
            </div>
            <div className="vds-bc-pop-tree">{renderTree(rootFolder, 0)}</div>
          </div>,
          document.body,
        )}
    </div>
  );
}
