import { createDefaultProject, generateNodeId, type OutlineNode, type Project } from "@vibe/outliner/core";
import { dirname, joinPath } from "@just-demo/vault";
import { createStore, vault } from "../app/store";
import { OUTLINE_EXTENSION, readOutlineText, writeOutlineText } from "../outline/outline-document";

export interface SlotRevision {
  id: string;
  prompt: string;
  draftText: string;
  citation?: string;
  createdAt: number;
}

export interface NoteAttachment {
  id: string;
  kind: "image" | "pdf" | "link" | "file";
  target: string;
  name: string;
  /** Whether this attachment is checked for AI context generation (defaults to true) */
  included?: boolean;
}

export interface InlinePromptRef {
  id: string;
  kind: "bullet" | "image" | "pdf" | "md" | "outline" | "link" | "quote";
  target: string;
  label: string;
  detail?: string;
}

export const INLINE_REF_RE = /@\[([^\]]+)\]\(ref:([^)]+)\)/g;

export function parseInlineRefIds(memo: string): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  const re = new RegExp(INLINE_REF_RE.source, "g");
  while ((m = re.exec(memo)) !== null) {
    const id = m[2];
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

export function stripInlineRefTokens(memo: string): string {
  return memo.replace(INLINE_REF_RE, "$1");
}

export interface NoteSubMemo {
  id: string;
  title: string;
  body: string;
  included?: boolean;
}

export interface NoteClipItem {
  id: string;
  kind: "highlight" | "capture" | "bullet" | "link";
  title: string;
  excerpt?: string;
  path?: string;
  url?: string;
  page?: number;
  sourceRef?: string;
  thumbnailDataUrl?: string;
  /** Original Library item id when picked from Library, keeping captures distinct from full source files */
  libraryItemId?: string;
}

export interface SlotMemoRecord {
  id: string;
  pagePath: string;
  lineNo: number;
  /** Snippet on that line so we can re-anchor even if lines shift slightly */
  anchorSnippet: string;
  title: string;
  memo: string;
  /** Inline `@[label](ref:id)` reference metadata embedded inside `memo` */
  inlineRefs?: Record<string, InlinePromptRef>;
  /** Sub-memos created inside the expanded Notes panel (legacy) */
  subMemos?: NoteSubMemo[];
  /** Whether all sources are temporarily disabled via Jenni's `소스 비활성화` toggle */
  sourcesDisabled?: boolean;
  /** Real @vibe/outliner tree for this note (supports nesting, drag-drop from other outlines, & todo checkboxes) */
  outlineNodes?: OutlineNode[];
  /** Bullet indices unchecked from AI generation context (legacy fallback) */
  excludedBulletIndices?: number[];
  /** Source keys unchecked in the NotebookLM-style source checklist for this Note */
  excludedSourceKeys?: string[];
  sources: string[];
  /** Freeform highlights, area captures, and outline bullet clips dropped or added to this Context card */
  clips?: NoteClipItem[];
  attachments?: NoteAttachment[];
  outlinePath: string;
  outlineNodeId: string;
  revisions: SlotRevision[];
  /** True when the user marked this note as completed (hides inline footnote & moves to history) */
  resolved?: boolean;
  resolvedAt?: number;
  updatedAt: number;
}

interface SlotMemoStoreState {
  slots: SlotMemoRecord[];
  activeSlotId: string | null;
  activeAnchorRect: { top: number; left: number; right: number; bottom: number } | null;
}

const STORAGE_KEY = "vibe:slot-memos-v1";

function loadPersistedSlots(): SlotMemoRecord[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SlotMemoRecord[]) : [];
  } catch {
    return [];
  }
}

function persistSlots(slots: SlotMemoRecord[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(slots));
  } catch {
    /* ignore quota errors */
  }
}

export const slotMemoStore = createStore<SlotMemoStoreState>({
  slots: loadPersistedSlots(),
  activeSlotId: null,
  activeAnchorRect: null,
});

function setSlots(next: SlotMemoRecord[]) {
  slotMemoStore.set({ slots: next });
  persistSlots(next);
}

/**
 * Notes are strictly isolated per page (`pagePath`) and NEVER migrated from or synced to `.outline` files.
 */
