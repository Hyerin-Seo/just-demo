/**
 * Workflowy Mirrors Engine for `@vibe/outliner` across `.outline` files and `.md` Scaffold sidebars.
 *
 * Spec (Workflowy Mirrors):
 * 1. Shared identity (`node.id`) links mirrored bullets across any `.outline` files or `.md` Scaffolds.
 * 2. When a node appears in 2+ locations (`getMirrorCount(nodeId) > 1`), `@vibe/outliner` automatically
 *    renders the Workflowy diamond bullet (◆) and "미러 N곳에 있음 · 보기" in its bullet menu.
 * 3. Editing text, note, completion, nodeType, or children on ANY mirror instance propagates in real time
 *    to every other `.outline` file and mounted `.md` Scaffold containing that mirror ID.
 * 4. "미러 분리 (Detach Mirror)" assigns fresh IDs to the local instance so it returns to a normal round
 *    bullet and stops syncing while leaving other instances intact.
 */

import type { DropPosition, NodeId, OutlineNode } from "@vibe/outliner/core";
import { openMenu, openSuggest, notice } from "@just-demo/ui";
import type { TFile } from "@just-demo/vault";
import { openFile, vault } from "../app/store";
import { readOutlineText, writeOutlineText } from "./outline-document";

export interface MirrorLocation {
  path: string;
  label: string;
  kind: "outline" | "scaffold";
}

interface ScaffoldBinding {
  path: string;
  getRoots: () => OutlineNode[];
  applyRoots: (next: OutlineNode[]) => void;
}

const scaffoldBindings = new Map<string, ScaffoldBinding>();
const listeners = new Set<() => void>();
let propagating = false;

/**
 * Persisted mirror-ID map per Markdown file (`mdPath -> Array<{ id, text }>`),
 * so closing a split pane, switching tabs, or reloading the page NEVER breaks
 * Workflowy Mirror links in a Markdown document's Scaffold.
 */
const STORAGE_KEY = "just-demo:scaffold-mirror-ids";
type SavedMirrorEntry = { id: NodeId; text: string };
const savedScaffoldMirrors = new Map<string, SavedMirrorEntry[]>(loadSavedMirrors());

function loadSavedMirrors(): Array<[string, SavedMirrorEntry[]]> {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, SavedMirrorEntry[]>;
    return Object.entries(parsed);
  } catch {
    return [];
  }
}

