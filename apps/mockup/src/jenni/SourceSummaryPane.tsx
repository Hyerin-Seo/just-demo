import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageSquare, Plus, Quote, X } from "lucide-react";
import { cx } from "@just-demo/ui";
import { useStore } from "../app/store";
import { getSourceSummary, isPdfSource, loadPdfSummary, pdfSummaries } from "./pdf-summary";
import type { SummaryBullet } from "./source-summary";
import { askAboutSource, focusSourcePassage } from "./store";
import type { ChatSegment, CitationItem, ContextChip } from "./types";

/**
 * Right panel while reading a source: its AI summary, or its figures and tables. It swaps places with the
 * AI chat. Clicking a line moves the highlight in the source; asking a question continues in the chat.
 */
export function SourceSummaryPane({
  view,
  item,
  activeSummaryId,
  onInsert,
}: {
  view: "summary" | "figures";
  item: CitationItem;
  activeSummaryId: string | null;
  onInsert: (text: string, where: "cursor" | "end") => void;
}) {
  const [question, setQuestion] = useState("");
  const [attachedQuotes, setAttachedQuotes] = useState<ContextChip[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  useStore(pdfSummaries);
  const isPdf = isPdfSource(item);
  const summary = getSourceSummary(item);
  useEffect(() => {
    if (isPdf && item.vaultPath) void loadPdfSummary(item.vaultPath);
  }, [isPdf, item.vaultPath]);

  const attachSummaryBullet = (b: SummaryBullet) => {
    focusSourcePassage(item, b.passageId, b.page, b.id);
    const lineRange = `p.${b.page}`;
    setAttachedQuotes((prev) => {
      if (prev.some((c) => c.detail === b.text && c.lineRange === lineRange)) return prev;
      return [
        ...prev,
        {
          id: `sum-q-${b.id}-${Date.now()}`,
          kind: "quote",
          label: b.text.length > 26 ? `"${b.text.slice(0, 24)}…"` : `"${b.text}"`,
          lineRange,
          detail: b.text,
        },
      ];
    });
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const submitQuestion = () => {
    const trimmed = question.trim();
    if (!trimmed && attachedQuotes.length === 0) return;
    const segments: ChatSegment[] = [];
    for (const chip of attachedQuotes) {
      segments.push({ type: "chip", chip });
      segments.push({ type: "text", text: " " });
    }
    const promptText = trimmed || "선택한 요약 부분을 자세히 설명해줘";
    segments.push({ type: "text", text: promptText });
    askAboutSource(promptText, attachedQuotes.length > 0 ? segments : undefined);
    setQuestion("");
    setAttachedQuotes([]);
  };

  const canSubmit = Boolean(question.trim() || attachedQuotes.length > 0);

  const line = (b: SummaryBullet) => (
    <li key={b.id} className={cx("jn-sum-line", activeSummaryId === b.id && "is-selected")}>
      <button
        type="button"
        className="jn-sum-text"
        aria-pressed={activeSummaryId === b.id}
        title="원문에서 이 부분 보기"
        onClick={() => focusSourcePassage(item, b.passageId, b.page, b.id)}
      >
        {b.text} <span className="jn-page-pill">{b.page}쪽 &rsaquo;</span>
      </button>
      <span className="jn-sum-tools">
        <button
          type="button"
          title="이 부분으로 질문하기 (하단 질문창에 추가)"
          aria-label="이 부분으로 질문하기"
          onClick={() => attachSummaryBullet(b)}
        >
          <MessageSquare size={12} />
        </button>
        <button
          type="button"
          title="내 글에 넣기 (Shift+클릭: 문서 끝에)"
          aria-label="내 글에 넣기"
          onClick={(e) => onInsert(`${b.text} ${item.inlineLabel}`, e.shiftKey ? "end" : "cursor")}
        >
          <Plus size={12} />
        </button>
      </span>
    </li>
  );

  return (
    <div className="jn-sum-pane">
      <div className="jn-sum-scroll">
        {!summary ? (
          <p className="jn-sum-note">
            {summary === undefined
              ? "PDF를 읽는 중이에요…"
              : "글자를 읽을 수 없는 PDF예요. 위의 ‘선택 항목 설명’으로 영역을 골라 물어보세요."}
          </p>
        ) : view === "summary" ? (
          <>
            <section>
              <ul className="jn-sum-headline">{line(summary.headline)}</ul>
              {summary.topBullets.length > 0 && <ul>{summary.topBullets.map(line)}</ul>}
              {isPdf && <p className="jn-sum-note">AI가 아직 연결되지 않아, PDF 원문에서 문장을 그대로 뽑아 보여줘요.</p>}
            </section>
            {summary.sections.map((sec) => (
              <section key={sec.title}>
                <h3>{sec.title}</h3>
                <ul className={cx(sec.items.length === 1 && "is-single")}>{sec.items.map(line)}</ul>
              </section>
            ))}
          </>
        ) : summary.figures.length === 0 ? (
          <p className="jn-sum-note">이 PDF에서 ‘그림 1’, ‘표 1’ 같은 제목을 찾지 못했어요.</p>
        ) : (
          <section>
            <ul className="is-single">
              {summary.figures.map((f) => (
                <li key={f.summaryId} className="jn-sum-line">
                  <button
                    type="button"
                    className="jn-sum-text"
                    title="원문에서 보기"
                    onClick={() => focusSourcePassage(item, f.id, f.page, f.summaryId)}
                  >
                    <strong>{f.label}</strong> {f.caption} <span className="jn-page-pill">{f.page}쪽 &rsaquo;</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <form
        className={cx("jn-sum-ask", attachedQuotes.length > 0 && "has-chips")}
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion();
        }}
      >
        {attachedQuotes.length > 0 && (
          <div className="jn-sum-ask-chips">
            {attachedQuotes.map((chip) => (
              <span key={chip.id} className="jn-sum-ask-chip" title={chip.detail ?? chip.label}>
                <Quote size={10} />
                <span className="jn-sum-ask-chip-label">{chip.label}</span>
                {chip.lineRange && <span className="jn-sum-ask-chip-page">{chip.lineRange}</span>}
                <button
                  type="button"
                  className="jn-sum-ask-chip-x"
                  aria-label="인용 제거"
                  onClick={() => setAttachedQuotes((prev) => prev.filter((c) => c.id !== chip.id))}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="jn-sum-ask-row">
          <input
            ref={inputRef}
            type="text"
            value={question}
            placeholder={
              attachedQuotes.length > 0
                ? "선택한 내용에 대해 질문하기…"
                : "이 출처에 대해 질문하기…"
            }
            aria-label="이 출처에 대해 질문하기"
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button
            type="submit"
            className={cx("jenni-send-btn", canSubmit && "is-ready")}
            disabled={!canSubmit}
            aria-label="전송"
            title="전송 (AI 채팅으로 답변 보기)"
          >
            <ArrowUp size={15} />
          </button>
        </div>
      </form>
    </div>
  );
}
