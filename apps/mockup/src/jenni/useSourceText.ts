import { useEffect, useMemo, useState } from "react";
import { readPdfText } from "@just-demo/editor";
import type { OutlineNode } from "@vibe/outliner/core";
import type { TFile } from "@just-demo/vault";
import { vault } from "../app/store";
import { readOutlineText } from "../outline/outline-document";

/*
 * The text of a cited source, for the citation card. Only what the file really says: a source without
 * readable text (image, video, web page) gives null and the card shows the cited passage alone.
 */

/** Enough to read around the citation; the rest is one click away in the tab. */
const AROUND = 4000;

const pdfText = new Map<string, { data: string; pages: string[] }>();

async function readPdfPages(file: TFile): Promise<string[]> {
  const data = vault.read(file);
  const known = pdfText.get(file.path);
  if (known?.data === data) return known.pages;
  const pages = (await readPdfText(data).catch(() => [])).map((items) => {
    let out = "";
    let size = 0;
    for (const it of items) {
      // The page breaks lines anywhere; keep a break only at a heading or the end of a sentence.
      if (it.str && size && Math.abs(it.size - size) > 1) out = `${out.trimEnd()}\n`;
      if (it.str.trim()) size = it.size;
      out += it.str;
      if (it.eol) out += /[.!?:]\s*$/.test(out) ? "\n" : " ";
    }
    return out.replace(/ {2,}/g, " ").trim();
  });
  pdfText.set(file.path, { data, pages });
  return pages;
}

function outlineLines(nodes: OutlineNode[], depth = 0): string[] {
  return nodes.flatMap((n) => [
    ...(n.text ? [`${"  ".repeat(depth)}• ${n.text}`] : []),
    ...(n.note ? [`${"  ".repeat(depth)}  ${n.note}`] : []),
    ...outlineLines(n.children, depth + 1),
  ]);
}

function plainText(file: TFile): string | null {
  const raw = vault.read(file);
  if (file.extension === "md") {
    return raw
      .replace(/^---\r?\n[\s\S]*?\n---\r?\n?/, "")
      .replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/^>\s?(\[![\w-]+\][+-]?\s*)?/gm, "")
      .replace(/[*`]/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  if (file.extension === "outline") {
    const { project } = readOutlineText(raw, file.basename);
    return project ? outlineLines(project.rootNodes).join("\n") : null;
  }
  return null;
}

/** Where `quote` sits in `text`, ignoring spacing (PDF lines break anywhere). */
export function findQuote(text: string, quote: string): { from: number; to: number } | null {
  const at: number[] = [];
  let squeezed = "";
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i])) continue;
    squeezed += text[i];
    at.push(i);
  }
  const needle = quote.replace(/\s+/g, "");
  if (needle.length < 6) return null;
  const hit = squeezed.indexOf(needle);
  return hit < 0 ? null : { from: at[hit], to: at[hit + needle.length - 1] + 1 };
}

export interface SourceContext {
  before: string;
  highlight: string;
  after: string;
  /** The passage is not in the source word for word (a summary): `after` is then the source itself. */
  isSummary: boolean;
  loading: boolean;
}

export function useSourceContext(path: string | undefined, quote: string, page?: number): SourceContext {
  const file = path ? vault.getFileByPath(path) : null;
  const isPdf = file?.extension.toLowerCase() === "pdf";
  const [pdf, setPdf] = useState<{ path: string; pages: string[] } | null>(null);
  useEffect(() => {
    if (!file || !isPdf) return;
    let live = true;
    void readPdfPages(file).then((pages) => live && setPdf({ path: file.path, pages }));
    return () => {
      live = false;
    };
  }, [file, isPdf]);

  return useMemo(() => {
    const highlight = quote.trim();
    const none = { before: "", highlight, after: "", isSummary: false, loading: false };
    if (!file) return none;
    const pages = pdf?.path === file.path ? pdf.pages : null;
    if (isPdf && !pages) return { ...none, loading: true };
    const text = isPdf ? pages!.join("\n\n") : plainText(file);
    if (!text) return none;
    const hit = findQuote(text, highlight);
    if (hit) {
      const start = Math.max(0, hit.from - AROUND);
      const end = Math.min(text.length, hit.to + AROUND);
      return {
        ...none,
        before: `${start > 0 ? "… " : ""}${text.slice(start, hit.from).trim()}`,
        highlight: text.slice(hit.from, hit.to),
        after: `${text.slice(hit.to, end).trim()}${end < text.length ? " …" : ""}`,
      };
    }
    const from = isPdf && page && page > 1 ? pages!.slice(page - 1).join("\n\n") : text;
    return { ...none, after: `${from.slice(0, AROUND * 2)}${from.length > AROUND * 2 ? " …" : ""}`, isSummary: true };
  }, [file, isPdf, pdf, quote, page]);
}
