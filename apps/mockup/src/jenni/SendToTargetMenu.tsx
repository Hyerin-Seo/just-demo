import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  BookMarked,
  CornerDownLeft,
  FileText,
  ListTree,
  MessageSquareQuote,
  NotebookPen,
  Sparkles,
} from "lucide-react";
import { EditorSelection } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { setGhostSuggestion } from "@just-demo/editor";
import { generateNodeId, type OutlineNode } from "@vibe/outliner/core";
import { notice } from "@just-demo/ui";
import { activeEditor, getWritingTab, layout, vault, visibleTabs } from "../app/store";
import { readOutlineText, writeOutlineText } from "../outline/outline-document";
import { addDocLibraryItem } from "./doc-library-store";
import { saveSlotMemo, slotMemoStore } from "./slot-memo-store";
import { addChatContextChip } from "./store";

export interface SendTargetRequest {
  text: string;
  top: number;
  left: number;
  onDone?: () => void;
}

function cursorInsertPos(view: EditorView): number {
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  return line.to;
}

/** Insert text into the active CodeMirror Markdown editor as Ghost Text preview (or append directly if another `.md` tab). */
export function sendTextToMarkdown(
  targetPath: string,
  text: string,
  where: "cursor" | "end" = "cursor",
) {
  const cleanText = text.trim();
  if (!cleanText) return;

  const activeTab = getWritingTab();
  const view = activeEditor.api?.getEditorView();
  if (view && activeTab?.view.path === targetPath) {
    const pos = where === "cursor" ? cursorInsertPos(view) : view.state.doc.length;
    const charBefore = pos > 0 ? view.state.sliceDoc(pos - 1, pos) : "";
    const prefix =
      where === "end"
        ? pos > 0 && charBefore !== "\n"
          ? "\n\n"
          : ""
        : charBefore && charBefore !== "\n" && charBefore !== " "
          ? " "
          : "";

    view.dispatch({
      selection: EditorSelection.cursor(pos),
      effects: [
        setGhostSuggestion.of({
          pos,
          text: prefix + cleanText,
          authorLabel: "AI 제안",
        }),
        EditorView.scrollIntoView(pos, { y: "center" }),
      ],
    });
    view.focus();
    notice(
      where === "cursor"
        ? "커서 위치에 회색 미리보기를 띄웠습니다 — Tab/→ 또는 [수락]으로 반영"
        : "문서 끝에 회색 미리보기를 띄웠습니다 — Tab/→ 또는 [수락]으로 반영",
    );
    return;
  }

  const f = vault.getFileByPath(targetPath);
  if (!f || f.extension !== "md") return;
  const cur = vault.read(f);
  const next = cur.trimEnd() ? `${cur.trimEnd()}\n\n${cleanText}\n` : `${cleanText}\n`;
  vault.modify(f, next);
  notice(`"${f.basename}" 끝에 추가했습니다`);
}

