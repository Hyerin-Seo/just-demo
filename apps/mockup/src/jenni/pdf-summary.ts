import { readPdfText, type PdfTextItem } from "@just-demo/editor";
import { createStore, vault } from "../app/store";
import { buildPaperSummary, type SourceSummary, type SummaryBullet } from "./source-summary";
import type { CitationItem } from "./types";

/*
 * Summary of a real PDF in the vault. No AI is connected yet, so the lines are sentences taken from the
 * PDF itself, never invented ones; `passageId` is the `selection=` that highlights the sentence.
 */

const PDF_ID = "pdf:";

export const isPdfSource = (item: CitationItem) => item.id.startsWith(PDF_ID);

/** Keyed by path; `data` tells a replaced file from the one that was read. */
export const pdfSummaries = createStore<Record<string, { data: string; summary: SourceSummary | null }>>({});
const loading = new Map<string, string>();

export function pdfSource(path: string): CitationItem | null {
  const file = vault.getFileByPath(path);
  if (!file) return null;
  return {
    id: PDF_ID + path,
    inlineLabel: `[[${vault.generateLinkText(file, "", true)}]]`,
    narrativeLabel: file.basename,
    title: file.basename,
    authors: "볼트 PDF",
    venue: path,
    year: 0,
    type: "볼트 자료",
    abstract: pdfSummaries.get()[path]?.summary?.sections[0]?.items[0]?.text ?? "",
    vaultPath: path,
    previewKind: "pdf",
  };
}

/** `undefined`: still being read. `null`: the PDF has no readable text (a scan, for example). */
export function getSourceSummary(item: CitationItem): SourceSummary | null | undefined {
  if (!isPdfSource(item)) return buildPaperSummary(item);
  return pdfSummaries.get()[item.vaultPath ?? ""]?.summary;
}

export async function loadPdfSummary(path: string) {
  const file = vault.getFileByPath(path);
  if (!file) return;
  const data = vault.read(file);
  if (pdfSummaries.get()[path]?.data === data || loading.get(path) === data) return;
  loading.set(path, data);
  const pages = await readPdfText(data).catch(() => []);
  loading.delete(path);
  pdfSummaries.set({ [path]: { data, summary: summarize(file.basename, pages) } });
}

interface Sentence {
  text: string;
  selection: string;
}

/** Split a page into sentences, also breaking where the letter size changes (headings). */
export function pageSentences(items: PdfTextItem[]): Sentence[] {
  const out: Sentence[] = [];
  let chars: Array<{ ch: string; item: number; offset: number }> = [];
  const flush = () => {
    while (chars.length && /\s/.test(chars[0].ch)) chars.shift();
    while (chars.length && /\s/.test(chars[chars.length - 1].ch)) chars.pop();
    if (chars.length) {
      const [a, b] = [chars[0], chars[chars.length - 1]];
      const text = chars.map((c) => c.ch).join("").replace(/\s+/g, " ");
      out.push({ text, selection: `${a.item},${a.offset},${b.item},${b.offset + 1}` });
    }
    chars = [];
  };
  let size = 0;
  items.forEach((it, item) => {
    if (it.str.trim()) {
      if (size && Math.abs(it.size - size) > size * 0.12) flush();
      size = it.size;
    }
    [...it.str].forEach((_, offset) => {
      const ch = it.str[offset];
      if (/\s/.test(ch) && /[.!?。]/.test(chars[chars.length - 1]?.ch ?? "")) flush();
      else chars.push({ ch, item, offset });
    });
    if (it.eol) {
      if (/[.!?。]/.test(chars[chars.length - 1]?.ch ?? "")) flush();
      else if (chars.length) chars.push({ ch: " ", item, offset: Math.max(0, it.str.length - 1) });
    }
  });
  flush();
  return out;
}

const shorten = (text: string) => (text.length > 150 ? `${text.slice(0, 148)}…` : text);

function summarize(title: string, pages: PdfTextItem[][]): SourceSummary | null {
  const sentences = pages.map(pageSentences);
  const first = sentences.findIndex((s) => s.length > 0);
  if (first === -1) return null;
  const sections = sentences.flatMap((list, i) => {
    const full = list.filter((s) => s.text.length >= 15 && /[.!?。]$/.test(s.text));
    const picks = (full.length ? full : list.filter((s) => s.text.length >= 6)).slice(0, 2);
    const items: SummaryBullet[] = picks.map((s, n) => ({ id: `pdf-${i + 1}-${n}`, passageId: s.selection, text: shorten(s.text), page: i + 1 }));
    return items.length ? [{ title: `${i + 1}쪽`, items }] : [];
  });
  return {
    headline: { id: "pdf-head", passageId: sentences[first][0].selection, text: `${title} · 모두 ${pages.length}쪽인 PDF예요.`, page: first + 1 },
    topBullets: [],
    sections,
    figures: sentences.flatMap((list, i) =>
      list.flatMap((s, n) => {
        const m = /^((?:그림|표|도표|Figure|Fig\.?|Table)\s*\d+[.:]?)\s*(.*)$/i.exec(s.text);
        return m ? [{ id: s.selection, label: m[1], caption: shorten(m[2]), page: i + 1, summaryId: `pdf-fig-${i + 1}-${n}` }] : [];
      }),
    ),
  };
}
