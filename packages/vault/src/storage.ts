import { Vault, type VaultSnapshot } from "./vault";

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Load a vault saved with `persistVault`, or null when nothing is stored / it is corrupt. */
export function loadVault(store: KeyValueStore, key: string): Vault | null {
  const raw = store.getItem(key);
  if (!raw) return null;
  try {
    return Vault.fromSnapshot(JSON.parse(raw) as VaultSnapshot);
  } catch {
    return null;
  }
}

/**
 * Save the vault on every change (debounced). Returns an unsubscribe function.
 * Stands in for the real disk: a mock that survives reloads.
 */
export function persistVault(vault: Vault, store: KeyValueStore, key: string, delayMs = 250, onError?: (err: unknown) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    timer = null;
    try {
      store.setItem(key, JSON.stringify(vault.toSnapshot()));
    } catch (err) {
      /* quota exceeded: keep working in memory */
      onError?.(err);
    }
  };
  const off = vault.subscribe(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
  });
  return () => {
    off();
    if (timer) {
      clearTimeout(timer);
      flush();
    }
  };
}