function persistSavedMirrors() {
  try {
    if (typeof localStorage === "undefined") return;
    const obj: Record<string, SavedMirrorEntry[]> = {};
    for (const [k, v] of savedScaffoldMirrors.entries()) {
      if (v.length > 0) obj[k] = v;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
  } catch {
    /* ignore storage quota */
  }
}

/* ------------------------------------------------------------------ */
/* index: which bullets live where                                      */
/* ------------------------------------------------------------------ */

function collectIds(list: OutlineNode[], out = new Set<NodeId>()): Set<NodeId> {
  for (const n of list) {
    out.add(n.id);
    if (n.children.length) collectIds(n.children, out);
  }
  return out;
}

/** Bullet IDs per outline file, read again only when that file's text changed. */
const outlineIdsByFile = new WeakMap<TFile, { text: string; ids: Set<NodeId> }>();
function outlineIds(f: TFile): Set<NodeId> {
  const text = vault.read(f);
  const hit = outlineIdsByFile.get(f);
  if (hit && hit.text === text) return hit.ids;
  const { project } = readOutlineText(text, f.basename);
  const ids = collectIds(project?.rootNodes ?? []);
  outlineIdsByFile.set(f, { text, ids });
  return ids;
}

/** Bullet IDs per tree. Trees are never changed in place, so the array itself is the key. */
const idsByRoots = new WeakMap<OutlineNode[], Set<NodeId>>();
function scaffoldIds(roots: OutlineNode[]): Set<NodeId> {
  let ids = idsByRoots.get(roots);
  if (!ids) idsByRoots.set(roots, (ids = collectIds(roots)));
  return ids;
}

/** Outline files in the vault; null after a change that may have altered the list or a file's text. */
let outlineFiles: TFile[] | null = null;
const listOutlineFiles = () => (outlineFiles ??= vault.getFiles().filter((f) => f.extension === "outline"));

/** Number of locations per bullet. Every row asks for its own, so it is counted once for all of them. */
let counts: { scaffolds: Array<[string, OutlineNode[]]>; byId: Map<NodeId, number> } | null = null;

function mirrorCounts(): Map<NodeId, number> {
  if (
    counts &&
    counts.scaffolds.length === scaffoldBindings.size &&
    counts.scaffolds.every(([path, roots]) => scaffoldBindings.get(path)?.getRoots() === roots)
  )
    return counts.byId;
  const byId = new Map<NodeId, number>();
  const add = (id: NodeId) => byId.set(id, (byId.get(id) ?? 0) + 1);
  for (const f of listOutlineFiles()) outlineIds(f).forEach(add);
  const scaffolds = [...scaffoldBindings].map(([path, b]): [string, OutlineNode[]] => [path, b.getRoots()]);
  for (const [, roots] of scaffolds) scaffoldIds(roots).forEach(add);
  for (const [path, entries] of savedScaffoldMirrors) {
    if (scaffoldBindings.has(path) || !vault.getFileByPath(path)) continue;
    new Set(entries.map((e) => e.id)).forEach(add);
  }
  counts = { scaffolds, byId };
  return byId;
}

function allOutlineNodeIds(): Set<NodeId> {
  const ids = new Set<NodeId>();
  for (const f of listOutlineFiles()) outlineIds(f).forEach((id) => ids.add(id));
  return ids;
}

function otherMirroredIds(excludePath: string): Set<NodeId> {
  const ids = allOutlineNodeIds();
  for (const [path, b] of scaffoldBindings.entries()) {
    if (path === excludePath) continue;
    scaffoldIds(b.getRoots()).forEach((id) => ids.add(id));
  }
  for (const [path, entries] of savedScaffoldMirrors.entries()) {
    if (path === excludePath || !vault.getFileByPath(path)) continue;
    for (const e of entries) ids.add(e.id);
  }
  return ids;
}

/** Save any node IDs in a Markdown Storyline that are shared with `.outline` files or other `.md` Storylines. */
export function saveScaffoldMirrorIds(mdPath: string, roots: OutlineNode[]): void {
  const peerIds = otherMirroredIds(mdPath);
  const entries: SavedMirrorEntry[] = [];
  const walk = (list: OutlineNode[]) => {
    for (const n of list) {
      if (peerIds.has(n.id) && n.text.trim()) {
        entries.push({ id: n.id, text: n.text.trim() });
      }
      if (n.children.length) walk(n.children);
    }
  };
  walk(roots);
  if (entries.length > 0) savedScaffoldMirrors.set(mdPath, entries);
  else savedScaffoldMirrors.delete(mdPath);
  counts = null;
  persistSavedMirrors();
}

/**
 * Explicitly register mirrored node IDs for a Markdown file's Storyline
 * (used when extracting a mirrored bullet/section into a new `.md` or `.outline` file
 * so `getMirrorCount(id) >= 2` immediately even before the new file's Storyline mounts).
 */
export function registerSavedStorylineMirrors(mdPath: string, nodes: OutlineNode[]): void {
  const existing = savedScaffoldMirrors.get(mdPath) ?? [];
  const byId = new Map<NodeId, SavedMirrorEntry>(existing.map((e) => [e.id, e]));
  const walk = (list: OutlineNode[]) => {
    for (const n of list) {
      if (n.text.trim()) {
        byId.set(n.id, { id: n.id, text: n.text.trim() });
      }
      if (n.children.length) walk(n.children);
    }
  };
  walk(nodes);
  const merged = [...byId.values()];
  if (merged.length > 0) savedScaffoldMirrors.set(mdPath, merged);
  counts = null;
  persistSavedMirrors();
  emitChange();
}

/** Return synthetic prevNodes carrying persisted mirror IDs for `markdownToScaffold`. */
export function getSavedScaffoldMirrorSeed(mdPath: string): OutlineNode[] {
  const entries = savedScaffoldMirrors.get(mdPath) ?? [];
  const now = Date.now();
  return entries.map((e) => ({
    id: e.id,
    text: e.text,
    createdAt: now,
    updatedAt: now,
    children: [],
  }));
}

function emitChange() {
  listeners.forEach((fn) => fn());
}

export function subscribeMirrors(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Also notify mirror subscribers when vault `.outline` files are created/modified/deleted.
vault.subscribe((e) => {
  if (e.type === "create" || e.type === "delete" || e.type === "rename" || (e.type === "modify" && e.file.extension === "outline")) {
    outlineFiles = null;
    counts = null;
    emitChange();
  }
});

/** Register a mounted ScaffoldSidebar so it participates in Workflowy Mirror counts & live sync. */
export function registerScaffoldMirrorBinding(binding: ScaffoldBinding): () => void {
  scaffoldBindings.set(binding.path, binding);
  counts = null;
  emitChange();
  return () => {
    if (scaffoldBindings.get(binding.path) === binding) {
      scaffoldBindings.delete(binding.path);
      counts = null;
      emitChange();
    }
  };
}

function collectNodesById(nodes: OutlineNode[], out = new Map<NodeId, OutlineNode>()): Map<NodeId, OutlineNode> {
  for (const n of nodes) {
    out.set(n.id, n);
    if (n.children.length) collectNodesById(n.children, out);
  }
  return out;
}

function cloneSubtreePreserveIds(node: OutlineNode): OutlineNode {
  return {
    ...node,
    children: node.children.map(cloneSubtreePreserveIds),
  };
}

let uidSeq = 0;
function freshId(): NodeId {
  return `n-${Date.now().toString(36)}-${(++uidSeq).toString(36)}`;
}

export function cloneSubtreeFreshIds(node: OutlineNode): OutlineNode {
  const now = Date.now();
  return {
    ...node,
    id: freshId(),
    createdAt: now,
    updatedAt: now,
    children: node.children.map(cloneSubtreeFreshIds),
  };
}

/** Find all `.outline` files and mounted `.md` Scaffolds that contain `nodeId`. */
export function getMirrorLocations(nodeId: NodeId): MirrorLocation[] {
  const locs: MirrorLocation[] = [];

  for (const f of listOutlineFiles()) {
    if (outlineIds(f).has(nodeId)) {
      locs.push({ path: f.path, label: `${f.basename}.outline`, kind: "outline" });
    }
  }

  for (const [path, binding] of scaffoldBindings.entries()) {
    if (scaffoldIds(binding.getRoots()).has(nodeId)) {
      const f = vault.getFileByPath(path);
      locs.push({ path, label: `${f ? f.basename : path} (Storyline)`, kind: "scaffold" });
    }
  }

  // Also include unmounted `.md` Scaffolds that have a persisted mirror link to `nodeId`.
  for (const [path, entries] of savedScaffoldMirrors.entries()) {
    if (scaffoldBindings.has(path)) continue;
    if (entries.some((e) => e.id === nodeId)) {
      const f = vault.getFileByPath(path);
      if (f) locs.push({ path, label: `${f.basename} (Storyline)`, kind: "scaffold" });
    }
  }

  return locs;
}

/** Workflowy mirror count for `nodeId` (2+ renders the diamond ◆ bullet). */
export function getMirrorCount(nodeId: NodeId): number {
  return mirrorCounts().get(nodeId) ?? 0;
}

/** Open a quick-jump picker showing every location where `nodeId` is mirrored ("See them"). */
export function showMirrorLocations(nodeId: NodeId): void {
  const locs = getMirrorLocations(nodeId);
  if (locs.length === 0) {
    notice("연결된 미러 위치가 없습니다.");
    return;
  }
  openSuggest({
    placeholder: `미러 위치 (${locs.length}곳) — 선택하여 이동`,
    items: locs.map((loc) => ({
      id: loc.path,
      text: loc.label,
      note: loc.path,
      aux: loc.kind === "outline" ? "OUTLINE" : "STORYLINE",
    })),
    onChoose: (item) => {
      openFile(item.id, "tab");
    },
  });
}

function replaceMirroredNodesInTree(
  nodes: OutlineNode[],
  updatedById: Map<NodeId, OutlineNode>,
  syncChildren = true,
): { next: OutlineNode[]; changed: boolean } {
  let changed = false;
  const next = nodes.map((n) => {
    const incoming = updatedById.get(n.id);
    if (incoming) {
      // Compare structural content (excluding local fold state so each mirror can fold independently, per Workflowy spec).
      // When syncing between a `.md` Storyline (headings-only) and an `.outline` (which also contains body bullets),
      // `syncChildren` is false so heading title/note/completion stay live-synced without clobbering body child bullets.
      const incomingSerialized = JSON.stringify({
        text: incoming.text,
        note: incoming.note,
        nodeType: incoming.nodeType,
        isCompleted: incoming.isCompleted,
        ...(syncChildren ? { children: incoming.children } : {}),
      });
      const currentSerialized = JSON.stringify({
        text: n.text,
        note: n.note,
        nodeType: n.nodeType,
        isCompleted: n.isCompleted,
        ...(syncChildren ? { children: n.children } : {}),
      });
      if (incomingSerialized !== currentSerialized) {
        changed = true;
        return syncChildren
          ? {
              ...cloneSubtreePreserveIds(incoming),
              isFolded: n.isFolded,
            }
          : {
              ...n,
              text: incoming.text,
              note: incoming.note,
              nodeType: incoming.nodeType,
              isCompleted: incoming.isCompleted,
              updatedAt: incoming.updatedAt,
            };
      }
      return n;
    }
    if (n.children.length) {
      const childRes = replaceMirroredNodesInTree(n.children, updatedById, syncChildren);
      if (childRes.changed) {
        changed = true;
        return { ...n, children: childRes.next };
      }
    }
    return n;
  });
  return { next, changed };
}

/**
 * Propagate edits from `sourcePath` to every other `.outline` file and mounted `.md` Storyline
 * that mirrors any node in `sourceRoots`.
 */
export function propagateMirrorUpdate(sourcePath: string, sourceRoots: OutlineNode[]): void {
  if (propagating) return;
  propagating = true;
  try {
    const sourceMap = collectNodesById(sourceRoots);
    if (sourceMap.size === 0) return;
    const sourceIsMd = sourcePath.endsWith(".md");

    // 1. Sync to all other `.outline` files in the vault.
    for (const f of vault.getFiles()) {
      if (f.extension !== "outline" || f.path === sourcePath) continue;
      // Most files share no bullet with the edited one: skip them without reading.
      const ids = outlineIds(f);
      let shared = false;
      for (const id of sourceMap.keys()) if (ids.has(id)) { shared = true; break; }
      if (!shared) continue;
      const { project } = readOutlineText(vault.read(f), f.basename);
      if (!project) continue;
      const res = replaceMirroredNodesInTree(project.rootNodes, sourceMap, !sourceIsMd);
      if (res.changed) {
        const updatedText = writeOutlineText(
          { ...project, rootNodes: res.next, updatedAt: Date.now() },
          f.basename,
        );
        vault.modify(f, updatedText);
      }
    }

    // 2. Sync to all other mounted `.md` Storyline sidebars.
    for (const [path, binding] of scaffoldBindings.entries()) {
      if (path === sourcePath) continue;
      const res = replaceMirroredNodesInTree(binding.getRoots(), sourceMap, sourceIsMd);
      if (res.changed) {
        binding.applyRoots(res.next);
      }
    }
  } finally {
    propagating = false;
    emitChange();
  }
}

/** Detach a mirrored node inside `roots` by giving it (and its subtree) fresh IDs. */
export function detachMirrorInTree(nodes: OutlineNode[], nodeId: NodeId): { next: OutlineNode[]; detached: boolean } {
  let detached = false;
  const next = nodes.map((n) => {
    if (n.id === nodeId) {
      detached = true;
      return cloneSubtreeFreshIds(n);
    }
    if (n.children.length) {
      const res = detachMirrorInTree(n.children, nodeId);
      if (res.detached) {
        detached = true;
        return { ...n, children: res.next };
      }
    }
    return n;
  });
  return { next, detached };
}

/** Insert `inserted` nodes into `roots` at `(targetId, position)`. */
export function insertNodesIntoTree(
  roots: OutlineNode[],
  inserted: OutlineNode[],
  targetId: NodeId | null,
  position: DropPosition,
): OutlineNode[] {
  if (!targetId) {
    return [...roots, ...inserted];
  }

  let placed = false;
  const walk = (list: OutlineNode[]): OutlineNode[] => {
    const out: OutlineNode[] = [];
    for (const n of list) {
      if (n.id === targetId) {
        placed = true;
        if (position === "before") {
          out.push(...inserted, n);
        } else if (position === "after") {
          out.push(n, ...inserted);
        } else if (position === "inside-start") {
          out.push({ ...n, isFolded: false, children: [...inserted, ...n.children] });
        } else {
          out.push({ ...n, isFolded: false, children: [...n.children, ...inserted] });
        }
      } else if (n.children.length) {
        out.push({ ...n, children: walk(n.children) });
      } else {
        out.push(n);
      }
    }
    return out;
  };

  const next = walk(roots);
  return placed ? next : [...next, ...inserted];
}

/**
 * Show the Workflowy Mirror vs Copy choice menu right at the drop cursor,
 * or immediately insert as copy if `altKey` was held.
 */
export function promptExternalOutlineDrop(opts: {
  nodes: OutlineNode[];
  meta: { altKey: boolean; clientX: number; clientY: number };
  onInsert: (preparedNodes: OutlineNode[], mode: "mirror" | "copy") => void;
}) {
  const { nodes, meta, onInsert } = opts;

  if (meta.altKey) {
    onInsert(nodes.map(cloneSubtreeFreshIds), "copy");
    notice("불릿을 독립 복제했습니다.");
    return;
  }

  openMenu(
    { x: meta.clientX, y: meta.clientY },
    [
      { heading: "불릿 놓기 방식 (Workflowy)" },
      {
        title: "◆ 미러로 연결 (실시간 양방향 동기화)",
        onClick: () => {
          onInsert(nodes.map(cloneSubtreePreserveIds), "mirror");
          emitChange();
          notice("미러(◆)로 연결되었습니다. 어느 쪽을 고쳐도 함께 동기화됩니다.");
        },
      },
      {
        title: "● 복제 (독립 복사)",
        onClick: () => {
          onInsert(nodes.map(cloneSubtreeFreshIds), "copy");
          notice("독립된 불릿으로 복제했습니다.");
        },
      },
    ],
  );
}
