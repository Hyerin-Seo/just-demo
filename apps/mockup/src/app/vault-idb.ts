import type { Vault, VaultEvent, VaultSnapshot } from "@just-demo/vault";

const DB_NAME = "just-demo-vaults-v2";
const META_STORE = "meta";
const FILE_STORE = "files";

interface VaultMetaRecord {
  key: string;
  name: string;
  folders: string[];
}

interface VaultFileRecord {
  id: string; // `${vaultKey}\0${path}`
  vaultKey: string;
  path: string;
  content: string;
  ctime: number;
  mtime: number;
}

const preloaded = new Map<string, VaultSnapshot>();
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(FILE_STORE)) {
        const store = db.createObjectStore(FILE_STORE, { keyPath: "id" });
        store.createIndex("byVault", "vaultKey", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
  return dbPromise;
}

/** One-time read from legacy v1 single-blob IndexedDB if present. */
async function readLegacyV1Snapshot(key: string): Promise<VaultSnapshot | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const db = await new Promise<IDBDatabase | null>((resolve) => {
      const req = indexedDB.open("just-demo-vaults-v1", 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("snapshots")) {
          req.result.createObjectStore("snapshots");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    if (!db) return null;
    const snap = await new Promise<VaultSnapshot | null>((resolve) => {
      const tx = db.transaction("snapshots", "readonly");
      const r = tx.objectStore("snapshots").get(key);
      r.onsuccess = () => resolve((r.result as VaultSnapshot | undefined) ?? null);
      r.onerror = () => resolve(null);
    });
    db.close();
    return snap;
  } catch {
    return null;
  }
}

function fileId(vaultKey: string, path: string): string {
  return `${vaultKey}\0${path}`;
}

export async function idbGetVaultSnapshot(key: string): Promise<VaultSnapshot | null> {
  try {
    const db = await openDb();
    const meta = await new Promise<VaultMetaRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(META_STORE, "readonly");
      const req = tx.objectStore(META_STORE).get(key);
      req.onsuccess = () => resolve(req.result as VaultMetaRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!meta) return null;

    const files = await new Promise<VaultFileRecord[]>((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, "readonly");
      const idx = tx.objectStore(FILE_STORE).index("byVault");
      const req = idx.getAll(key);
      req.onsuccess = () => resolve((req.result as VaultFileRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });

    return {
      name: meta.name,
      folders: meta.folders,
      files: files.map((f) => ({
        path: f.path,
        content: f.content,
        ctime: f.ctime,
        mtime: f.mtime,
      })),
    };
  } catch {
    return null;
  }
}

export async function idbPutVaultSnapshot(key: string, snapshot: VaultSnapshot): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META_STORE, FILE_STORE], "readwrite");
    const metaStore = tx.objectStore(META_STORE);
    const fStore = tx.objectStore(FILE_STORE);

    metaStore.put({
      key,
      name: snapshot.name,
      folders: snapshot.folders,
    } satisfies VaultMetaRecord);

    for (const f of snapshot.files) {
      fStore.put({
        id: fileId(key, f.path),
        vaultKey: key,
        path: f.path,
        content: f.content,
        ctime: f.ctime,
        mtime: f.mtime,
      } satisfies VaultFileRecord);
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
  });
}

export async function idbDeleteVaultSnapshot(key: string): Promise<void> {
  preloaded.delete(key);
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([META_STORE, FILE_STORE], "readwrite");
      tx.objectStore(META_STORE).delete(key);
      const idx = tx.objectStore(FILE_STORE).index("byVault");
      const cursorReq = idx.openKeyCursor(key);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          tx.objectStore(FILE_STORE).delete(cursor.primaryKey);
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* ignore */
  }
}

export async function idbRenameVaultSnapshot(key: string, newName: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, "readwrite");
      const store = tx.objectStore(META_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const meta = req.result as VaultMetaRecord | undefined;
        if (meta) store.put({ ...meta, name: newName });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* ignore */
  }
}

/**
 * Called once before booting the React app so `store.ts` can initialize `vault` synchronously.
 * Migrates seamlessly from legacy v1 IndexedDB or legacy `localStorage`.
 */
