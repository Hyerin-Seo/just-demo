/**
 * Obsidian's vault profile (bottom of the left sidebar) and "Manage vaults..." screen.
 *
 * Behaviour follows https://obsidian.md/help/manage-vaults and Obsidian 1.15's own code
 * (app.js `workspace-sidedock-vault-profile`, starter.js `recent-vaults` / `open-vault-options`).
 */
import { memo, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { ArrowLeft, ChevronsUpDown, CircleHelp, Copy, MoreVertical, Pencil, Settings as SettingsIcon, Vault as VaultIcon, X } from "lucide-react";
import { Vault } from "@just-demo/vault";
import { importAttachments } from "@just-demo/editor";
import { cx, notice, openMenu } from "@just-demo/ui";
import { currentVault, vault } from "./store";
import {
  BROWSER_LOCATION,
  IMPORTED_LOCATION,
  addVault,
  listVaults,
  openVaultWindow,
  removeVault,
  renameVault,
  vaultNameError,
  type VaultEntry,
} from "./vaults";

/* ---------------- open / close the vault chooser ---------------- */

let chooserOpen = false;
const subs = new Set<() => void>();
const setChooser = (open: boolean) => {
  chooserOpen = open;
  subs.forEach((f) => f());
};
/** Obsidian's `app.openVaultChooser()` ("Manage vaults..." · command "Open another vault"). */
export const openVaultChooser = () => setChooser(true);
const useChooserOpen = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => chooserOpen,
  );

/** Open a vault: this tab's vault just closes the chooser, another one opens in its own tab. */
function openVault(entry: VaultEntry) {
  setChooser(false);
  if (entry.id === currentVault.id) return;
  openVaultWindow(entry.id);
}

/* ---------------- vault profile ---------------- */

/** The two counts only change when a file or folder is added, moved or removed. */
let structure = 0;
const followStructure = (fn: () => void) =>
  vault.subscribe((e) => {
    if (e.type === "modify") return;
    structure++;
    fn();
  });

export const VaultProfile = memo(function VaultProfile({ onOpenSettings }: { onOpenSettings: () => void }) {
  useSyncExternalStore(followStructure, () => structure);
  const [menuOpen, setMenuOpen] = useState(false);
  const files = vault.getFiles().filter((f) => !f.path.startsWith(".")).length;
  const folders = vault.getAllFolders().filter((f) => !f.path.startsWith(".")).length;
  const tooltip = `${currentVault.location}/${currentVault.name}\n\n${files} ${files === 1 ? "file" : "files"}, ${folders} ${folders === 1 ? "folder" : "folders"}`;
  return (
    <div className="workspace-sidedock-vault-profile">
      <div
        className={cx("workspace-drawer-vault-switcher", menuOpen && "has-active-menu")}
        title={tooltip}
        onClick={(e) => {
          if (menuOpen) return;
          const r = e.currentTarget.getBoundingClientRect();
          setMenuOpen(true);
          openMenu(
            { x: r.left, y: r.top },
            [
              ...listVaults().map((v) => ({ title: v.name, checked: v.id === currentVault.id, onClick: () => openVault(v) })),
              { separator: true as const },
              { title: "Manage vaults...", icon: <VaultIcon size={16} />, onClick: openVaultChooser },
            ],
            () => setMenuOpen(false),
          );
        }}
      >
        <div className="workspace-drawer-vault-switcher-icon">
          <ChevronsUpDown size={16} />
        </div>
        <div className="workspace-drawer-vault-name">{currentVault.name}</div>
      </div>
      <div className="workspace-drawer-vault-actions">
        <span className="clickable-icon" aria-label="Help" title="Help" onClick={() => window.open("https://obsidian.md/help/", "_blank", "noopener")}>
          <CircleHelp size={18} />
        </span>
        <span className="clickable-icon" aria-label="Settings" title="Settings" onClick={onOpenSettings}>
          <SettingsIcon size={18} />
        </span>
      </div>
    </div>
  );
});

/* ---------------- Manage vaults (starter screen) ---------------- */

