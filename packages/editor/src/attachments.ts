/**
 * Copying files from outside into the vault — Obsidian's `importAttachments` / `saveAttachment`.
 *
 * - Name: the file's own name. A clipboard image without a name is "Pasted image YYYYMMDDHHmmss".
 * - Place: the attachment folder setting (`getAvailablePathForAttachments`), or an explicit folder
 *   when files are dropped on a folder in the file explorer.
 * - Clashes: " 1", " 2"… (case-insensitive), never overwriting.
 */
import type { TFile, Vault } from "@just-demo/vault";

/** Files stored as text in the demo vault; everything else is kept as a data: URL. */
const TEXT_EXTENSIONS = new Set(["md", "txt", "canvas", "base", "outline", "json", "csv", "svg", "html", "css", "js", "ts", "yaml", "yml"]);

export interface ImportOptions {
  /** The note the files are added to (for "same folder as current file"). */
  sourcePath: string | null;
  /** Obsidian's `attachmentFolderPath`: "/" (vault root, default), "./", "./sub" or a folder path. */
  attachmentFolderPath?: string;
  /** Put the files in this folder instead (drop on a folder in the file explorer). */
  folder?: string;
  /** Pasted from the clipboard (unnamed images become "Pasted image …"). */
  clipboard?: boolean;
  now?: Date;
}

export function pastedImageStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Base name and extension Obsidian gives an incoming file. */
export function attachmentName(file: { name: string; type: string }, opts: { clipboard?: boolean; now?: Date } = {}): { base: string; ext: string } {
  const dot = file.name.lastIndexOf(".");
  let base = dot > 0 ? file.name.slice(0, dot) : file.name;
  let ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  const isImage = file.type === "image/png" || file.type === "image/jpeg";
  // Browsers name clipboard images "image.png"; Obsidian sees no file path and calls them "Pasted image".
  if (isImage && (!file.name || (opts.clipboard && /^image\.(png|jpe?g)$/i.test(file.name)))) {
    base = `Pasted image ${pastedImageStamp(opts.now ?? new Date())}`;
    ext = file.type === "image/png" ? "png" : "jpg";
  }
  if (!ext) ext = (file.type.split("/")[1] ?? "bin").replace("jpeg", "jpg").replace(/\+.*$/, "");
  return { base: base || "Untitled", ext };
}

function readFile(file: File, asText: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    if (asText) reader.readAsText(file);
    else reader.readAsDataURL(file);
  });
}

export async function importAttachments(vault: Vault, files: File[], opts: ImportOptions): Promise<TFile[]> {
  const out: TFile[] = [];
  for (const file of files) {
    const { base, ext } = attachmentName(file, opts);
    let content: string;
    try {
      content = await readFile(file, TEXT_EXTENSIONS.has(ext));
    } catch {
      continue;
    }
    const path =
      opts.folder !== undefined
        ? vault.getAvailablePathInFolder(opts.folder, base, ext)
        : vault.getAvailablePathForAttachments(base, ext, opts.sourcePath, opts.attachmentFolderPath ?? "/");
    try {
      out.push(vault.create(path, content));
    } catch {
      /* invalid name etc.: skip that file, keep the rest */
    }
  }
  return out;
}
