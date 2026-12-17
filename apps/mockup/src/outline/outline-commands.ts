/** The plugin's outlineCommands.ts: "새 아웃라인" from the ribbon, folder menu and command palette. */
import { notice } from "@just-demo/ui";
import { dirname } from "@just-demo/vault";
import { layout, openFile, vault } from "../app/store";
import { createOutlineFile } from "./outline-document";

/** New outline in `folder` (default: the active file's folder, like the plugin's ribbon button). */
export function createNewOutline(folder?: string) {
  const active = layout.getActiveTab()?.view.path;
  const where = folder ?? (active ? dirname(active) : "");
  try {
    const file = createOutlineFile(vault, where);
    openFile(file.path, layout.getActiveTab()?.view.type === "empty" ? "current" : "tab");
  } catch (err) {
    notice(String((err as Error).message));
  }
}