export function hydrateSlotsFromOutline(_docPath: string) {
  return;
}

/** Find a saved slot memo for a line by exact line number OR by matching generated/anchor text. */
export function findSlotForLine(
  pagePath: string,
  lineNo: number,
  lineText: string,
): SlotMemoRecord | null {
  const pageSlots = slotMemoStore.get().slots.filter((s) => s.pagePath === pagePath && !s.resolved);
  const byLine = pageSlots.find((s) => s.lineNo === lineNo);
  if (byLine) return byLine;
  const trimmed = lineText.trim();
  if (trimmed.length >= 6) {
    const byText = pageSlots.find((s) => {
      if (s.anchorSnippet && s.anchorSnippet.length >= 6 && trimmed.includes(s.anchorSnippet.slice(0, 20))) {
        return true;
      }
      return s.revisions.some((r) => r.draftText.length >= 8 && trimmed.includes(r.draftText.slice(0, 20)));
    });
    if (byText) return byText;
  }
  return null;
}

/**
 * Find ALL unresolved notes belonging to any block covered by `[startLine..endLine]`
 * or whose anchor/draft text appears within `selectedText` (block-unit multi-note aggregation).
 */
export function findSlotsInRange(
  pagePath: string,
  startLine: number,
  endLine: number,
  selectedText: string,
): SlotMemoRecord[] {
  const pageSlots = slotMemoStore.get().slots.filter((s) => s.pagePath === pagePath && !s.resolved);
  const lo = Math.min(startLine, endLine);
  const hi = Math.max(startLine, endLine);
  const trimmed = selectedText.trim();
  const matched: SlotMemoRecord[] = [];
  for (const s of pageSlots) {
    const inLineRange = lo > 0 && s.lineNo >= lo && s.lineNo <= hi;
    const inText =
      trimmed.length >= 4 &&
      ((s.anchorSnippet && s.anchorSnippet.length >= 6 && trimmed.includes(s.anchorSnippet.slice(0, 20))) ||
        s.revisions.some((r) => r.draftText.length >= 8 && trimmed.includes(r.draftText.slice(0, 20))));
    if (inLineRange || inText) matched.push(s);
  }
  return matched;
}

/**
 * Find the document's linked `.outline` scaffold (frontmatter `scaffold:` or same-folder `.outline`),
 * or lazily create `_notes/<docBasename>.outline` (just like Obsidian's attachment folder).
 */
