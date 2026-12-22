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
export function persistVault(vault: Vault, store: KeyValueStore, key: string, delayMs = 1500, onError?: (err: unknown) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let idleId: number | null = null;
  let dirty = false;

  const cancelPending = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (idleId !== null && typeof cancelIdleCallback === "function") {
      cancelIdleCallback(idleId);
      idleId = null;
    }
  };

  const writeNow = () => {
    cancelPending();
    if (!dirty) return;
    dirty = false;
    try {
      store.setItem(key, JSON.stringify(vault.toSnapshot()));
    } catch (err) {
      /* quota exceeded: keep working in memory */
      onError?.(err);
    }
  };

  const scheduleWrite = () => {
    cancelPending();
    dirty = true;
    timer = setTimeout(() => {
      timer = null;
      if (typeof requestIdleCallback === "function") {
        idleId = requestIdleCallback(
          () => {
            idleId = null;
            writeNow();
          },
          { timeout: 2000 },
        );
      } else {
        writeNow();
      }
    }, delayMs);
  };

  const off = vault.subscribe(scheduleWrite);
  const onUnload = () => writeNow();
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", onUnload);
    window.addEventListener("beforeunload", onUnload);
  }
  return () => {
    off();
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", onUnload);
      window.removeEventListener("beforeunload", onUnload);
    }
    writeNow();
  };
}
