import { escapeHtml } from "./render";

type MermaidApi = (typeof import("mermaid"))["default"];
let loading: Promise<MermaidApi> | null = null;
let seq = 0;

/** Render a Mermaid diagram to SVG. Mermaid is large, so it is loaded the first time a diagram is shown. */
export async function renderMermaid(source: string): Promise<string> {
  loading ??= import("mermaid").then((m) => m.default);
  const mermaid = await loading;
  const dark = typeof document !== "undefined" && document.body.classList.contains("theme-dark");
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default" });
  try {
    const { svg } = await mermaid.render(`jd-mermaid-${++seq}`, source);
    return svg;
  } catch (err) {
    return `<pre class="mermaid-error">${escapeHtml(String((err as Error)?.message ?? err))}</pre>`;
  }
}

/** Fill every `.mermaid-block` placeholder under `root` (Reading view, embeds, Live Preview widgets). */
export function renderMermaidIn(root: ParentNode) {
  root.querySelectorAll<HTMLElement>(".mermaid-block:not([data-rendered])").forEach((el) => {
    el.dataset.rendered = "1";
    el.classList.add("is-loading");
    void renderMermaid(el.dataset.mermaid ?? "").then((svg) => {
      el.classList.remove("is-loading");
      el.innerHTML = svg;
    });
  });
}