/** Append text as bullet node(s) into an `.outline` file. */
export function sendTextToOutline(targetPath: string, text: string) {
  const cleanText = text.trim();
  if (!cleanText) return;
  const f = vault.getFileByPath(targetPath);
  if (!f || f.extension !== "outline") return;
  const { project } = readOutlineText(vault.read(f), f.basename);
  if (!project) return;

  const now = Date.now();
  const lines = cleanText
    .split("\n")
    .map((l) => l.replace(/^\s*(?:#{1,6}\s+|[-*•]\s+)/, "").trim())
    .filter(Boolean);

  if (lines.length === 0) return;

  const newNodes: OutlineNode[] =
    lines.length === 1
      ? [
          {
            id: generateNodeId(),
            text: lines[0],
            children: [],
            createdAt: now,
            updatedAt: now,
          },
        ]
      : [
          {
            id: generateNodeId(),
            text: lines[0],
            children: lines.slice(1).map((line) => ({
              id: generateNodeId(),
              text: line,
              children: [],
              createdAt: now,
              updatedAt: now,
            })),
            createdAt: now,
            updatedAt: now,
          },
        ];

  vault.modify(
    f,
    writeOutlineText(
      { ...project, rootNodes: [...project.rootNodes, ...newNodes], updatedAt: now },
      f.basename,
    ),
  );
  notice(`"${f.basename}.outline"에 불릿으로 추가했습니다`);
}

/** Append a new heading section to a `.md` file so it appears in both Scaffold and the document. */
export function sendTextToScaffold(targetPath: string, text: string) {
  const cleanText = text.trim();
  if (!cleanText) return;
  const f = vault.getFileByPath(targetPath);
  if (!f || f.extension !== "md") return;

  const lines = cleanText.split("\n").map((l) => l.trim()).filter(Boolean);
  const firstLine = (lines[0] ?? "새 섹션").replace(/^#{1,6}\s+/, "").replace(/^[-*•]\s+/, "");
  const title = firstLine.length > 48 ? `${firstLine.slice(0, 46)}…` : firstLine;
  const rest = lines.length > 1 ? lines.slice(1).join("\n") : cleanText;
  const block = `## ${title}\n\n${rest}\n`;

  const cur = vault.read(f);
  const next = cur.trimEnd() ? `${cur.trimEnd()}\n\n${block}` : block;
  vault.modify(f, next);
  notice(`"${f.basename}" Storyline에 새 섹션을 추가했습니다`);
}

/** Save text as a new Note card on the target document's Notes tab and reveal it. */
export function sendTextToNotes(targetPath: string, text: string) {
  const cleanText = text.trim();
  if (!cleanText) return;

  const view = activeEditor.api?.getEditorView();
  const activeTab = getWritingTab();
  const lineNo =
    view && activeTab?.view.path === targetPath
      ? view.state.doc.lineAt(view.state.selection.main.head).number
      : 1;

  const firstLine = cleanText
    .split("\n")[0]
    ?.replace(/^#{1,6}\s+/, "")
    .replace(/^[-*•]\s+/, "")
    .trim();
  const snippet = (firstLine || cleanText).slice(0, 36);

  const saved = saveSlotMemo({
    pagePath: targetPath,
    lineNo,
    anchorSnippet: snippet,
    memo: cleanText,
    sources: [],
    prompt: snippet || "AI 채팅 메모",
    draftText: "",
  });

  slotMemoStore.set({ activeSlotId: saved.id });
  // Ensure the target tab's inner sidebar is open and switched to Notes
  const targetTab = layout
    .getGroups()
    .flatMap((g) => g.tabs)
    .find((t) => t.view.path === targetPath);
  if (targetTab) {
    layout.updateViewState(targetTab.id, { scaffoldOpen: true });
  }
  window.dispatchEvent(
    new CustomEvent("jenni:open-note-detail", {
      detail: { slotId: saved.id, path: targetPath, zoom: false },
    }),
  );
  notice("Sticky 탭에 새 포스트잇으로 저장했습니다");
}

/** Smart 1-click default: sends to active `.outline` as bullet or active `.md` as Ghost Text. */
export function sendTextToSmartDefault(text: string, where: "cursor" | "end" = "cursor") {
  const writing = getWritingTab();
  const p = writing?.view.path;
  if (p && writing?.view.type === "outline") {
    sendTextToOutline(p, text);
    return;
  }
  if (p && writing?.view.type === "markdown") {
    sendTextToMarkdown(p, text, where);
    return;
  }
  // Fallback to any visible markdown/outline tab
  const vis = visibleTabs().find((t) => t.view.type === "markdown" || t.view.type === "outline");
  if (vis?.view.path) {
    if (vis.view.type === "outline") sendTextToOutline(vis.view.path, text);
    else sendTextToMarkdown(vis.view.path, text, where);
    return;
  }
  notice("열려 있는 문서가 없어 클립보드에 복사했습니다");
  void navigator.clipboard?.writeText(text);
}

/**
 * Shared multi-destination popover (`열린 문서` · `스캐폴드` · `Notes` · `AI 채팅` · `라이브러리`).
 */
export function SendToTargetPopover({
  request,
  onClose,
}: {
  request: SendTargetRequest | null;
  onClose: () => void;
}) {
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!request) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current?.contains(e.target as Node)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [request, onClose]);

  if (!request) return null;

  const vis = visibleTabs().filter(
    (t) => (t.view.type === "markdown" || t.view.type === "outline") && Boolean(t.view.path),
  );
  const mdTabs = vis.filter((t) => t.view.type === "markdown");
  const outlineTabs = vis.filter((t) => t.view.type === "outline");
  const primaryDocPath = getWritingTab()?.view.path ?? vis[0]?.view.path ?? "";
  const primaryMdPath = mdTabs[0]?.view.path ?? (primaryDocPath.endsWith(".md") ? primaryDocPath : "");

  const popW = 248;
  const popH = 290;
  const top = Math.max(12, Math.min(window.innerHeight - popH - 12, Math.round(request.top)));
  const left = Math.max(12, Math.min(window.innerWidth - popW - 12, Math.round(request.left)));

  const run = (fn: () => void) => {
    fn();
    request.onDone?.();
    onClose();
  };

  const shortName = (p: string) => (p.split("/").pop() ?? p).replace(/\.(md|outline)$/i, "");

  return createPortal(
    <div
      ref={popRef}
      className="jn-send-pop"
      style={{ top, left }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {(mdTabs.length > 0 || outlineTabs.length > 0) && (
        <div className="jn-send-group">
          <div className="jn-send-label">열린 문서에 추가</div>
          {mdTabs.map((t) => {
            const p = t.view.path!;
            return (
              <div key={t.id} className="jn-send-doc-pair">
                <button
                  type="button"
                  className="jn-send-item"
                  onClick={() => run(() => sendTextToMarkdown(p, request.text, "cursor"))}
                >
                  <FileText size={13} className="jn-send-ico" />
                  <span className="jn-send-text">{shortName(p)}.md</span>
                  <span className="jn-send-hint">커서</span>
                </button>
                <button
                  type="button"
                  className="jn-send-sub-btn"
                  title="문서 끝에 추가"
                  onClick={() => run(() => sendTextToMarkdown(p, request.text, "end"))}
                >
                  <CornerDownLeft size={11} />
                  <span>끝에</span>
                </button>
              </div>
            );
          })}
          {outlineTabs.map((t) => {
            const p = t.view.path!;
            return (
              <button
                key={t.id}
                type="button"
                className="jn-send-item"
                onClick={() => run(() => sendTextToOutline(p, request.text))}
              >
                <ListTree size={13} className="jn-send-ico" />
                <span className="jn-send-text">{shortName(p)}.outline</span>
                <span className="jn-send-hint">불릿</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="jn-send-group">
        <div className="jn-send-label">다른 영역으로 보내기</div>
        {primaryMdPath && (
          <button
            type="button"
            className="jn-send-item"
            onClick={() => run(() => sendTextToScaffold(primaryMdPath, request.text))}
          >
            <Sparkles size={13} className="jn-send-ico" />
            <span className="jn-send-text">Storyline 섹션으로 추가</span>
          </button>
        )}
        {primaryDocPath && (
          <button
            type="button"
            className="jn-send-item"
            onClick={() => run(() => sendTextToNotes(primaryDocPath, request.text))}
          >
            <NotebookPen size={13} className="jn-send-ico" />
            <span className="jn-send-text">Notes 메모로 저장</span>
            <span className="jn-send-hint">{shortName(primaryDocPath)}</span>
          </button>
        )}
        <button
          type="button"
          className="jn-send-item"
          onClick={() =>
            run(() => {
              const t = request.text.trim();
              addChatContextChip({
                kind: "quote",
                label: t.length > 26 ? `"${t.slice(0, 24)}…"` : `"${t}"`,
                detail: t,
              });
              notice("AI 채팅 입력창에 인용 첨부했습니다");
            })
          }
        >
          <MessageSquareQuote size={13} className="jn-send-ico" />
          <span className="jn-send-text">AI 채팅에 다시 첨부</span>
        </button>
        {primaryDocPath && (
          <button
            type="button"
            className="jn-send-item"
            onClick={() =>
              run(() => {
                const clean = request.text.trim();
                const title = clean.split("\n")[0]?.replace(/^#{1,6}\s+|^[-*•]\s+/, "").slice(0, 40) || "AI 발췌";
                addDocLibraryItem(primaryDocPath, {
                  kind: "highlight",
                  origin: "ai",
                  title,
                  insertText: `> ${clean}`,
                  meta: "AI 발췌 · AI 채팅 대화",
                  sourceRef: "AI 채팅 대화",
                  excerpt: clean.slice(0, 220),
                  selectedForAi: true,
                });
                notice(`"${shortName(primaryDocPath)}" 라이브러리 하이라이트로 저장했습니다`);
              })
            }
          >
            <BookMarked size={13} className="jn-send-ico" />
            <span className="jn-send-text">라이브러리 하이라이트로 저장</span>
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
