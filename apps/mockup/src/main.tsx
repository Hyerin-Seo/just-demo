import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import "@just-demo/ui/src/tokens.css";
import "@just-demo/file-explorer/src/explorer.css";
import "@just-demo/tab-layout/src/workspace.css";
import "@just-demo/editor/src/editor.css";
import "./app.css";
import "./jenni/jenni.css";
import { DEMO_VAULT_ID, readRegistry, resolveCurrentVault, vaultKeyPrefix } from "./app/vaults";
import { idbDeleteVaultSnapshot, preloadVaultSnapshot } from "./app/vault-idb";

/** Remove the broken "새로운 테스트" vault from registry + storage and force default back to Just Demo. */
async function cleanupBrokenTestVault() {
  try {
    const r = readRegistry();
    const removed = r.vaults.filter((v) => v.id !== DEMO_VAULT_ID && v.name === "새로운 테스트");
    if (removed.length > 0) {
      const next = {
        vaults: r.vaults.filter((v) => !(v.id !== DEMO_VAULT_ID && v.name === "새로운 테스트")),
        last: DEMO_VAULT_ID,
      };
      localStorage.setItem("just-demo:vaults", JSON.stringify(next));
      for (const v of removed) {
        const prefix = vaultKeyPrefix(v.id);
        for (const k of Object.keys(localStorage)) {
          if (k.startsWith(prefix)) localStorage.removeItem(k);
        }
        await idbDeleteVaultSnapshot(prefix + "vault");
      }
      // If the URL still points to a deleted vault id, strip `?vault=...` cleanly.
      const url = new URL(location.href);
      if (removed.some((v) => v.id === url.searchParams.get("vault"))) {
        url.searchParams.delete("vault");
        history.replaceState(null, "", url.toString());
      }
    }
  } catch {
    /* ignore */
  }
}

async function boot() {
  try {
    await cleanupBrokenTestVault();
    const entry = resolveCurrentVault();
    await preloadVaultSnapshot(vaultKeyPrefix(entry.id) + "vault");
  } catch {
    /* fall back to default vault boot */
  }
  const { App } = await import("./app/App");
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
