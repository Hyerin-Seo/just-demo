import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, BookMarked, ExternalLink, Globe, Highlighter, MessageCircle, RotateCw, X } from "lucide-react";
import type { ViewContext } from "@just-demo/tab-layout";
import { cx, notice } from "@just-demo/ui";
import { layout, useStore } from "../app/store";
import {
  HARVEST_CLIP_MIME,
  addPdfHighlightMark,
  clearActiveHarvestDrag,
  harvestToLibrary,
  pdfHighlightStore,
  readwisePrefsStore,
  setActiveHarvestDrag,
  setReadwisePrefs,
  type HarvestClipDragPayload,
} from "./doc-library-store";
import { inboxFilterStore, openInboxForSource } from "./ReadwiseNotebookPanel";
import { addChatContextChip } from "./store";

function normalizeExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function titleFromUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return url || "Web Viewer";
  }
}

const IFRAME_BLOCKED_HOSTS = [
  "notebooklm.google.com",
  "accounts.google.com",
  "docs.google.com",
  "drive.google.com",
  "mail.google.com",
  "google.com",
  "github.com",
  "notion.so",
  "figma.com",
  "x.com",
  "twitter.com",
];

function isIframeBlockedUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return IFRAME_BLOCKED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function WebViewerLeaf({ ctx }: { ctx: ViewContext }) {
  const initialUrl = String(ctx.tab.view.url ?? "");
  const [history, setHistory] = useState<string[]>(() => (initialUrl ? [initialUrl] : []));
  const [index, setIndex] = useState(0);
  const currentUrl = history[index] ?? initialUrl;
  const [inputUrl, setInputUrl] = useState(currentUrl);
  const [reloadKey, setReloadKey] = useState(0);
  const [showHint, setShowHint] = useState(true);
  const [clipOpen, setClipOpen] = useState(false);
  const [clipText, setClipText] = useState("");
  const [clipNote, setClipNote] = useState("");
  const hlState = useStore(pdfHighlightStore);
  const rwPrefs = useStore(readwisePrefsStore);
  const webMarksCount = currentUrl ? hlState.marks.filter((m) => m.pdfPath === currentUrl).length : 0;

  useEffect(() => {
    if (initialUrl && initialUrl !== history[index]) {
      setHistory([initialUrl]);
      setIndex(0);
      setInputUrl(initialUrl);
      setReloadKey((k) => k + 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUrl]);

  const navigate = (raw: string) => {
    const next = normalizeExternalUrl(raw);
    if (!next) return;
    const sliced = history.slice(0, index + 1);
    sliced.push(next);
    setHistory(sliced);
    setIndex(sliced.length - 1);
    setInputUrl(next);
    setReloadKey((k) => k + 1);
    layout.updateViewState(ctx.tab.id, { url: next, title: titleFromUrl(next) });
  };

  const canBack = index > 0;
  const canForward = index < history.length - 1;

  const goBack = () => {
    if (!canBack) return;
    const nextIdx = index - 1;
    setIndex(nextIdx);
    setInputUrl(history[nextIdx]);
    layout.updateViewState(ctx.tab.id, { url: history[nextIdx], title: titleFromUrl(history[nextIdx]) });
  };

  const goForward = () => {
    if (!canForward) return;
    const nextIdx = index + 1;
    setIndex(nextIdx);
    setInputUrl(history[nextIdx]);
    layout.updateViewState(ctx.tab.id, { url: history[nextIdx], title: titleFromUrl(history[nextIdx]) });
  };

  return (
    <div className="ob-webviewer">
      <div className="ob-webviewer-bar">
        <div className="ob-webviewer-nav">
          <button
            type="button"
            className={cx("jenni-header-icon-btn", !canBack && "is-disabled")}
            disabled={!canBack}
            title="뒤로"
            onClick={goBack}
          >
            <ArrowLeft size={14} />
          </button>
          <button
            type="button"
            className={cx("jenni-header-icon-btn", !canForward && "is-disabled")}
            disabled={!canForward}
            title="앞으로"
            onClick={goForward}
          >
            <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="jenni-header-icon-btn"
            title="새로고침"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            <RotateCw size={13} />
          </button>
        </div>

        <form
          className="ob-webviewer-url-form"
          draggable={Boolean(currentUrl)}
          title="주소창을 잡아 문서나 라이브러리에 드래그 앤 드롭"
          onDragStart={(e) => {
            if (!currentUrl) return;
            const pageTitle = String(ctx.tab.view.title ?? "") || titleFromUrl(currentUrl);
            const payload: HarvestClipDragPayload = {
              kind: "web",
              title: pageTitle,
              excerpt: currentUrl,
              insertText: `[${pageTitle}](${currentUrl})`,
              url: currentUrl,
              sourceRef: titleFromUrl(currentUrl),
            };
            setActiveHarvestDrag(payload);
            e.dataTransfer.setData(HARVEST_CLIP_MIME, JSON.stringify(payload));
            e.dataTransfer.setData("text/plain", payload.insertText);
            e.dataTransfer.effectAllowed = "copy";
          }}
          onDragEnd={() => clearActiveHarvestDrag()}
          onSubmit={(e) => {
            e.preventDefault();
            navigate(inputUrl);
          }}
        >
          <Globe size={13} className="ob-webviewer-url-icon" />
          <input
            type="text"
            className="ob-webviewer-url-input"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            placeholder="https://..."
            spellCheck={false}
          />
        </form>

        <div className="ob-webviewer-actions">
          <button
            type="button"
            className={cx("jenni-header-icon-btn", clipOpen && "is-active")}
            title="웹 페이지 본문 발췌 하이라이트 수집"
            onClick={() => setClipOpen((v) => !v)}
          >
            <Highlighter size={14} />
          </button>
          <button
            type="button"
            className={cx("jenni-header-icon-btn", Boolean(currentUrl && inboxFilterStore.get().sourcePath === currentUrl) && "is-active")}
            title={`수집함에서 보기 (${webMarksCount})`}
            onClick={() => currentUrl && openInboxForSource(currentUrl, titleFromUrl(currentUrl))}
          >
            <BookMarked size={14} />
          </button>
          <button
            type="button"
            className="jenni-header-icon-btn"
            title="채팅에서 인용"
            onClick={() => {
              if (!currentUrl) return;
              addChatContextChip({
                kind: "quote",
                label: titleFromUrl(currentUrl),
                detail: currentUrl,
              });
              notice("웹 링크를 AI 채팅에 추가했습니다.");
            }}
          >
            <MessageCircle size={14} />
          </button>
          <button
            type="button"
            className="jenni-header-icon-btn"
            title="외부 브라우저 새 탭으로 열기"
            onClick={() => {
              if (currentUrl) window.open(currentUrl, "_blank", "noopener,noreferrer");
            }}
          >
            <ExternalLink size={14} />
          </button>
        </div>
      </div>

      {clipOpen && currentUrl && (
        <form
          className="ob-webviewer-clip-bar"
          onSubmit={(e) => {
            e.preventDefault();
            const text = clipText.trim();
            if (!text) return;
            const hostLabel = titleFromUrl(currentUrl);
            addPdfHighlightMark({
              pdfPath: currentUrl,
              page: 1,
              rects: [],
              mediaKind: "web",
              url: currentUrl,
              title: text.slice(0, 64) + (text.length > 64 ? "…" : ""),
              excerpt: text,
              note: clipNote.trim() || undefined,
            });
            harvestToLibrary({
              kind: "highlight",
              title: text.slice(0, 64) + (text.length > 64 ? "…" : ""),
              insertText: text,
              meta: `웹 발췌 · ${hostLabel}`,
              excerpt: text,
              url: currentUrl,
              sourceRef: hostLabel,
              origin: "user",
            });
            setClipText("");
            setClipNote("");
            setClipOpen(false);
            openInboxForSource(currentUrl, titleFromUrl(currentUrl));
          }}
        >
          <Highlighter size={13} className="ob-webviewer-url-icon" />
          <input
            type="text"
            className="ob-webviewer-url-input"
            value={clipText}
            onChange={(e) => setClipText(e.target.value)}
            placeholder="웹 페이지에서 복사한 발췌 문장을 붙여넣고 Enter..."
            autoFocus
          />
          <input
            type="text"
            className="ob-webviewer-url-input"
            style={{ maxWidth: 180 }}
            value={clipNote}
            onChange={(e) => setClipNote(e.target.value)}
            placeholder="메모 / .h1 / #태그 (선택)"
          />
          <button type="submit" className="pdf-ai-sel-btn is-primary">
            발췌 수집
          </button>
          <button
            type="button"
            className="jenni-header-icon-btn"
            title="닫기"
            onClick={() => setClipOpen(false)}
          >
            <X size={13} />
          </button>
        </form>
      )}

      <div className="ob-webviewer-body rw-split-body">
        <div className="rw-split-main">
          {currentUrl ? (
            isIframeBlockedUrl(currentUrl) ? (
              <div className="ob-webviewer-blocked">
                <div className="ob-webviewer-blocked-card">
                  <Globe size={28} className="ob-webviewer-blocked-ico" />
                  <div className="ob-webviewer-blocked-title">{titleFromUrl(currentUrl)}</div>
                  <div className="ob-webviewer-blocked-url">{currentUrl}</div>
                  <p className="ob-webviewer-blocked-desc">
                    이 사이트는 브라우저 보안 정책(<code>X-Frame-Options</code> / 인증 리디렉션)으로 웹 목업 내 iframe 표시를 차단합니다.
                    <br />
                    데스크톱 앱에서는 내장 웹뷰로 바로 열리며, 지금 바로 확인하려면 아래 버튼으로 새 탭에서 열어보세요.
                  </p>
                  <button
                    type="button"
                    className="ob-webviewer-blocked-btn"
                    onClick={() => window.open(currentUrl, "_blank", "noopener,noreferrer")}
                  >
                    <span>새 탭에서 열기</span>
                    <ExternalLink size={13} />
                  </button>
                </div>
              </div>
            ) : (
              <iframe
                key={`${currentUrl}-${reloadKey}`}
                src={currentUrl}
                title={String(ctx.tab.view.title ?? currentUrl)}
                className="ob-webviewer-frame"
                sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
              />
            )
          ) : (
            <div className="ob-webviewer-empty">URL을 입력하고 Enter를 누르세요.</div>
          )}
        </div>
      </div>

      {showHint && currentUrl && (
        <div className="ob-webviewer-hint">
          <span>
            웹 브라우저 보안 정책(X-Frame-Options)으로 차단이 걸린 사이트는 빈 화면으로 표시될 수 있습니다 (데스크톱 앱에서는 제한 없이 열림).
          </span>
          <div className="ob-webviewer-hint-actions">
            <button
              type="button"
              className="ob-webviewer-hint-open"
              onClick={() => window.open(currentUrl, "_blank", "noopener,noreferrer")}
            >
              새 창에서 열기 <ExternalLink size={11} />
            </button>
            <button
              type="button"
              className="ob-webviewer-hint-close"
              aria-label="안내 닫기"
              onClick={() => setShowHint(false)}
            >
              <X size={12} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
