import { useCallback, useSyncExternalStore } from "react";
import { cx } from "@just-demo/ui";
import { activeEditor, ui, useStore, vault } from "../app/store";
import { InteractiveGraphWidget } from "./InteractiveGraph";

function useVaultVersion() {
  return useSyncExternalStore(
    useCallback((fn: () => void) => vault.subscribe(fn), []),
    () => vault.version,
  );
}

/**
 * Obsidian Docs style right rail inside the center editor:
 * Top: INTERACTIVE GRAPH (Local + Global + Expand modal)
 * Bottom: ON THIS PAGE (live heading TOC with active indicator)
 */
export function OnThisPageToc({ path }: { path: string }) {
  useVaultVersion();
  const { cursorLine } = useStore(ui);
  const file = path ? vault.getFileByPath(path) : null;

  if (!file || file.extension !== "md") return null;
  const headings = vault.getHeadings(file);
  const minLevel = headings.length ? Math.min(...headings.map((h) => h.level)) : 2;
  let activeIdx = 0;
  headings.forEach((h, i) => {
    if (h.line <= cursorLine) activeIdx = i;
  });

  return (
    <aside className="gb-on-this-page" aria-label="Graph and On this page">
      <InteractiveGraphWidget path={path} />

      {headings.length > 0 && (
        <nav className="ob-otp-section" aria-label="On this page">
          <div className="ob-rail-heading">ON THIS PAGE</div>
          <button
            type="button"
            className="ob-otp-doc-title"
            title={file.basename}
            onClick={() => activeEditor.api?.scrollToLine(0)}
          >
            {file.basename}
          </button>
          <ul className="gb-otp-list">
            {headings.map((h, i) => (
              <li key={`${h.line}-${i}`}>
                <button
                  type="button"
                  className={cx("gb-otp-item", i === activeIdx && "is-active")}
                  style={{ paddingLeft: 12 + (h.level - minLevel) * 10 }}
                  onClick={() => activeEditor.api?.scrollToLine(h.line)}
                  title={h.text}
                >
                  {h.text}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </aside>
  );
}
