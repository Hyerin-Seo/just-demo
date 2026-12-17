import { useEffect } from "react";
import { X } from "lucide-react";
import { settings, useStore, resetDemo } from "./store";

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <div className={`checkbox-container${on ? " is-enabled" : ""}`} role="switch" aria-checked={on} onClick={() => onChange(!on)} />;
}

function Item({ name, desc, children }: { name: string; desc?: string; children: React.ReactNode }) {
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

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const s = useStore(settings);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-container mod-dim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal mod-settings">
        <button className="modal-close-button clickable-icon" aria-label="Close" onClick={onClose}>
          <X />
        </button>
        <div className="modal-title">Settings</div>
        <div className="modal-content vertical-tab-content">
          <h3 className="setting-heading">Editor</h3>
          <Item name="Default editing mode" desc="Live Preview hides Markdown syntax until the cursor touches it.">
            <select className="dropdown" value={s.defaultMode} onChange={(e) => settings.set({ defaultMode: e.target.value as "live" | "source" })}>
              <option value="live">Live Preview</option>
              <option value="source">Source mode</option>
            </select>
          </Item>
          <Item name="Readable line length" desc="Limit maximum line length.">
            <Toggle on={s.readableLineWidth} onChange={(v) => settings.set({ readableLineWidth: v })} />
          </Item>
          <Item name="Show inline title" desc="Displays the filename as an editable title inline with the file contents.">
            <Toggle on={s.showInlineTitle} onChange={(v) => settings.set({ showInlineTitle: v })} />
          </Item>
          <Item name="Convert pasted HTML to Markdown" desc="Automatically convert HTML when pasting and dragging from webpages.">
            <Toggle on={s.autoConvertHtml} onChange={(v) => settings.set({ autoConvertHtml: v })} />
          </Item>
          <h3 className="setting-heading">Files and links</h3>
          <AttachmentLocation value={s.attachmentFolderPath} onChange={(v) => settings.set({ attachmentFolderPath: v })} />
          <Item name="Confirm file deletion" desc="Prompt before deleting a file.">
            <Toggle on={s.confirmDelete} onChange={(v) => settings.set({ confirmDelete: v })} />
          </Item>
          <h3 className="setting-heading">Appearance</h3>
          <Item name="Base color scheme">
            <select className="dropdown" value={s.theme} onChange={(e) => settings.set({ theme: e.target.value as "light" | "dark" })}>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </Item>
          <h3 className="setting-heading">Outliner</h3>
          {(
            [
              ["image", "Images"],
              ["pdf", "PDF"],
              ["link", "Web links"],
            ] as const
          ).map(([kind, label]) => (
            <Item key={kind} name={`${label} in bullets`} desc="How big a file attached to a bullet is shown.">
              <select
                className="dropdown"
                value={s.outlineFileDisplay[kind] ?? "small"}
                onChange={(e) => settings.set({ outlineFileDisplay: { ...s.outlineFileDisplay, [kind]: e.target.value as "title" | "small" | "large" } })}
              >
                <option value="title">Title only</option>
                <option value="small">Small</option>
                <option value="large">Large</option>
              </select>
            </Item>
          ))}
          <h3 className="setting-heading">Demo</h3>
          <Item name="Reset demo vault" desc="Throw away every change (files, tabs, folders) and reload the sample vault.">
            <button className="mod-warning" onClick={resetDemo}>
              Reset
            </button>
          </Item>
        </div>
      </div>
    </div>
  );
}

type AttachmentMode = "root" | "folder" | "current" | "subfolder";

/** Obsidian's "Default location for new attachments" and "Attachment folder path". */
function AttachmentLocation({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const mode: AttachmentMode = value === "/" || value === "" ? "root" : value === "./" || value === "." ? "current" : value.startsWith("./") ? "subfolder" : "folder";
  const folder = mode === "subfolder" ? value.slice(2) : mode === "folder" ? value : "";
  const setMode = (m: AttachmentMode) => onChange(m === "root" ? "/" : m === "current" ? "./" : m === "subfolder" ? `./${folder || "attachments"}` : folder || "attachments");
  return (
    <>
      <Item name="Default location for new attachments" desc="Where newly added attachments are placed.">
        <select className="dropdown" value={mode} onChange={(e) => setMode(e.target.value as AttachmentMode)}>
          <option value="root">Vault folder</option>
          <option value="folder">In the folder specified below</option>
          <option value="current">Same folder as current file</option>
          <option value="subfolder">In subfolder under current folder</option>
        </select>
      </Item>
      {(mode === "folder" || mode === "subfolder") && (
        <Item name={mode === "folder" ? "Attachment folder path" : "Subfolder name"} desc="Place newly created attachment files in this folder.">
          <input
            type="text"
            spellCheck={false}
            defaultValue={folder}
            placeholder="attachments"
            onBlur={(e) => {
              const v = e.target.value.trim().replace(/^\/+|\/+$/g, "") || "attachments";
              onChange(mode === "subfolder" ? `./${v}` : v);
            }}
          />
        </Item>
      )}
    </>
  );
}
