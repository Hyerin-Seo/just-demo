/**
 * HTML → Markdown for pasting or dropping web content ("Convert pasted HTML to Markdown").
 * Obsidian uses Turndown as well; these options match its output (ATX headings, "-" bullets,
 * fenced code, GFM tables and strikethrough).
 */
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

let service: TurndownService | null = null;

export function htmlToMarkdown(html: string): string {
  if (!service) {
    service = new TurndownService({
      headingStyle: "atx",
      hr: "---",
      bulletListMarker: "-",
      codeBlockStyle: "fenced",
      emDelimiter: "*",
      strongDelimiter: "**",
      linkStyle: "inlined",
    });
    service.use(gfm);
    service.remove(["script", "style", "meta", "title"]);
    // "- item" with one space (Turndown pads markers to 4 columns; Obsidian does not).
    service.addRule("listItem", {
      filter: "li",
      replacement: (content, node, options) => {
        const parent = node.parentNode as HTMLElement | null;
        let prefix = `${options.bulletListMarker} `;
        if (parent?.nodeName === "OL") {
          const start = Number(parent.getAttribute("start")) || 1;
          prefix = `${start + Array.prototype.indexOf.call(parent.children, node)}. `;
        }
        const body = content.replace(/^\n+/, "").replace(/\n+$/, "\n").replace(/\n/gm, `\n${" ".repeat(prefix.length)}`);
        return prefix + body + (node.nextSibling && !/\n$/.test(body) ? "\n" : "");
      },
    });
    // Highlights become ==text==, as Obsidian writes them.
    service.addRule("mark", { filter: ["mark"], replacement: (content) => `==${content}==` });
  }
  return service.turndown(html).replace(/\n{3,}/g, "\n\n").trim();
}
