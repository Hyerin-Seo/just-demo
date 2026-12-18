import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, Globe, MessageSquarePlus, RotateCw, X } from "lucide-react";
import type { ViewContext } from "@just-demo/tab-layout";
import { cx, notice } from "@just-demo/ui";
import { layout } from "../app/store";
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

export function WebViewerLeaf({ ctx }: { ctx: ViewContext }) {
  const initialUrl = String(ctx.tab.view.url ?? "");
  const [history, setHistory] = useState<string[]>(() => (initialUrl ? [initialUrl] : []));
  const [index, setIndex] = useState(0);
  const currentUrl = history[index] ?? initialUrl;
  const [inputUrl, setInputUrl] = useState(currentUrl);
  const [reloadKey, setReloadKey] = useState(0);
  const [showHint, setShowHint] = useState(true);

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
            className="jenni-header-icon-btn"
            title="이 웹 링크를 AI 채팅 컨텍스트에 추가"
            onClick={() => {
              if (!currentUrl) return;
              addChatContextChip({
                kind: "quote",
                label: titleFromUrl(currentUrl),
                detail: currentUrl,
              });
              notice("웹 링크를 AI 채팅 컨텍스트에 추가했습니다.");
            }}
          >
            <MessageSquarePlus size={14} />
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

      <div className="ob-webviewer-body">
        {currentUrl ? (
          <iframe
            key={`${currentUrl}-${reloadKey}`}
            src={currentUrl}
            title={String(ctx.tab.view.title ?? currentUrl)}
            className="ob-webviewer-frame"
            sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="ob-webviewer-empty">URL을 입력하고 Enter를 누르세요.</div>
        )}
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
