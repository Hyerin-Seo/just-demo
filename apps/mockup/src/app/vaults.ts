/**
 * The list of vaults, Obsidian's "vault switcher" data (its `obsidian.json` vault list).
 *
 * A browser has no folders on disk, so each vault lives in its own slice of localStorage:
 * the demo vault keeps the original `just-demo:` keys, other vaults use `just-demo:<id>:`.
 * A vault opens in its own browser tab (`?vault=<id>`), as Obsidian opens each vault in its own window.
 */
import { Vault } from "@just-demo/vault";
import { idbDeleteVaultSnapshot, idbPutVaultSnapshot, idbRenameVaultSnapshot } from "./vault-idb";

export interface VaultEntry {
  id: string;
  name: string;
  /** Shown under the name, like the parent folder in Obsidian's list. */
  location: string;
  /** Last time the vault was opened (newest first in Manage vaults). */
  ts: number;
}

interface Registry {
  vaults: VaultEntry[];
  last: string;
}

const REGISTRY_KEY = "just-demo:vaults";
export const DEMO_VAULT_ID = "demo";
export const BROWSER_LOCATION = "Browser storage";
export const IMPORTED_LOCATION = "Copied from your computer";

const storage = typeof localStorage !== "undefined" ? localStorage : null;

const DEFAULT: Registry = { vaults: [{ id: DEMO_VAULT_ID, name: "Just Demo", location: BROWSER_LOCATION, ts: 0 }], last: DEMO_VAULT_ID };

export function readRegistry(): Registry {
  try {
    const raw = storage?.getItem(REGISTRY_KEY);
    const r = raw ? (JSON.parse(raw) as Registry) : null;
    if (r && Array.isArray(r.vaults) && r.vaults.length) return r;
  } catch {
    /* fall through */
  }
  return structuredClone(DEFAULT);
}

function writeRegistry(r: Registry) {
  try {
    storage?.setItem(REGISTRY_KEY, JSON.stringify(r));
  } catch {
    /* quota: the list stays as it was */
  }
}

/** Storage prefix of one vault's data (files, layout, settings, explorer state). */
export function vaultKeyPrefix(id: string): string {
  return id === DEMO_VAULT_ID ? "just-demo:" : `just-demo:${id}:`;
}

/** The vault this tab shows: `?vault=` in the address, else the one opened last. */
export function resolveCurrentVault(): VaultEntry {
  const r = readRegistry();
  const wanted = typeof location !== "undefined" ? new URLSearchParams(location.search).get("vault") : null;
  const entry = r.vaults.find((v) => v.id === wanted) ?? r.vaults.find((v) => v.id === r.last) ?? r.vaults[0];
  entry.ts = Date.now();
  r.last = entry.id;
  writeRegistry(r);
  return entry;
}

export function listVaults(): VaultEntry[] {
  return readRegistry().vaults;
}

/** 16 hex characters, the shape of Obsidian's vault ids. */
function newVaultId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Obsidian's checks on a new vault name (the folder name). Returns an error message or null. */
export function vaultNameError(name: string, exceptId?: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Vault name cannot be empty.";
  if (trimmed.endsWith(".")) return "Vault name cannot end with a dot.";
  if (/[\\/:*?"<>|]/.test(trimmed)) return "Failed to create vault. A vault name cannot contain any of these characters: \\ / : * ? \" < > |";
  if (listVaults().some((v) => v.id !== exceptId && v.name.toLowerCase() === trimmed.toLowerCase())) return "There is already a vault with this name.";
  return null;
}

/** Save a new vault (empty, or with files) into IndexedDB and add it to the list. */
export async function addVault(name: string, location: string, vault?: Vault): Promise<VaultEntry> {
  const r = readRegistry();
  const entry: VaultEntry = { id: newVaultId(), name: name.trim(), location, ts: Date.now() };
  const v = vault ?? new Vault({ name: entry.name });
  v.name = entry.name;
  // Write to IndexedDB (hundreds of MB ~ GB capacity) before listing the vault.
  await idbPutVaultSnapshot(vaultKeyPrefix(entry.id) + "vault", v.toSnapshot());
  r.vaults.push(entry);
  writeRegistry(r);
  return entry;
}

/** "Rename vault...": not allowed for the vault open in this tab, like Obsidian's open-vault rule. */
export function renameVault(id: string, name: string, currentId: string): string | null {
  if (id === currentId) return "Can't rename a currently open vault.";
  const err = vaultNameError(name, id);
  if (err) return err;
  const r = readRegistry();
  const entry = r.vaults.find((v) => v.id === id);
  if (!entry) return "Failed to rename vault.";
  entry.name = name.trim();
  // Keep the saved vault's own name in step (Obsidian: the vault name is its folder name).
  const key = vaultKeyPrefix(id) + "vault";
  void idbRenameVaultSnapshot(key, entry.name);
  try {
    const raw = storage?.getItem(key);
    if (raw) storage?.setItem(key, JSON.stringify({ ...JSON.parse(raw), name: entry.name }));
  } catch {
    /* the list still shows the new name */
  }
  writeRegistry(r);
  return null;
}

/**
 * "Remove from list". In Obsidian the folder stays on disk; here the browser storage is all there is,
 * so the vault's data is cleared with it (it could not be reached again anyway).
 */
export function removeVault(id: string, currentId: string): string | null {
  if (id === currentId) return "Can't remove a currently open vault.";
  const r = readRegistry();
  r.vaults = r.vaults.filter((v) => v.id !== id);
  if (r.last === id) r.last = currentId;
  writeRegistry(r);
  void idbDeleteVaultSnapshot(vaultKeyPrefix(id) + "vault");
  if (storage && id !== DEMO_VAULT_ID) {
    const prefix = vaultKeyPrefix(id);
    for (const k of Object.keys(storage)) if (k.startsWith(prefix)) storage.removeItem(k);
  } else if (storage) {
    for (const k of ["vault", "layout", "explorer", "recent", "settings"]) storage.removeItem("just-demo:" + k);
  }
  return null;
}

/** Address of a vault's own tab. */
export function vaultUrl(id: string): string {
  const u = new URL(location.href);
  u.search = "";
  u.hash = "";
  u.searchParams.set("vault", id);
  return u.toString();
}

/** Open a vault in its own tab (reused if already open), like Obsidian's "vault-open". */
export function openVaultWindow(id: string): void {
  const r = readRegistry();
  r.last = id;
  writeRegistry(r);
  window.open(vaultUrl(id), `just-demo-vault-${id}`);
}
