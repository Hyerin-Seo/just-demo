import { VaultError } from "./errors";
import {
  basename,
  dirname,
  extname,
  isSameOrDescendant,
  joinPath,
  naturalCompare,
  normalizePath,
  stem,
  validateName,
} from "./path";
import {
  parseFrontMatter,
  parseHeadings,
  parseLinks,
  parseTags,
  stringifyFrontMatter,
  type FrontMatter,
  type HeadingRef,
  type LinkRef,
  type TagRef,
} from "./markdown-meta";

export interface FileStat {
  ctime: number;
  mtime: number;
  size: number;
}

abstract class TAbstractFile {
  path: string;
  parent: TFolder | null;
  constructor(path: string, parent: TFolder | null) {
    this.path = path;
    this.parent = parent;
  }
  get name(): string {
    return basename(this.path);
  }
}

export class TFile extends TAbstractFile {
  readonly kind = "file" as const;
  stat: FileStat;
  constructor(path: string, parent: TFolder | null, stat: FileStat) {
    super(path, parent);
    this.stat = stat;
  }
  get basename(): string {
    return stem(this.path);
  }
  get extension(): string {
    return extname(this.path);
  }
}

export class TFolder extends TAbstractFile {
  readonly kind = "folder" as const;
  children: Array<TFile | TFolder> = [];
  isRoot(): boolean {
    return this.path === "";
  }
}

export type TEntry = TFile | TFolder;

export type VaultEvent =
  | { type: "create"; file: TEntry }
  | { type: "modify"; file: TFile; origin: "local" | "external" }
  | { type: "delete"; file: TEntry; path: string }
  | { type: "rename"; file: TEntry; oldPath: string };

export interface RenameResult {
  oldPath: string;
  newPath: string;
  /** Every path that changed (the entry itself and, for folders, its descendants). */
  affected: Array<{ oldPath: string; newPath: string }>;
  rewrittenFiles: string[];
  totalLinkUpdates: number;
}

export interface VaultSnapshot {
  name: string;
  folders: string[];
  files: Array<{ path: string; content: string; ctime: number; mtime: number }>;
}

export interface VaultOptions {
  name?: string;
  clock?: () => number;
  /** Folders hidden from the user tree (contract: isSystemPath). */
  systemFolders?: string[];
  readonly?: boolean;
}

const TRASH = ".trash";

interface FileMeta {
  content: string;
  text?: string | null;
  links?: LinkRef[];
  headings?: HeadingRef[];
  tags?: TagRef[];
}

/**
 * In-memory vault with Obsidian's Vault + FileManager semantics:
 * hidden system folders, link-preserving rename, .trash, front matter editing,
 * and a small metadata cache (links, backlinks, headings, tags).
 */
export class Vault {
  /** The vault name (Obsidian: its folder name). Changes only through "Rename vault...". */
  name: string;
  private readonly clock: () => number;
  private readonly systemFolders: string[];
  private readonly readonly: boolean;
  private readonly entries = new Map<string, TEntry>();
  private readonly contents = new Map<string, string>();
  private readonly extractors = new Map<string, (content: string) => string>();
  private readonly listeners = new Set<(e: VaultEvent) => void>();
  private readonly root: TFolder;
  /** Links, headings and tags per file, parsed once per content. */
  private meta = new WeakMap<TFile, FileMeta>();
  /** Results that only depend on which files exist; dropped when one is added, moved or removed. */
  private files: TFile[] | null = null;
  private readonly resolved = new Map<string, TFile | null>();
  /** Bumps on every change; handy for React external-store snapshots. */
  version = 0;

  constructor(opts: VaultOptions = {}) {
    this.name = opts.name ?? "Vault";
    this.clock = opts.clock ?? (() => Date.now());
    this.systemFolders = opts.systemFolders ?? [TRASH, ".obsidian", ".git"];
    this.readonly = opts.readonly ?? false;
    this.root = new TFolder("", null);
    this.entries.set("", this.root);
  }