export function VaultChooser() {
  const open = useChooserOpen();
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);
  const [panel, setPanel] = useState<"options" | "create">("options");
  useEffect(() => {
    if (!open) return;
    setPanel("options");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".menu")) setChooser(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!open) return null;
  const vaults = [...listVaults()].sort((a, b) => b.ts - a.ts);
  return (
    <div className="vault-chooser-overlay">
      <div className="starter-screen">
        <div className="vault-chooser-close clickable-icon" aria-label="Close" title="Close" onClick={() => setChooser(false)}>
          <X size={18} />
        </div>
        <div className="starter-screen-inner">
          <div className="recent-vaults">
            <div className="recent-vaults-list">
              {vaults.map((v) => (
                <VaultListItem key={v.id} entry={v} onChange={refresh} />
              ))}
            </div>
          </div>
          <div className="splash">
            <div className="splash-brand">
              <div className="splash-brand-logo">
                <VaultIcon size={72} strokeWidth={1.25} />
              </div>
              <div className="splash-brand-name">Just Demo</div>
              <div className="splash-brand-version">Version 0.1.0</div>
            </div>
            <div className="open-vault-options-container">
              {panel === "options" ? <OpenVaultOptions onCreate={() => setPanel("create")} /> : <CreateVaultPanel onBack={() => setPanel("options")} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function VaultListItem({ entry, onChange }: { entry: VaultEntry; onChange: () => void }) {
  const nameRef = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState(false);
  const isCurrent = entry.id === currentVault.id;

  useEffect(() => {
    const el = nameRef.current;
    if (!renaming || !el) return;
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
  }, [renaming]);

  const finishRename = (commit: boolean) => {
    const el = nameRef.current;
    setRenaming(false);
    if (!el) return;
    const next = el.innerText.trim();
    el.innerText = entry.name;
    if (!commit || next === entry.name) return;
    const err = renameVault(entry.id, next, currentVault.id);
    notice(err ?? "Successfully renamed vault.");
    onChange();
  };

  const showMenu = (e: ReactMouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openMenu({ x: e.clientX, y: e.clientY }, [
      { title: "Rename vault...", icon: <Pencil size={16} />, onClick: () => setRenaming(true) },
      {
        title: "Copy vault ID",
        icon: <Copy size={16} />,
        onClick: () => {
          void navigator.clipboard?.writeText(entry.id).catch(() => {});
          notice("Copied to clipboard");
        },
      },
      {
        title: "Remove from list",
        icon: <X size={16} />,
        onClick: () => {
          const err = removeVault(entry.id, currentVault.id);
          if (err) notice(err);
          onChange();
        },
      },
    ]);
  };

  return (
    <div
      className={cx("recent-vaults-list-item", isCurrent && "is-active")}
      title={`${entry.location}/${entry.name}`}
      onContextMenu={showMenu}
      onClick={(e) => {
        if (renaming || e.defaultPrevented) return;
        openVault(entry);
      }}
    >
      <div
        ref={nameRef}
        className="recent-vaults-list-item-name"
        contentEditable={renaming || undefined}
        suppressContentEditableWarning
        tabIndex={renaming ? -1 : undefined}
        onClick={(e) => renaming && e.preventDefault()}
        onBlur={() => renaming && finishRename(true)}
        onKeyDown={(e) => {
          if (!renaming || e.nativeEvent.isComposing) return;
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            finishRename(e.key === "Enter");
          }
        }}
      >
        {entry.name}
      </div>
      <div className="recent-vaults-list-item-path">{entry.location}</div>
      <div className="recent-vaults-list-item-option-button" aria-label="More options" title="More options" onClick={showMenu}>
        <MoreVertical size={16} />
      </div>
    </div>
  );
}

function SettingRow({ name, desc, children }: { name: string; desc?: string; children?: ReactNode }) {
  return (
    <div className="setting-item">
      <div className="setting-item-info">
        <div className="setting-item-name">{name}</div>
        {desc && <div className="setting-item-description">{desc}</div>}
      </div>
      <div className="setting-item-control">{children}</div>
    </div>
  );
}

function OpenVaultOptions({ onCreate }: { onCreate: () => void }) {
  const folderInput = useRef<HTMLInputElement>(null);
  return (
    <div className="open-vault-options mod-open-vault">
      <div className="quick-start-container u-center-text">
        <button
          className="mod-btn mod-cta"
          onClick={async () => {
            // Obsidian's Quick start opens (or makes) the default vault "Obsidian Vault".
            const existing = listVaults().find((v) => v.name === "Obsidian Vault");
            openVault(existing ?? (await addVault("Obsidian Vault", BROWSER_LOCATION)));
          }}
        >
          Quick start
        </button>
      </div>
      <SettingRow name="Create new vault" desc="Create a new Obsidian vault under a folder.">
        <button className="mod-btn mod-cta" onClick={onCreate}>
          Create
        </button>
      </SettingRow>
      <SettingRow name="Open folder as vault" desc="Choose an existing folder of Markdown files.">
        <button className="mod-btn" onClick={() => folderInput.current?.click()}>Open</button>
        <input
          ref={folderInput}
          type="file"
          hidden
          // A browser can only copy the folder in; it cannot keep writing to it.
          {...({ webkitdirectory: "", directory: "" } as object)}
          multiple
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = "";
            if (files.length) void openFolderAsVault(files);
          }}
        />
      </SettingRow>
    </div>
  );
}

