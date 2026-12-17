/**
 * .outline files in the vault — ported from the Gaeddong Outliner plugin
 * (VibePatchNote apps/outliner-obsidian/src/document/outlineDocument.ts + outlineFiles.ts).
 *
 * The file is the unit, as in Obsidian: the file name is the title, and the JSON inside is
 * `@vibe/outliner/dto`'s project file. Files that cannot be read are never overwritten.
 */
import { createStore, type StoreApi } from "zustand/vanilla";
import { type OutlineNode, type Project, createDefaultProject, generateNodeId, isWebTarget } from "@vibe/outliner/core";
import { parseProjectFile, serializeProjectFile, toVaultFileBase } from "@vibe/outliner/dto";
import { basename, dirname, joinPath, type TFile, type Vault } from "@just-demo/vault";
import { notice } from "@just-demo/ui";

export const OUTLINE_EXTENSION = "outline";
export const VIEW_TYPE_OUTLINE = "outline";
const NEW_OUTLINE_BASE = "제목 없음";

/** Why a file could not be read as an outline. */
export type OutlineProblem = { kind: "parse-error" } | { kind: "not-a-project" } | { kind: "unsupported-version"; version: string };

export interface OutlineDocumentState {
  project: Project | null;
  problem: OutlineProblem | null;
}
export type OutlineDocumentStore = StoreApi<OutlineDocumentState>;

export function createOutlineDocumentStore(): OutlineDocumentStore {
  return createStore<OutlineDocumentState>(() => ({ project: null, problem: null }));
}

function createBlankProject(title: string): Project {
  const now = Date.now();
  return { id: generateNodeId(), title, rootNodes: [], createdAt: now, updatedAt: now };
}

/** File text → document state. An empty file is a blank outline. */
export function readOutlineText(text: string, title: string): OutlineDocumentState {
  if (text.trim() === "") return { project: createBlankProject(title), problem: null };
  const parsed = parseProjectFile(text);
  if (parsed.success) return { project: parsed.project, problem: null };
  if (parsed.reason === "unsupported-version") return { project: null, problem: { kind: "unsupported-version", version: parsed.version } };
  return { project: null, problem: { kind: parsed.reason } };
}

/** Project → file text. The title inside always follows the file name. */
export function writeOutlineText(project: Project, title: string): string {
  return serializeProjectFile({ ...project, title });
}

export function describeProblem(problem: OutlineProblem): string {
  switch (problem.kind) {
    case "parse-error":
      return "파일의 JSON 이 깨져 있어 열 수 없습니다.";
    case "not-a-project":
      return "아웃라인 파일 규격이 아니라서 열 수 없습니다.";
    case "unsupported-version":
      return `이 플러그인이 읽을 수 없는 규격 버전입니다 (${problem.version}).`;
  }
}

/** Text of every bullet (and note), for the vault's link and tag index — the plugin's outlineMetadataIndexer. */
export function outlineIndexText(content: string): string {
  const parsed = parseProjectFile(content);
  if (!parsed.success) return "";
  const out: string[] = [];
  const walk = (nodes: Project["rootNodes"]) => {
    for (const n of nodes) {
      out.push(n.text);
      if (n.note) out.push(n.note);
      walk(n.children);
    }
  };
  walk(parsed.project.rootNodes);
  return out.join("\n");
}

/* ---------------- files ---------------- */

/** New outline in `folder` ("제목 없음", "제목 없음 1", …). */
export function createOutlineFile(vault: Vault, folder: string): TFile {
  const path = vault.getAvailablePathInFolder(folder, NEW_OUTLINE_BASE, OUTLINE_EXTENSION);
  const title = basename(path).replace(/\.outline$/, "");
  return vault.create(path, writeOutlineText(createDefaultProject(title), title));
}

/** Rename the file after the title (the file name is the title). */
export function renameOutlineFile(vault: Vault, file: TFile, title: string): "renamed" | "unchanged" | "conflict" {
  const base = title.trim() === "" ? null : toVaultFileBase(title);
  if (!base || base === file.basename) return "unchanged";
  const path = joinPath(dirname(file.path), `${base}.${file.extension}`);
  if (vault.getAbstractFileByPath(path)) {
    notice(`같은 이름의 파일이 이미 있습니다: ${base}`);
    return "conflict";
  }
  vault.rename(file, path);
  return "renamed";
}

/** A new file next to `file`; never overwrites. */
export function createSiblingFile(vault: Vault, file: TFile | null, fileName: string, text: string): TFile | null {
  const folder = file ? dirname(file.path) : "";
  const dot = fileName.lastIndexOf(".");
  const rawBase = dot > 0 ? fileName.slice(0, dot) : fileName;
  const base = rawBase.trim() ? toVaultFileBase(rawBase) : "내보낸 파일";
  const extension = dot > 0 ? fileName.slice(dot + 1) : "md";
  try {
    const created = vault.create(vault.getAvailablePathInFolder(folder, base, extension), text);
    notice(`만들었습니다: ${created.path}`);
    return created;
  } catch (err) {
    console.error(err);
    notice("파일을 만들지 못했습니다.");
    return null;
  }
}

/** Address that opens a bullet directly: obsidian://vibe-outline?vault=…&file=…&node=… */
export function buildNodeLink(vault: Vault, filePath: string, nodeId: string): string {
  const query = [
    ["vault", vault.name],
    ["file", filePath],
    ["node", nodeId],
  ]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  return `obsidian://vibe-outline?${query}`;
}

/* ---------------- attached files follow renames ---------------- */

/** Does a target (`folder/file.pdf` or `file.pdf`) point at `oldPath`? */
function pointedAt(linkPath: string, oldPath: string): boolean {
  return oldPath === linkPath || oldPath.endsWith(`/${linkPath}`);
}

function retarget(nodes: OutlineNode[], fix: (target: string) => string | null): OutlineNode[] | null {
  let changed = false;
  const next = nodes.map((node) => {
    const children = retarget(node.children, fix);
    const target = node.file ? fix(node.file.target) : null;
    if (children === null && target === null) return node;
    changed = true;
    return { ...node, children: children ?? node.children, ...(node.file && target !== null ? { file: { ...node.file, target } } : {}) };
  });
  return changed ? next : null;
}

/**
 * The plugin's fileTargetTracker: Obsidian fixes links inside notes, but a bullet's attached file
 * (`node.file.target`) is ours to fix. `moves` maps old paths to the renamed files.
 */
export function retargetOutlineFiles(vault: Vault, moves: Array<{ oldPath: string; file: TFile }>): void {
  if (!moves.length) return;
  for (const outline of vault.getFiles().filter((f) => f.extension === OUTLINE_EXTENSION)) {
    const text = vault.read(outline);
    const parsed = parseProjectFile(text);
    if (!parsed.success) continue;
    const rootNodes = retarget(parsed.project.rootNodes, (target) => {
      if (isWebTarget(target)) return null;
      const hash = target.indexOf("#");
      const path = hash === -1 ? target : target.slice(0, hash);
      const subpath = hash === -1 ? "" : target.slice(hash);
      // Still reachable (e.g. only the folder of a short link changed): leave it.
      if (vault.resolveLink(path, outline.path)) return null;
      const move = moves.find((m) => pointedAt(path, m.oldPath));
      return move ? vault.generateLinkText(move.file, outline.path, true) + subpath : null;
    });
    if (rootNodes) vault.modify(outline, writeOutlineText({ ...parsed.project, rootNodes }, outline.basename));
  }
}