export function resolveOrCreateOutlineForDoc(docPath: string): string {
  const file = docPath ? vault.getFileByPath(docPath) : null;
  const folder = file ? dirname(file.path) : "";
  const docBase = file ? file.basename : "문서 메모";

  // 1) Check frontmatter `scaffold:` link if markdown
  if (file) {
    const content = vault.read(file);
    const m = content.match(/^scaffold:\s*["']?\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/m);
    if (m?.[1]) {
      const target = m[1].trim();
      const direct = vault.getFileByPath(target) ?? vault.getFileByPath(joinPath(folder, target));
      if (direct && direct.extension === OUTLINE_EXTENSION) return direct.path;
      const byName = vault
        .getFiles()
        .find((f) => f.extension === OUTLINE_EXTENSION && (f.name === target || f.basename === target));
      if (byName) return byName.path;
    }
  }

  // 2) Check existing `.outline` in the same folder
  const sibling = vault
    .getFiles()
    .find((f) => f.extension === OUTLINE_EXTENSION && dirname(f.path) === folder);
  if (sibling) return sibling.path;

  // 3) Create `_notes/<docBase>.outline` (auto-archived memo outline)
  const notesDir = folder ? joinPath(folder, "_notes") : "_notes";
  const targetPath = joinPath(notesDir, `${docBase}.${OUTLINE_EXTENSION}`);
  const existing = vault.getFileByPath(targetPath);
  if (existing) return existing.path;

  if (!vault.getAbstractFileByPath(notesDir)) {
    try {
      vault.createFolder(notesDir);
    } catch {
      /* folder may already exist */
    }
  }
  const project = createDefaultProject(`${docBase} 메모`);
  project.rootNodes = [];
  const created = vault.create(targetPath, writeOutlineText(project, `${docBase} 메모`));
  return created.path;
}

function buildOutlineNodeFromSlot(slot: SlotMemoRecord): OutlineNode {
  const now = Date.now();
  const children: OutlineNode[] = [];

  for (const src of slot.sources) {
    children.push({
      id: generateNodeId(),
      text: `참고 자료: [[${src}]]`,
      children: [],
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const rev of slot.revisions) {
    children.push({
      id: generateNodeId(),
      text: `${rev.prompt ? `지시: ${rev.prompt}` : "초안 생성"} → ${rev.draftText.slice(0, 72)}${rev.draftText.length > 72 ? "…" : ""}`,
      note: rev.citation ? `${rev.draftText} ${rev.citation}` : rev.draftText,
      children: [],
      createdAt: rev.createdAt,
      updatedAt: rev.createdAt,
    });
  }

  return {
    id: slot.outlineNodeId,
    text: slot.title,
    note: slot.memo.trim() || undefined,
    children,
    createdAt: slot.updatedAt,
    updatedAt: now,
  };
}

function replaceNodeById(nodes: OutlineNode[], nextNode: OutlineNode): { nodes: OutlineNode[]; found: boolean } {
  let found = false;
  const next = nodes.map((n) => {
    if (n.id === nextNode.id) {
      found = true;
      return nextNode;
    }
    if (n.children.length > 0) {
      const sub = replaceNodeById(n.children, nextNode);
      if (sub.found) {
        found = true;
        return { ...n, children: sub.nodes };
      }
    }
    return n;
  });
  return { nodes: next, found };
}

function syncSlotToOutlineFile(_slot: SlotMemoRecord) {
  // Notes stay strictly independent on their own page and never write back into `.outline` files.
  return;
}

export function saveSlotMemo(params: {
  pagePath: string;
  lineNo: number;
  anchorSnippet: string;
  memo: string;
  sources: string[];
  prompt: string;
  draftText: string;
  citation?: string;
  outlineNodeId?: string;
}): SlotMemoRecord {
  const cur = slotMemoStore.get().slots;
  const existing =
    cur.find((s) => s.pagePath === params.pagePath && s.lineNo === params.lineNo) ??
    findSlotForLine(params.pagePath, params.lineNo, params.anchorSnippet);
  const now = Date.now();
  const rev: SlotRevision = {
    id: `rev-${now}-${Math.random().toString(36).slice(2, 6)}`,
    prompt: params.prompt,
    draftText: params.draftText,
    citation: params.citation,
    createdAt: now,
  };

  if (existing) {
    const mergedSources = [...new Set([...existing.sources, ...params.sources])];
    const nextRecord: SlotMemoRecord = {
      ...existing,
      lineNo: params.lineNo,
      anchorSnippet: params.anchorSnippet || existing.anchorSnippet,
      memo: params.memo || existing.memo,
      sources: mergedSources,
      revisions: [...existing.revisions, rev],
      updatedAt: now,
    };
    setSlots(cur.map((s) => (s.id === existing.id ? nextRecord : s)));
    syncSlotToOutlineFile(nextRecord);
    return nextRecord;
  }

  const outlinePath = params.pagePath;
  const cleanTitleSeed =
    stripInlineRefTokens(params.memo)
      .split("\n")
      .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
      .find(Boolean) ??
    params.sources[0] ??
    `L${params.lineNo} 빈칸 메모`;
  const title =
    cleanTitleSeed.length > 36 ? `${cleanTitleSeed.slice(0, 34)}…` : cleanTitleSeed;

  const created: SlotMemoRecord = {
    id: `slot-${now}-${Math.random().toString(36).slice(2, 6)}`,
    pagePath: params.pagePath,
    lineNo: params.lineNo,
    anchorSnippet: params.anchorSnippet,
    title,
    memo: params.memo,
    sources: [...new Set(params.sources)],
    outlinePath,
    outlineNodeId: params.outlineNodeId || generateNodeId(),
    revisions: [rev],
    updatedAt: now,
  };

  setSlots([...cur, created]);
  syncSlotToOutlineFile(created);
  return created;
}

export function updateSlotMemoFields(
  slotId: string,
  patch: Partial<
    Pick<
      SlotMemoRecord,
      "memo" | "sources" | "clips" | "anchorSnippet" | "attachments" | "excludedBulletIndices" | "excludedSourceKeys" | "outlineNodes" | "subMemos" | "sourcesDisabled" | "inlineRefs"
    >
  >,
) {
  const cur = slotMemoStore.get().slots;
  let updatedRecord: SlotMemoRecord | null = null;
  const next = cur.map((s) => {
    if (s.id !== slotId) return s;
    updatedRecord = { ...s, ...patch, updatedAt: Date.now() };
    return updatedRecord;
  });
  setSlots(next);
  if (updatedRecord) syncSlotToOutlineFile(updatedRecord);
}

export function appendSlotRevision(
  slotId: string,
  rev: Omit<SlotRevision, "id" | "createdAt">,
): SlotMemoRecord | null {
  const cur = slotMemoStore.get().slots;
  let updatedRecord: SlotMemoRecord | null = null;
  const now = Date.now();
  const next = cur.map((s) => {
    if (s.id !== slotId) return s;
    updatedRecord = {
      ...s,
      revisions: [
        ...s.revisions,
        {
          ...rev,
          id: `rev-${now}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: now,
        },
      ],
      updatedAt: now,
    };
    return updatedRecord;
  });
  setSlots(next);
  if (updatedRecord) syncSlotToOutlineFile(updatedRecord);
  return updatedRecord;
}

export function openSlotMemoPopover(
  slotId: string,
  rect: { top: number; left: number; right: number; bottom: number },
) {
  slotMemoStore.set({ activeSlotId: slotId, activeAnchorRect: rect });
}

export function closeSlotMemoPopover() {
  slotMemoStore.set({ activeSlotId: null, activeAnchorRect: null });
}

export function resolveSlotMemo(slotId: string, resolved = true) {
  const state = slotMemoStore.get();
  const now = Date.now();
  const next = state.slots.map((s) =>
    s.id === slotId
      ? { ...s, resolved, resolvedAt: resolved ? now : undefined, updatedAt: now }
      : s,
  );
  slotMemoStore.set({
    slots: next,
    activeSlotId: resolved && state.activeSlotId === slotId ? null : state.activeSlotId,
  });
  persistSlots(next);
}

export function deleteSlotMemo(slotId: string) {
  const cur = slotMemoStore.get().slots;
  setSlots(cur.filter((s) => s.id !== slotId));
}

export function clearSlotsForPath(pagePath: string) {
  const cur = slotMemoStore.get().slots;
  const next = cur.filter((s) => s.pagePath !== pagePath);
  if (next.length !== cur.length) setSlots(next);
}

/**
 * Clone Sticky Notes (`SlotMemoRecord`) attached to extracted bullets/sections
 * from `sourcePath` into a newly created dedicated file `targetPath`,
 * remapping `lineNo` (for `.md` targets) and `outlineNodeId` (for `.outline` targets).
 */
export function cloneSlotMemosToTarget(params: {
  sourcePath: string;
  targetPath: string;
  sourceLineRange?: { from: number; to: number };
  sourceNodeIds?: Set<string>;
  nodeIdMap?: Map<string, string>;
  targetMdText?: string;
  extractedText?: string;
  /** Parsed target outline nodes (for mapping `.md` sticky notes to exact child bullet IDs) */
  targetNodes?: Array<{ id: string; text: string; sourceLine?: number }>;
}): number {
  const {
    sourcePath,
    targetPath,
    sourceLineRange,
    sourceNodeIds,
    nodeIdMap,
    targetMdText,
    extractedText,
    targetNodes,
  } = params;
  if (!sourcePath || !targetPath || sourcePath === targetPath) return 0;

  const cur = slotMemoStore.get().slots;
  const candidates = cur.filter((s) => s.pagePath === sourcePath && !s.resolved);
  if (candidates.length === 0) return 0;

  const stripMd = (raw: string) =>
    raw
      .replace(/^\s*[-*+•]\s+/, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/[*`]+/g, "")
      .replace(/\[[\d\s.,\-–]+\]/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const textPool = stripMd(extractedText ?? targetMdText ?? "");
  const matched = candidates.filter((s) => {
    if (sourceNodeIds && s.outlineNodeId && sourceNodeIds.has(s.outlineNodeId)) return true;
    if (
      sourceLineRange &&
      s.lineNo >= sourceLineRange.from &&
      s.lineNo <= sourceLineRange.to
    ) {
      return true;
    }
    if (textPool.length >= 6) {
      const anchor = stripMd(s.anchorSnippet || "");
      if (anchor.length >= 6 && textPool.includes(anchor.slice(0, 18))) return true;
      if (
        s.revisions.some((r) => {
          const d = stripMd(r.draftText || "");
          return d.length >= 8 && textPool.includes(d.slice(0, 18));
        })
      ) {
        return true;
      }
    }
    return false;
  });

  if (matched.length === 0) return 0;

  const targetLines = targetMdText ? targetMdText.split("\n") : [];
  const findTargetLine = (s: SlotMemoRecord): number => {
    if (targetLines.length === 0) return 1;
    const anchor = stripMd(s.anchorSnippet || "");
    const latestDraft = stripMd(
      [...s.revisions].reverse().find((r) => r.draftText.trim().length >= 6)?.draftText ?? "",
    );
    const needles = [anchor.slice(0, 18), latestDraft.slice(0, 18)].filter((x) => x.length >= 6);
    for (const needle of needles) {
      const idx = targetLines.findIndex((ln) => stripMd(ln).includes(needle));
      if (idx >= 0) return idx + 1;
    }
    if (sourceLineRange) {
      const rel = Math.max(0, s.lineNo - sourceLineRange.from);
      return Math.min(targetLines.length, Math.max(1, rel + 1));
    }
    return 1;
  };

  const findTargetNodeId = (s: SlotMemoRecord): string => {
    const mapped = nodeIdMap?.get(s.outlineNodeId);
    if (mapped && (!targetNodes || targetNodes.some((tn) => tn.id === mapped))) return mapped;
    if (targetNodes && targetNodes.length > 0) {
      const byLine = targetNodes.find((tn) => tn.sourceLine !== undefined && tn.sourceLine === s.lineNo);
      if (byLine) return byLine.id;
      const anchor = stripMd(s.anchorSnippet || "");
      const latestDraft = stripMd(
        [...s.revisions].reverse().find((r) => r.draftText.trim().length >= 6)?.draftText ?? "",
      );
      const needles = [anchor.slice(0, 18), latestDraft.slice(0, 18)].filter((x) => x.length >= 6);
      for (const needle of needles) {
        const byText = targetNodes.find((tn) => stripMd(tn.text).includes(needle));
        if (byText) return byText.id;
      }
      return targetNodes[0].id;
    }
    return s.outlineNodeId;
  };

  const now = Date.now();
  const cloned: SlotMemoRecord[] = matched.map((s, idx) => ({
    ...s,
    id: `slot-ext-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    pagePath: targetPath,
    outlinePath: targetPath,
    lineNo: findTargetLine(s),
    outlineNodeId: findTargetNodeId(s),
    revisions: s.revisions.map((r, rIdx) => ({
      ...r,
      id: `rev-ext-${now}-${idx}-${rIdx}`,
    })),
    sources: [...s.sources],
    clips: s.clips ? s.clips.map((c) => ({ ...c })) : undefined,
    attachments: s.attachments ? s.attachments.map((a) => ({ ...a })) : undefined,
    updatedAt: now,
  }));

  setSlots([...cur, ...cloned]);
  return cloned.length;
}

// Keep Context memos attached to a document when the file or its parent folder is renamed.
queueMicrotask(() => {
  vault.subscribe((ev) => {
    if (ev.type !== "rename") return;
    const oldPath = ev.oldPath;
    const newPath = ev.file.path;
    if (!oldPath || !newPath || oldPath === newPath) return;
    const cur = slotMemoStore.get().slots;
    let changed = false;
    const next = cur.map((s) => {
      const mappedPage =
        s.pagePath === oldPath
          ? newPath
          : s.pagePath.startsWith(`${oldPath}/`)
            ? `${newPath}${s.pagePath.slice(oldPath.length)}`
            : s.pagePath;
      if (mappedPage === s.pagePath) return s;
      changed = true;
      return { ...s, pagePath: mappedPage };
    });
    if (changed) setSlots(next);
  });
});