  /* ---------------- events ---------------- */

  subscribe(listener: (e: VaultEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private structureChanged() {
    this.files = null;
    this.resolved.clear();
  }

  private emit(e: VaultEvent) {
    this.version++;
    for (const l of [...this.listeners]) l(e);
  }

  /* ---------------- lookup ---------------- */

  getRoot(): TFolder {
    return this.root;
  }

  getAbstractFileByPath(path: string): TEntry | null {
    let p: string;
    try {
      p = normalizePath(path);
    } catch {
      return null;
    }
    return this.entries.get(p) ?? null;
  }

  getFileByPath(path: string): TFile | null {
    const e = this.getAbstractFileByPath(path);
    return e && e.kind === "file" ? e : null;
  }

  getFolderByPath(path: string): TFolder | null {
    const e = this.getAbstractFileByPath(path);
    return e && e.kind === "folder" ? e : null;
  }

  isSystemPath(path: string): boolean {
    const p = normalizePath(path);
    return this.systemFolders.some((f) => isSameOrDescendant(p, f));
  }

  /** User-visible files (system folders excluded). */
  getFiles(): TFile[] {
    if (!this.files) {
      this.files = [];
      for (const e of this.entries.values()) if (e.kind === "file" && !this.isSystemPath(e.path)) this.files.push(e);
    }
    return [...this.files];
  }

  getMarkdownFiles(): TFile[] {
    return this.getFiles().filter((f) => f.extension === "md");
  }

  getAllFolders(includeRoot = false): TFolder[] {
    const out: TFolder[] = [];
    for (const e of this.entries.values())
      if (e.kind === "folder" && !this.isSystemPath(e.path) && (includeRoot || e.path !== "")) out.push(e);
    return out;
  }

  /** Children of a folder as the user sees them (system folders hidden). */
  listChildren(folder: TFolder = this.root): TEntry[] {
    return folder.children.filter((c) => !this.isSystemPath(c.path));
  }

  /* ---------------- read / write ---------------- */

  private requireFile(fileOrPath: TFile | string): TFile {
    const f = typeof fileOrPath === "string" ? this.getAbstractFileByPath(fileOrPath) : fileOrPath;
    if (!f) throw new VaultError("FS_FILE_NOT_FOUND", `File not found: ${String(fileOrPath)}`);
    if (f.kind !== "file") throw new VaultError("FS_IS_A_DIRECTORY", `Is a folder: ${f.path}`);
    return f;
  }

  private requireEntry(entryOrPath: TEntry | string): TEntry {
    const e = typeof entryOrPath === "string" ? this.getAbstractFileByPath(entryOrPath) : entryOrPath;
    if (!e || !this.entries.has(e.path)) throw new VaultError("FS_FILE_NOT_FOUND", `Not found: ${String(entryOrPath)}`);
    return e;
  }

  private guardWrite() {
    if (this.readonly) throw new VaultError("FS_READONLY", "Vault is read-only");
  }

  read(file: TFile | string): string {
    return this.contents.get(this.requireFile(file).path) ?? "";
  }

  create(path: string, content = ""): TFile {
    this.guardWrite();
    const p = normalizePath(path);
    if (!p) throw new VaultError("FS_INVALID_NAME", "Empty path");
    const nameErr = validateName(basename(p));
    if (nameErr) throw new VaultError("FS_INVALID_NAME", nameErr);
    if (this.entries.has(p)) throw new VaultError("FS_FILE_EXISTS", `Already exists: ${p}`);
    const parent = this.ensureFolder(dirname(p), true);
    const now = this.clock();
    const file = new TFile(p, parent, { ctime: now, mtime: now, size: content.length });
    this.entries.set(p, file);
    this.contents.set(p, content);
    parent.children.push(file);
    this.structureChanged();
    this.emit({ type: "create", file });
    return file;
  }

  createFolder(path: string): TFolder {
    this.guardWrite();
    const p = normalizePath(path);
    const existing = this.entries.get(p);
    if (existing) {
      if (existing.kind === "folder" && p !== "") throw new VaultError("FS_FILE_EXISTS", `Folder already exists: ${p}`);
      if (existing.kind === "file") throw new VaultError("FS_FILE_EXISTS", `A file exists at ${p}`);
      return existing as TFolder;
    }
    const nameErr = validateName(basename(p));
    if (nameErr && !this.isSystemPath(p)) throw new VaultError("FS_INVALID_NAME", nameErr);
    return this.ensureFolder(p, true);
  }

  private ensureFolder(path: string, emit: boolean): TFolder {
    const existing = this.entries.get(path);
    if (existing) {
      if (existing.kind !== "folder") throw new VaultError("FS_NOT_A_DIRECTORY", `Not a folder: ${path}`);
      return existing;
    }
    const parent = this.ensureFolder(dirname(path), emit);
    const folder = new TFolder(path, parent);
    this.entries.set(path, folder);
    parent.children.push(folder);
    if (emit) this.emit({ type: "create", file: folder });
    return folder;
  }

  modify(file: TFile | string, content: string, origin: "local" | "external" = "local"): void {
    this.guardWrite();
    const f = this.requireFile(file);
    if (this.contents.get(f.path) === content) return;
    this.contents.set(f.path, content);
    f.stat = { ...f.stat, mtime: this.clock(), size: content.length };
    this.emit({ type: "modify", file: f, origin });
  }

  /** Atomic read-modify-write. */
  process(file: TFile | string, fn: (data: string) => string): string {
    const f = this.requireFile(file);
    const next = fn(this.read(f));
    this.modify(f, next);
    return next;
  }

  /* ---------------- rename / move ---------------- */

  /**
   * Move or rename a file or folder. Links in other markdown files that pointed
   * at the moved entries are rewritten (Obsidian's "Automatically update internal links").
   */
  rename(entryOrPath: TEntry | string, newPath: string, opts: { updateLinks?: boolean } = {}): RenameResult {
    this.guardWrite();
    const entry = this.requireEntry(entryOrPath);
    if (entry.path === "") throw new VaultError("FS_INVALID_MOVE", "Cannot rename the vault root");
    const to = normalizePath(newPath);
    const from = entry.path;
    if (to === from) return { oldPath: from, newPath: to, affected: [], rewrittenFiles: [], totalLinkUpdates: 0 };
    const nameErr = validateName(basename(to));
    if (nameErr && !this.isSystemPath(to)) throw new VaultError("FS_INVALID_NAME", nameErr);
    if (entry.kind === "folder" && isSameOrDescendant(to, from))
      throw new VaultError("FS_INVALID_MOVE", "Cannot move a folder into itself or one of its subfolders");
    const clash = this.entries.get(to);
    // Allow pure case-change renames on the same entry.
    if (clash && clash !== entry) throw new VaultError("FS_FILE_EXISTS", `Destination already exists: ${to}`);
    const destParent = this.entries.get(dirname(to));
    if (!destParent) throw new VaultError("FS_FILE_NOT_FOUND", `Destination folder not found: ${dirname(to)}`);
    if (destParent.kind !== "folder") throw new VaultError("FS_NOT_A_DIRECTORY", `Not a folder: ${dirname(to)}`);

    // 1) Collect link occurrences that resolve to moved files, using the *old* layout.
    const movedFiles: TFile[] = [];
    if (entry.kind === "file") movedFiles.push(entry);
    else for (const e of this.entries.values()) if (e.kind === "file" && isSameOrDescendant(e.path, from)) movedFiles.push(e);
    const movedSet = new Set(movedFiles);
    const pending: Array<{ source: TFile; link: LinkRef; target: TFile }> = [];
    if (opts.updateLinks !== false) {
      for (const source of this.getMarkdownFiles()) {
        for (const link of parseLinks(this.read(source))) {
          if (!link.target) continue;
          const target = this.resolveLink(link.target, source.path);
          if (target && movedSet.has(target)) pending.push({ source, link, target });
        }
      }
    }

    // 2) Move the entries.
    const affected: Array<{ oldPath: string; newPath: string }> = [];
    const moves: TEntry[] = [];
    for (const e of this.entries.values()) if (isSameOrDescendant(e.path, from)) moves.push(e);
    moves.sort((a, b) => a.path.length - b.path.length);
    for (const e of moves) {
      const oldP = e.path;
      const newP = to + oldP.slice(from.length);
      this.entries.delete(oldP);
      if (e.kind === "file") {
        const c = this.contents.get(oldP) ?? "";
        this.contents.delete(oldP);
        this.contents.set(newP, c);
      }
      e.path = newP;
      affected.push({ oldPath: oldP, newPath: newP });
    }
    for (const e of moves) this.entries.set(e.path, e);
    this.structureChanged();
    entry.parent?.children.splice(entry.parent.children.indexOf(entry), 1);
    entry.parent = destParent as TFolder;
    (destParent as TFolder).children.push(entry);

    // 3) Rewrite links (sources may themselves have moved; their path is current now).
    const bySource = new Map<TFile, Array<{ link: LinkRef; target: TFile }>>();
    for (const p of pending) {
      const list = bySource.get(p.source) ?? [];
      list.push({ link: p.link, target: p.target });
      bySource.set(p.source, list);
    }
    const rewrittenFiles: string[] = [];
    let totalLinkUpdates = 0;
    for (const [source, list] of bySource) {
      let text = this.read(source);
      for (const { link, target } of [...list].sort((a, b) => b.link.targetFrom - a.link.targetFrom)) {
        let replacement: string;
        if (link.kind === "wiki") {
          const keepExt = /\.md$/i.test(link.target);
          replacement = this.generateLinkText(target, source.path, keepExt);
        } else {
          replacement = encodeURI(target.path).replace(/\(/g, "%28").replace(/\)/g, "%29");
        }
        text = text.slice(0, link.targetFrom) + replacement + text.slice(link.targetTo);
        totalLinkUpdates++;
      }
      if (text !== this.read(source)) {
        this.contents.set(source.path, text);
        source.stat = { ...source.stat, mtime: this.clock(), size: text.length };
        rewrittenFiles.push(source.path);
      }
    }

    this.emit({ type: "rename", file: entry, oldPath: from });
    for (const p of rewrittenFiles) {
      const f = this.getFileByPath(p);
      if (f) this.emit({ type: "modify", file: f, origin: "local" });
    }
    return { oldPath: from, newPath: to, affected, rewrittenFiles, totalLinkUpdates };
  }

  /** Move into a folder, keeping the name. */
  move(entryOrPath: TEntry | string, destFolder: TFolder | string): RenameResult {
    const entry = this.requireEntry(entryOrPath);
    const folderPath = typeof destFolder === "string" ? normalizePath(destFolder) : destFolder.path;
    return this.rename(entry, joinPath(folderPath, entry.name));
  }

  copy(entryOrPath: TEntry | string, newPath: string): TEntry {
    this.guardWrite();
    const entry = this.requireEntry(entryOrPath);
    const to = normalizePath(newPath);
    if (this.entries.has(to)) throw new VaultError("FS_FILE_EXISTS", `Destination already exists: ${to}`);
    if (entry.kind === "file") return this.create(to, this.read(entry));
    if (isSameOrDescendant(to, entry.path)) throw new VaultError("FS_INVALID_MOVE", "Cannot copy a folder into itself");
    const folder = this.createFolder(to);
    for (const child of [...entry.children]) this.copy(child, joinPath(to, child.name));
    return folder;
  }

  /* ---------------- delete / trash ---------------- */

  delete(entryOrPath: TEntry | string, opts: { recursive?: boolean } = {}): void {
    this.guardWrite();
    const entry = this.requireEntry(entryOrPath);
    if (entry.path === "") throw new VaultError("FS_INVALID_MOVE", "Cannot delete the vault root");
    if (entry.kind === "folder" && entry.children.length && !opts.recursive)
      throw new VaultError("FS_DIRECTORY_NOT_EMPTY", `Folder is not empty: ${entry.path}`);
    const doomed: TEntry[] = [];
    for (const e of this.entries.values()) if (isSameOrDescendant(e.path, entry.path)) doomed.push(e);
    for (const e of doomed) {
      this.entries.delete(e.path);
      this.contents.delete(e.path);
    }
    this.structureChanged();
    entry.parent?.children.splice(entry.parent.children.indexOf(entry), 1);
    const path = entry.path;
    this.emit({ type: "delete", file: entry, path });
  }

  /** Obsidian's "Move to Obsidian trash (.trash folder)". Returns the trash path. */
  trash(entryOrPath: TEntry | string): string {
    this.guardWrite();
    const entry = this.requireEntry(entryOrPath);
    const originalPath = entry.path;
    if (!this.entries.has(TRASH)) this.ensureFolder(TRASH, false);
    const target = this.getAvailablePathInFolder(TRASH, entry.kind === "file" ? stem(entry.path) : entry.name, entry.kind === "file" ? extname(entry.path) : "");
    // Move without rewriting links (links to trashed files become unresolved, like Obsidian).
    const affected: TEntry[] = [];
    for (const e of this.entries.values()) if (isSameOrDescendant(e.path, originalPath)) affected.push(e);
    affected.sort((a, b) => a.path.length - b.path.length);
    for (const e of affected) {
      const oldP = e.path;
      const newP = target + oldP.slice(originalPath.length);
      this.entries.delete(oldP);
      if (e.kind === "file") {
        this.contents.set(newP, this.contents.get(oldP) ?? "");
        this.contents.delete(oldP);
      }
      e.path = newP;
    }
    for (const e of affected) this.entries.set(e.path, e);
    this.structureChanged();
    entry.parent?.children.splice(entry.parent.children.indexOf(entry), 1);
    const trash = this.entries.get(TRASH) as TFolder;
    entry.parent = trash;
    trash.children.push(entry);
    this.emit({ type: "delete", file: entry, path: originalPath });
    return target;
  }

  listTrash(): TEntry[] {
    const trash = this.getFolderByPath(TRASH);
    return trash ? [...trash.children] : [];
  }

  /* ---------------- naming helpers ---------------- */

  /** "Untitled.md", then "Untitled 1.md", "Untitled 2.md"… (Obsidian numbering). */
  getAvailablePathInFolder(folderPath: string, base: string, ext: string): string {
    const dot = ext ? `.${ext}` : "";
    // Obsidian compares case-insensitively ("Photo.png" blocks "photo.png").
    const taken = (p: string) => this.getAbstractFileByPathInsensitive(p) !== null;
    let candidate = joinPath(folderPath, `${base}${dot}`);
    let n = 1;
    while (taken(candidate)) candidate = joinPath(folderPath, `${base} ${n++}${dot}`);
    return candidate;
  }

  getAbstractFileByPathInsensitive(path: string): TEntry | null {
    const exact = this.getAbstractFileByPath(path);
    if (exact) return exact;
    const wanted = normalizePath(path).toLowerCase();
    for (const [p, e] of this.entries) if (p.toLowerCase() === wanted) return e;
    return null;
  }

  /**
   * Where a new attachment goes — Obsidian's "Default location for new attachments"
   * (`attachmentFolderPath`): "/" or "" = vault root, "./" = same folder as the note,
   * "./name" = that subfolder next to the note, anything else = that folder. Missing folders are created.
   */
  getAvailablePathForAttachments(base: string, ext: string, sourcePath: string | null, attachmentFolderPath = "/"): string {
    let folder = attachmentFolderPath.trim();
    const sourceDir = sourcePath ? dirname(sourcePath) : "";
    if (folder === "." || folder === "./") folder = sourceDir;
    else if (folder.startsWith("./")) folder = joinPath(sourceDir, folder.slice(2));
    folder = normalizePath(folder === "/" ? "" : folder);
    const cleanBase = base.replace(/[\\/:*?"<>|#^[\]]/g, " ").trim().slice(0, 250) || "Untitled";
    if (folder) {
      const existing = this.getAbstractFileByPathInsensitive(folder);
      if (!existing) this.createFolder(folder);
      else if (existing.kind === "file") folder = "";
      else folder = existing.path;
    }
    return this.getAvailablePathInFolder(folder, cleanBase, ext);
  }

  /** Text used for links and tags of non-Markdown files (e.g. the bullets of an .outline file). */
  registerTextExtractor(extension: string, extract: (content: string) => string): void {
    this.extractors.set(extension.toLowerCase(), extract);
    this.meta = new WeakMap();
  }

  /** Files whose links count for backlinks and the graph: notes, plus any registered type. */
  getLinkSourceFiles(): TFile[] {
    return this.getFiles().filter((f) => f.extension === "md" || this.extractors.has(f.extension));
  }

  private metaText(f: TFile): string | null {
    if (f.extension === "md") return this.read(f);
    const extract = this.extractors.get(f.extension);
    if (!extract) return null;
    try {
      return extract(this.read(f));
    } catch {
      return "";
    }
  }

  /* ---------------- metadata cache ---------------- */

  /** Resolve a link target the way Obsidian does: exact path, then shortest-path basename match. */
  resolveLink(linktext: string, sourcePath = ""): TFile | null {
    const target = linktext.trim();
    if (!target) return sourcePath ? this.getFileByPath(sourcePath) : null;
    // Only the folder of the source matters, so every note in it shares the answer.
    const key = `${dirname(sourcePath)}\n${target}`;
    let file = this.resolved.get(key);
    if (file === undefined) this.resolved.set(key, (file = this.findLinkTarget(target, sourcePath)));
    return file;
  }

  private findLinkTarget(target: string, sourcePath: string): TFile | null {
    target = target.replace(/^\/+/, "");
    const tryPaths = [target, `${target}.md`];
    const srcDir = dirname(sourcePath);
    if (srcDir) tryPaths.push(joinPathSafe(srcDir, target), joinPathSafe(srcDir, `${target}.md`));
    for (const p of tryPaths) {
      if (!p) continue;
      const f = this.getFileByPath(p);
      if (f && !this.isSystemPath(f.path)) return f;
    }
    const wanted = target.toLowerCase();
    const wantedNoExt = wanted.replace(/\.md$/, "");
    let best: TFile | null = null;
    for (const f of this.getFiles()) {
      const p = f.path.toLowerCase();
      const hit =
        p === wanted ||
        p.endsWith("/" + wanted) ||
        (f.extension === "md" && (p.slice(0, -3) === wantedNoExt || p.slice(0, -3).endsWith("/" + wantedNoExt)));
      if (!hit) continue;
      if (!best) best = f;
      else {
        const sameDir = (x: TFile) => dirname(x.path) === srcDir;
        if (sameDir(f) && !sameDir(best)) best = f;
        else if (sameDir(f) === sameDir(best) && f.path.length < best.path.length) best = f;
      }
    }
    return best;
  }

  /** Shortest unambiguous wikilink text for `file` (Obsidian's default "Shortest path when possible"). */
  generateLinkText(file: TFile, _sourcePath = "", keepExtension = false): string {
    const isMd = file.extension === "md";
    const short = isMd && !keepExtension ? file.basename : file.name;
    const clashes = this.getFiles().filter((f) => f !== file && (isMd ? f.extension === "md" && f.basename.toLowerCase() === file.basename.toLowerCase() : f.name.toLowerCase() === file.name.toLowerCase()));
    if (!clashes.length) return short;
    return isMd && !keepExtension ? file.path.slice(0, -3) : file.path;
  }

  private metaOf(f: TFile): FileMeta {
    const content = this.read(f);
    let m = this.meta.get(f);
    if (!m || m.content !== content) this.meta.set(f, (m = { content }));
    return m;
  }

  /** The text links and tags are read from, or null for a type without any. */
  private linkText(f: TFile, m: FileMeta): string | null {
    if (m.text === undefined) m.text = this.metaText(f);
    return m.text;
  }

  /* The three below return the same array until the file changes: do not modify it. */

  getLinks(file: TFile | string): readonly LinkRef[] {
    const f = this.requireFile(file);
    const m = this.metaOf(f);
    if (!m.links) {
      const text = this.linkText(f, m);
      m.links = text === null ? [] : parseLinks(text);
    }
    return m.links;
  }

  getHeadings(file: TFile | string): readonly HeadingRef[] {
    const f = this.requireFile(file);
    const m = this.metaOf(f);
    return (m.headings ??= f.extension === "md" ? parseHeadings(m.content) : []);
  }

  getTags(file: TFile | string): readonly TagRef[] {
    const f = this.requireFile(file);
    const m = this.metaOf(f);
    if (!m.tags) {
      const text = this.linkText(f, m);
      m.tags = text === null ? [] : parseTags(text);
    }
    return m.tags;
  }

  getFrontMatter(file: TFile | string): FrontMatter | null {
    const f = this.requireFile(file);
    return parseFrontMatter(this.read(f))?.data ?? null;
  }

  /** Files that link to `file`, with how many times. */
  getBacklinks(file: TFile | string): Array<{ source: TFile; count: number }> {
    const target = this.requireFile(file);
    const out: Array<{ source: TFile; count: number }> = [];
    for (const src of this.getLinkSourceFiles()) {
      if (src === target) continue;
      let count = 0;
      for (const l of this.getLinks(src)) if (l.target && this.resolveLink(l.target, src.path) === target) count++;
      if (count) out.push({ source: src, count });
    }
    return out.sort((a, b) => naturalCompare(a.source.path, b.source.path));
  }

  /** Link targets that resolve to nothing, per source file. */
  getUnresolvedLinks(file: TFile | string): string[] {
    const f = this.requireFile(file);
    return this.getLinks(f)
      .filter((l) => l.target && !this.resolveLink(l.target, f.path))
      .map((l) => l.target);
  }

  getAllTags(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const f of this.getLinkSourceFiles()) for (const t of this.getTags(f)) counts.set(t.tag, (counts.get(t.tag) ?? 0) + 1);
    return counts;
  }

  /**
   * Edit YAML front matter only. The body after the closing "---" is preserved byte for byte;
   * the front matter block itself is re-serialised.
   */
  processFrontMatter(file: TFile | string, fn: (fm: FrontMatter) => void): void {
    const f = this.requireFile(file);
    this.process(f, (text) => {
      const parsed = parseFrontMatter(text);
      const data: FrontMatter = parsed ? { ...parsed.data } : {};
      fn(data);
      const body = parsed ? text.slice(parsed.range.end) : text;
      if (!Object.keys(data).length) return body;
      return stringifyFrontMatter(data) + body;
    });
  }

  /* ---------------- search ---------------- */

  /**
   * Obsidian-style search. Space-separated terms must all match (AND); `-term` excludes;
   * `"exact phrase"`; operators `file:` `path:` `tag:` `content:`. Plain terms match the file name or its text.
   */
  search(query: string, limit = 200): SearchResult[] {
    const terms = parseSearchQuery(query);
    if (!terms.length) return [];
    const out: SearchResult[] = [];
    const textual = (f: TFile) => f.extension === "md" || ["txt", "outline", "canvas", "base", "json", "css"].includes(f.extension);
    for (const f of this.getFiles()) {
      const content = textual(f) ? this.read(f) : "";
      const lower = content.toLowerCase();
      const tags = f.extension === "md" ? this.getTags(f).map((t) => t.tag.toLowerCase()) : [];
      const hit = (t: SearchTerm): boolean => {
        const v = t.value;
        switch (t.op) {
          case "file":
            return f.name.toLowerCase().includes(v);
          case "path":
            return f.path.toLowerCase().includes(v);
          case "tag": {
            const tag = v.replace(/^#/, "");
            return tags.some((x) => x === tag || x.startsWith(tag + "/"));
          }
          case "content":
            return lower.includes(v);
          default:
            return lower.includes(v) || f.name.toLowerCase().includes(v);
        }
      };
      if (!terms.every((t) => hit(t) !== t.negate)) continue;
      const lineTerms = terms.filter((t) => !t.negate && (t.op === "text" || t.op === "content"));
      const matches: SearchMatch[] = [];
      if (lineTerms.length && content) {
        content.split("\n").forEach((line, i) => {
          const l = line.toLowerCase();
          for (const t of lineTerms) {
            const at = l.indexOf(t.value);
            if (at !== -1) {
              matches.push({ line: i, text: line, from: at, length: t.value.length });
              break;
            }
          }
        });
      }
      out.push({ file: f, matches });
      if (out.length >= limit) break;
    }
    return out;
  }


  /* ---------------- persistence ---------------- */

  toSnapshot(): VaultSnapshot {
    const folders: string[] = [];
    const files: VaultSnapshot["files"] = [];
    for (const e of this.entries.values()) {
      if (e.path === "") continue;
      if (e.kind === "folder") folders.push(e.path);
      else files.push({ path: e.path, content: this.read(e), ctime: e.stat.ctime, mtime: e.stat.mtime });
    }
    return { name: this.name, folders, files };
  }

  static fromSnapshot(snapshot: VaultSnapshot, opts: Omit<VaultOptions, "name"> = {}): Vault {
    const v = new Vault({ ...opts, name: snapshot.name });
    for (const folder of [...snapshot.folders].sort((a, b) => a.length - b.length)) v.ensureFolder(normalizePath(folder), false);
    for (const f of snapshot.files) {
      const p = normalizePath(f.path);
      const parent = v.ensureFolder(dirname(p), false);
      const file = new TFile(p, parent, { ctime: f.ctime, mtime: f.mtime, size: f.content.length });
      v.entries.set(p, file);
      v.contents.set(p, f.content);
      parent.children.push(file);
    }
    v.version = 1;
    return v;
  }
}

function joinPathSafe(a: string, b: string): string {
  try {
    return joinPath(a, b);
  } catch {
    return "";
  }
}

export interface SearchMatch {
  line: number;
  text: string;
  /** Offset of the match in `text` and its length, for highlighting. */
  from: number;
  length: number;
}
export interface SearchResult {
  file: TFile;
  matches: SearchMatch[];
}
export interface SearchTerm {
  op: "text" | "file" | "path" | "tag" | "content";
  value: string;
  negate: boolean;
}

export function parseSearchQuery(query: string): SearchTerm[] {
  const out: SearchTerm[] = [];
  const re = /(-?)(?:(file|path|tag|content):)?(?:"([^"]*)"|(\S+))/gi;
  for (let m: RegExpExecArray | null; (m = re.exec(query)); ) {
    const value = (m[3] ?? m[4] ?? "").toLowerCase();
    if (!value) continue;
    out.push({ op: ((m[2] ?? "text").toLowerCase() as SearchTerm["op"]), value, negate: m[1] === "-" });
  }
  return out;
}
