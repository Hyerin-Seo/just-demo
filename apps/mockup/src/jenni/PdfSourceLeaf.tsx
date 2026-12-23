import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PdfViewer, type PdfViewerState } from "@just-demo/editor";
import { notice } from "@just-demo/ui";
import { vault } from "../app/store";
import { PdfAiOverlay } from "./PdfAiOverlay";
import { loadPdfSummary, pdfSource } from "./pdf-summary";
import { ReaderToolbar, SourceTopbar } from "./ReaderBars";
import { jenniUi } from "./store";

/** A PDF of the vault in a tab: the PDF viewer under the same two bars as the source reader. */
export function PdfSourceLeaf({
  path,
  page,
  selection,
  nonce,
  leading,
  trailing,
}: {
  path: string;
  page: number;
  selection?: string | null;
  nonce?: number;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const docRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewer = useRef<PdfViewer | null>(null);
  const [state, setState] = useState<PdfViewerState>({ page, total: 0, scale: 1, fit: "width", spread: false, adapt: false, sidebar: null, searching: false });
  const file = vault.getFileByPath(path)!;
  const data = vault.read(file);
  const item = useMemo(() => pdfSource(path)!, [path]);

  useEffect(() => {
    if (!hostRef.current) return;
    const v = new PdfViewer(hostRef.current, {
      data,
      linktext: vault.generateLinkText(file, "", true),
      title: file.basename,
      page,
      selection,
      toolbar: false,
      findPlaceholder: "PDF에서 찾기",
      sidebar: jenniUi.get().sourcePagesOpen ? "thumbnails" : null,
      onState: setState,
      copy: (text) => {
        void navigator.clipboard?.writeText(text);
        notice("Copied to clipboard");
      },
    });
    viewer.current = v;
    void loadPdfSummary(path);
    return () => {
      v.destroy();
      viewer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, data]);

  useEffect(() => {
    viewer.current?.goToPage(page);
    viewer.current?.showSelection(page, selection);
  }, [page, selection, nonce]);

  const thumbs = state.sidebar === "thumbnails";
  return (
    <aside className="jn-reader-shell mod-tab" aria-label={`${item.title} PDF`}>
      <SourceTopbar item={item} page={state.page} leading={leading} trailing={trailing} />
      <div className="jn-reader-body">
        <div className="jn-reader-doc-pane" ref={docRef}>
          <ReaderToolbar
            page={state.page}
            total={state.total}
            onPage={(n) => viewer.current?.goToPage(n)}
            pagesOpen={thumbs}
            onTogglePages={() => {
              viewer.current?.setSidebar(thumbs ? null : "thumbnails");
              jenniUi.set({ sourcePagesOpen: !thumbs });
            }}
            zoom={Math.round(state.scale * 100)}
            onZoom={(dir) => viewer.current?.zoom(dir)}
            display={state}
            onDisplay={(patch) => viewer.current?.setDisplay(patch)}
            extraMenu={[
              {
                title: "목차 보기",
                checked: state.sidebar === "outline",
                onClick: () => viewer.current?.setSidebar(state.sidebar === "outline" ? null : "outline", true),
              },
            ]}
            searching={state.searching}
            onSearch={() => viewer.current?.toggleSearch()}
          />
          <div className="pdf-ai-shell">
            <div className="pdf-container" ref={hostRef} />
            <PdfAiOverlay hostRef={docRef} path={path} title={file.basename} />
          </div>
        </div>
      </div>
    </aside>
  );
}
