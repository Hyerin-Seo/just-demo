/** The plugin's outlineCommands.ts: "새 아웃라인" from the ribbon, folder menu and command palette. */
import { notice } from "@just-demo/ui";
import { dirname } from "@just-demo/vault";
import { layout, openFile, vault } from "../app/store";
import { clearCommentsForPath } from "../jenni/comments-store";
import { clearDocLibraryForPath } from "../jenni/doc-library-store";
import { clearSlotsForPath } from "../jenni/slot-memo-store";
import { createOutlineFile } from "./outline-document";

/** New outline in `folder` (default: the active file's folder, like the plugin's ribbon button). */
export function createNewOutline(folder?: string) {
  const active = layout.getActiveTab()?.view.path;
  const where = folder ?? (active ? dirname(active) : "");
  try {
    const file = createOutlineFile(vault, where);
    // Ensure a brand-new outline never inherits stale sticky notes, comments, or library items from a previously deleted file with the same name.
    clearSlotsForPath(file.path);
    clearCommentsForPath(file.path);
    clearDocLibraryForPath(file.path);
    openFile(file.path, layout.getActiveTab()?.view.type === "empty" ? "current" : "tab");
  } catch (err) {
    notice(String((err as Error).message));
  }
}
