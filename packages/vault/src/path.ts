import { VaultError } from "./errors";

/** Vault-relative path, "/" separated, no leading/trailing slash. Root is "". */
export function normalizePath(input: string): string {
  const raw = input.replace(/\\/g, "/").replace(/ /g, " ");
  const parts: string[] = [];
  for (const seg of raw.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") throw new VaultError("FS_PATH_TRAVERSAL", `Path escapes vault root: ${input}`);
    parts.push(seg);
  }
  return parts.join("/");
}

export function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

export function basename(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? path : path.slice(i + 1);
}

/** Extension without dot, lower-cased. Dotfiles (".obsidian") have no extension. */
export function extname(path: string): string {
  const name = basename(path);
  const i = name.lastIndexOf(".");
  return i <= 0 ? "" : name.slice(i + 1).toLowerCase();
}

/** File name without its extension. */
export function stem(path: string): string {
  const name = basename(path);
  const i = name.lastIndexOf(".");
  return i <= 0 ? name : name.slice(0, i);
}

export function joinPath(...parts: string[]): string {
  return normalizePath(parts.filter(Boolean).join("/"));
}

/** True when `path` equals `ancestor` or lives inside it. */
export function isSameOrDescendant(path: string, ancestor: string): boolean {
  if (ancestor === "") return true;
  return path === ancestor || path.startsWith(ancestor + "/");
}

/** Characters Obsidian refuses in file names. Brackets also break wikilinks. */
export const ILLEGAL_NAME_CHARS = /[\\/:*?"<>|#^[\]]/;

export function validateName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "File name cannot be empty.";
  if (trimmed.startsWith(".")) return "File name cannot start with a dot.";
  const bad = trimmed.match(ILLEGAL_NAME_CHARS);
  if (bad) return `File name cannot contain any of the following characters: * " \\ / < > : | ? # ^ [ ]`;
  return null;
}

/** Natural, case-insensitive compare — the order Obsidian's "File name (A to Z)" uses. */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}