/** "Open folder as vault": copy the chosen folder (skipping `.obsidian`, `.git` …) into a new vault. */
export async function openFolderAsVault(files: File[]): Promise<VaultEntry | null> {
  const rel = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
  const folderName = rel(files[0]).split("/")[0] || "Vault";
  let name = folderName;
  for (let i = 1; vaultNameError(name) === "There is already a vault with this name."; i++) name = `${folderName} ${i}`;
  const err = vaultNameError(name);
  if (err) {
    notice(err);
    return null;
  }
  const v = new Vault({ name });
  const groups = new Map<string, File[]>();
  for (const f of files) {
    const parts = rel(f).split("/").slice(1, -1);
    if (parts.some((p) => p.startsWith("."))) continue;
    const dir = parts.join("/");
    groups.set(dir, [...(groups.get(dir) ?? []), f]);
  }
  for (const [dir, group] of groups) await importAttachments(v, group, { sourcePath: null, folder: dir });
  try {
    const entry = await addVault(name, IMPORTED_LOCATION, v);
    openVault(entry);
    return entry;
  } catch {
    notice("Failed to create vault. Browser IndexedDB storage failed.");
    return null;
  }
}

function CreateVaultPanel({ onBack }: { onBack: () => void }) {
  const [name, setName] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const create = async () => {
    const err = vaultNameError(name);
    if (err) {
      notice(err);
      return;
    }
    try {
      openVault(await addVault(name, BROWSER_LOCATION));
    } catch {
      notice("Failed to create vault.");
    }
  };
  return (
    <div className="open-vault-options mod-create-vault">
      <div className="back-button" onClick={onBack}>
        <ArrowLeft size={16} />
        Back
      </div>
      <div className="setting-item setting-item-heading">
        <div className="setting-item-info">
          <div className="setting-item-name">Create local vault</div>
        </div>
      </div>
      <SettingRow name="Vault name" desc="Pick a name for your awesome vault.">
        <input
          ref={input}
          type="text"
          placeholder="Vault name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) create();
          }}
        />
      </SettingRow>
      <SettingRow name="Location" desc="Pick a place to put your new vault.">
        <span className="vault-location-fixed">{BROWSER_LOCATION}</span>
      </SettingRow>
      {name.trim() && (
        <div className="setting-item vault-location-preview">
          <div className="setting-item-info">
            <div className="setting-item-description">
              Your new vault will be placed in: {BROWSER_LOCATION}/{name.trim()}
            </div>
          </div>
        </div>
      )}
      <div className="setting-item">
        <div className="setting-item-info" />
        <div className="setting-item-control">
          <button className="mod-btn mod-cta" onClick={create}>
            Create
          </button>
        </div>
      </div>
    </div>
  );
}
