import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
import type { AtRule, Plugin as PostcssPlugin, Rule } from "postcss";

/** The outliner's root class. Its Tailwind stylesheet is kept inside it (same as the Obsidian plugin's build). */
const SCOPE = ".vibe-outliner";

function scopeSelector(selector: string): string {
  const trimmed = selector.trim();
  if (trimmed.startsWith(SCOPE)) return trimmed;
  if (/^(:root|:host|html|body)$/.test(trimmed)) return SCOPE;
  return `${SCOPE} ${trimmed}`;
}

function insideKeyframes(rule: Rule): boolean {
  for (let p = rule.parent; p; p = p.parent as typeof p) if (p.type === "atrule" && /keyframes$/.test((p as AtRule).name)) return true;
  return false;
}

/** Scope every selector of src/outline/outliner.css to `.vibe-outliner`; other CSS passes through. */
function scopeOutliner(): PostcssPlugin {
  return {
    postcssPlugin: "scope-outliner",
    OnceExit(root) {
      const from = root.source?.input.file?.replace(/\\/g, "/") ?? "";
      if (!from.endsWith("/outline/outliner.css")) return;
      root.walkRules((rule) => {
        if (insideKeyframes(rule)) return;
        rule.selectors = rule.selectors.map(scopeSelector);
      });
    },
  };
}

export default defineConfig({
  plugins: [react()],
  css: { postcss: { plugins: [tailwindcss(), scopeOutliner()] } },
  server: { port: 5190, strictPort: true },
});