export async function preloadVaultSnapshot(key: string): Promise<void> {
  const fromV2 = await idbGetVaultSnapshot(key);
  if (fromV2) {
    preloaded.set(key, fromV2);
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    return;
  }

  const fromV1 = await readLegacyV1Snapshot(key);
  if (fromV1) {
    preloaded.set(key, fromV1);
    await idbPutVaultSnapshot(key, fromV1);
    return;
  }

  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as VaultSnapshot;
    preloaded.set(key, parsed);
    await idbPutVaultSnapshot(key, parsed);
    localStorage.removeItem(key);
  } catch {
    /* ignore corrupt or unavailable storage */
  }
}

export function getPreloadedVaultSnapshot(key: string): VaultSnapshot | null {
  return preloaded.get(key) ?? null;
}

/**
 * Incremental per-file IndexedDB persistence:
 * Editing a 5KB note writes ONLY that 5KB record — never re-cloning 50MB of PDFs/images!
 */
export function persistVaultToIdb(
  vault: Vault,
  key: string,
  delayMs = 450,
  onError?: (err: unknown) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const dirtyFiles = new Set<string>();
  const deletedFiles = new Set<string>();
  let metaDirty = false;

  // If this vault wasn't preloaded from v2 yet (e.g. brand-new sample vault), persist it once.
  if (!preloaded.has(key)) {
    void idbPutVaultSnapshot(key, vault.toSnapshot()).catch((err) => onError?.(err));
  }

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!metaDirty && dirtyFiles.size === 0 && deletedFiles.size === 0) return;

    const toPut: VaultFileRecord[] = [];
    for (const p of dirtyFiles) {
      const f = vault.getFileByPath(p);
      if (!f) continue;
      toPut.push({
        id: fileId(key, f.path),
        vaultKey: key,
        path: f.path,
        content: vault.read(f),
        ctime: f.stat.ctime,
        mtime: f.stat.mtime,
      });
    }
    const toDelete = [...deletedFiles];
    const shouldWriteMeta = metaDirty;
    const folders = shouldWriteMeta
      ? vault
          .getAllFolders()
          .map((f) => f.path)
          .filter(Boolean)
      : [];

    dirtyFiles.clear();
    deletedFiles.clear();
    metaDirty = false;

    void openDb()
      .then(
        (db) =>
          new Promise<void>((resolve, reject) => {
            const stores = shouldWriteMeta ? [META_STORE, FILE_STORE] : [FILE_STORE];
            const tx = db.transaction(stores, "readwrite");
            if (shouldWriteMeta) {
              tx.objectStore(META_STORE).put({
                key,
                name: vault.name,
                folders,
              } satisfies VaultMetaRecord);
            }
            const fStore = tx.objectStore(FILE_STORE);
            for (const p of toDelete) fStore.delete(fileId(key, p));
            for (const rec of toPut) fStore.put(rec);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
          }),
      )
      .catch((err) => onError?.(err));
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
  };

  const off = vault.subscribe((e: VaultEvent) => {
    if (e.type === "modify" || e.type === "create") {
      if (e.file.kind === "file") {
        deletedFiles.delete(e.file.path);
        dirtyFiles.add(e.file.path);
      } else {
        metaDirty = true;
      }
      if (e.type === "create") metaDirty = true;
    } else if (e.type === "delete") {
      if (e.file.kind === "file") {
        dirtyFiles.delete(e.file.path);
        deletedFiles.add(e.file.path);
      }
      metaDirty = true;
    } else if (e.type === "rename") {
      if (e.file.kind === "file") {
        dirtyFiles.delete(e.oldPath);
        deletedFiles.add(e.oldPath);
        deletedFiles.delete(e.file.path);
        dirtyFiles.add(e.file.path);
      } else {
        // Folder rename: refresh moved descendants
        const prefix = e.file.path + "/";
        const oldPrefix = e.oldPath + "/";
        for (const f of vault.getFiles()) {
          if (f.path.startsWith(prefix)) {
            const prevPath = oldPrefix + f.path.slice(prefix.length);
            dirtyFiles.delete(prevPath);
            deletedFiles.add(prevPath);
            dirtyFiles.add(f.path);
          }
        }
      }
      metaDirty = true;
    }
    schedule();
  });

  const onHide = () => flush();
  const onVisibility = () => {
    if (document.visibilityState === "hidden") flush();
  };

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
  }

  return () => {
    off();
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
    }
    flush();
  };
}
