/**
 * Outlines inside notes — the plugin's readingEmbed / LivePreviewEmbedWatcher (`![[x.outline]]`,
 * `![[x.outline#nodeId]]`) and codeBlock.tsx (```vibe-outline with file:, view:, zoom:, height:).
 */
import { createRoot } from "react-dom/client";
import type { ViewMode } from "@vibe/outliner/core";
import type { CustomEmbedInfo } from "@just-demo/editor";
import { vault } from "../app/store";
import { OutlineInline } from "./OutlineLeaf";

export const OUTLINE_CODE_BLOCK = "vibe-outline";

interface CodeBlockConfig {
  file?: string;
  view?: ViewMode;
  zoom?: string;
  height?: string;
}

export function parseCodeBlockYaml(source: string): CodeBlockConfig {
  const config: CodeBlockConfig = {};
  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const colon = trimmed.indexOf(":");
    if (colon === -1) continue;
    const key = trimmed.slice(0, colon).trim().toLowerCase();
    const val = trimmed.slice(colon + 1).trim().replace(/^['"]|['"]$/g, "");
    if (key === "file") config.file = val;
    else if (key === "view" && (val === "board" || val === "bullets")) config.view = val;
    else if (key === "zoom") config.zoom = val;
    else if (key === "height") config.height = val;
  }
  return config;
}

function message(el: HTMLElement, text: string, tone: "warn" | "error") {
  el.innerHTML = "";
  const box = document.createElement("div");
  box.className = "vibe-outliner";
  const inner = document.createElement("div");
  inner.className = tone === "warn" ? "text-xs text-amber-400 p-2 border border-amber-900/50 rounded" : "text-xs text-rose-400 p-2 border border-rose-900/50 rounded";
  inner.textContent = text;
  box.appendChild(inner);
  el.appendChild(box);
}

/** EmbedMounter.mountCustom for outlines. Returns the unmount function. */
export function mountOutlineEmbed(el: HTMLElement, info: CustomEmbedInfo, sourcePath: string): (() => void) | void {
  let path = info.path;
  let zoom = info.subpath.replace(/^#/, "") || undefined;
  let view: ViewMode | undefined;
  let height: string | undefined;
  if (info.type === OUTLINE_CODE_BLOCK) {
    const config = parseCodeBlockYaml(info.source ?? "");
    if (!config.file) return message(el, 'vibe-outline: "file" 속성을 지정해주세요. 예: file: "내문서.outline"', "warn");
    const target = vault.resolveLink(config.file, sourcePath);
    if (!target) return message(el, `vibe-outline: 파일을 찾을 수 없습니다: ${config.file}`, "error");
    path = target.path;
    zoom = config.zoom;
    view = config.view;
    height = config.height;
  } else if (info.type !== "outline") return;
  el.classList.add("outline-embed");
  const root = createRoot(el);
  root.render(<OutlineInline path={path} zoomNodeId={zoom} viewMode={view} maxHeight={height ?? "500px"} />);
  return () => queueMicrotask(() => root.unmount());
}
