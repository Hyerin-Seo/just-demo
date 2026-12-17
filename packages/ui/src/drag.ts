/**
 * What is being dragged inside the app — Obsidian's `app.dragManager.draggable`.
 *
 * The browser's DataTransfer cannot be read during dragover, and different drop targets
 * (editor, tab header, folder) need to know *what* is moving, so the drag source records it here.
 * Drags that come from outside the app (desktop files, browser HTML) leave this null.
 */
export type Draggable =
  | { type: "file"; path: string }
  | { type: "files"; paths: string[] }
  /** A link dragged out of a note in Reading view. */
  | { type: "link"; linktext: string; sourcePath: string }
  /** A heading dragged from the Outline pane. */
  | { type: "heading"; path: string; heading: string };

/** Data type that marks an in-app file drag (tab headers and pane edges accept it). */
export const DRAG_MIME = "application/x-just-demo-paths";

export const dragManager: { draggable: Draggable | null } = { draggable: null };

/** Vault paths carried by a draggable, for drop targets that open or move files. */
export function draggedPaths(d: Draggable | null): string[] {
  if (!d) return [];
  if (d.type === "file" || d.type === "heading") return [d.path];
  if (d.type === "files") return d.paths;
  return [];
}

/**
 * Start an in-app drag of vault files. Also puts an `obsidian://open` URL on the drag, which is
 * what other applications receive when a note is dropped outside the app.
 */
export function startFileDrag(e: DragEvent, paths: string[], vaultName: string, draggable?: Draggable): void {
  dragManager.draggable = draggable ?? (paths.length > 1 ? { type: "files", paths } : { type: "file", path: paths[0] });
  const dt = e.dataTransfer;
  if (!dt) return;
  dt.effectAllowed = "copyMove";
  dt.setData(DRAG_MIME, JSON.stringify(paths));
  const urls = paths.map((p) => `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(p.replace(/\.md$/, ""))}`);
  dt.setData("text/uri-list", urls.join("\r\n"));
  dt.setData("text/plain", urls.join("\n"));
  const end = () => {
    dragManager.draggable = null;
    window.removeEventListener("dragend", end, true);
    window.removeEventListener("drop", endSoon, true);
  };
  // dragend does not fire when the source element is removed mid-drag; drop is a fallback.
  const endSoon = () => setTimeout(end, 0);
  window.addEventListener("dragend", end, true);
  window.addEventListener("drop", endSoon, true);
}

/** True when the drag carries files from the operating system (desktop, Finder, Explorer). */
export function isOsFileDrag(dt: DataTransfer | null): boolean {
  return !!dt && !dragManager.draggable && [...dt.types].includes("Files");
}
