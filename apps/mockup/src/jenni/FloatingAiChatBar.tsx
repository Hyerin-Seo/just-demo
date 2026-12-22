import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUp, ChevronRight, FileText, PanelRightOpen, Paperclip } from "lucide-react";
import { cx } from "@just-demo/ui";
import { layout, settings, useStore } from "../app/store";
import { jenniUi, sendDummyChatMessage } from "./store";
import { VIBE_DOCS_REPORT_PATH } from "./vibe-docs-report";

const DOCS_PRIMARY_PROMPTS = [
  "지금 미구현된 S1~S4 항목 중 가장 먼저 구현할 1순위를 정리해줘",
  "집필 기준 노트에 내보내기 게이트 우선순위 추가해줘",
  "현재 구현 완료된 3대 매니저와 AI 기능을 한눈에 요약해줘",
];

const DOCS_MORE_PROMPTS = [
  "2-Kernel 백엔드 접합 시 가장 큰 리스크는 무엇인가요?",
  "이 보고서를 팀 공유용 3줄 요약으로 만들어줘",
];

const MD_PRIMARY_PROMPTS = [
  "현재 문서의 핵심 논지와 구조를 한눈에 요약해줘",
  "서론과 문헌 검토 사이의 논리적 연결을 더 매끄럽게 다듬어줘",
  "이 문서의 주장을 뒷받침할 최신 학술 인용 근거를 추천해줘",
];

const MD_MORE_PROMPTS = [
  "이 문서 전체 요약하기",
  "이 연구의 한계점과 보완할 부분은 무엇인가요?",
];

const PDF_PRIMARY_PROMPTS = [
  "이 PDF의 핵심 내용과 주요 자격 요건을 정리해줘",
  "추진 일정과 제출 형식·네이밍 규칙을 요약해줘",
  "이 문서에서 놓치기 쉬운 예외 조항이나 주의사항은 무엇인가요?",
];

const PDF_MORE_PROMPTS = [
  "이 PDF 요약하기",
  "핵심 내용을 현재 작성 중인 문서에 인용할 문장으로 만들어줘",
];

/**
 * Jenni AI-style floating bottom AI chat bar.
 * Visible over the main document whenever the right AI Chat panel is not open.
 * Focusing opens suggested questions; submitting or picking a prompt opens the right AI Chat panel.
 */
export function FloatingAiChatBar() {
  const s = useStore(settings);
  const j = useStore(jenniUi);
  const layoutState = useSyncExternalStore(layout.subscribe, layout.getState);
  void layoutState;

  const [value, setValue] = useState("");
  const [expanded, setExpanded] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isChatOpenOnRight = s.rightOpen && j.rightPanelMode === "chat";

  useEffect(() => {
    if (!expanded) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExpanded(false);
        inputRef.current?.blur();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  if (isChatOpenOnRight) return null;

  const activeTab = layout.getActiveTab();
  const isPdf = activeTab?.view.type === "pdf";
  const isVibeDocs = activeTab?.view.path === VIBE_DOCS_REPORT_PATH;
  const primaryPrompts = isPdf
    ? PDF_PRIMARY_PROMPTS
    : isVibeDocs
      ? DOCS_PRIMARY_PROMPTS
      : MD_PRIMARY_PROMPTS;
  const morePrompts = isPdf
    ? PDF_MORE_PROMPTS
    : isVibeDocs
      ? DOCS_MORE_PROMPTS
      : MD_MORE_PROMPTS;
  const attachedCount = (j.includeCurrentDoc ? 1 : 0) + j.contextChips.length + j.pendingImages.length;

  const openRightChat = (promptText?: string) => {
    const trimmed = (promptText ?? value).trim();
    if (trimmed) {
      sendDummyChatMessage(trimmed);
      setValue("");
    }
    setExpanded(false);
    settings.set({ rightOpen: true });
    jenniUi.set({
      rightPanelMode: "chat",
      chatFocusNonce: jenniUi.get().chatFocusNonce + 1,
    });
  };

  return (
    <div className="jenni-float-chat-wrap" ref={wrapRef}>
      {expanded && (
        <div className="jenni-float-popover" role="dialog" aria-label="AI 추천 질문">
          <div className="jenni-float-section-head">
            <span className="jenni-float-section-label">
              {isPdf ? "이 PDF에 대한 질문" : "이 문서에 대한 질문"}
            </span>
            <button
              type="button"
              className="jenni-float-dock-btn"
              title="우측 AI 채팅 패널로 열기"
              onClick={() => openRightChat()}
            >
              <PanelRightOpen size={12} />
              <span>우측에서 열기</span>
            </button>
          </div>

          <div className="jenni-float-prompt-list">
            {primaryPrompts.map((q) => (
              <button
                key={q}
                type="button"
                className="jenni-float-prompt-item"
                onClick={() => openRightChat(q)}
              >
                <span>{q}</span>
                <ChevronRight size={14} className="jenni-float-prompt-arrow" />
              </button>
            ))}
          </div>

          <div className="jenni-float-section-head mod-more">
            <span className="jenni-float-section-label">더 많은 질문</span>
          </div>

          <div className="jenni-float-prompt-list">
            {morePrompts.map((q) => (
              <button
                key={q}
                type="button"
                className="jenni-float-prompt-item"
                onClick={() => openRightChat(q)}
              >
                <span>{q}</span>
                <ChevronRight size={14} className="jenni-float-prompt-arrow" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={cx("jenni-float-bar", expanded && "is-focused")}>
        <div className="jenni-float-badges">
          <button
            type="button"
            className="jenni-float-badge-btn"
            title="현재 문서 컨텍스트 포함됨 · 클릭해 우측 AI 채팅 열기"
            onClick={() => openRightChat()}
          >
            <Paperclip size={13} />
            <span>{attachedCount}</span>
          </button>
          <button
            type="button"
            className="jenni-float-badge-btn"
            title="우측 AI 채팅 패널 열기"
            onClick={() => openRightChat()}
          >
            <FileText size={13} />
            <span>1</span>
          </button>
        </div>

        <input
          ref={inputRef}
          type="text"
          className="jenni-float-input"
          value={value}
          placeholder={isPdf ? "이 PDF에 대해 AI에게 질문..." : "이 문서에 대해 AI에게 질문..."}
          onFocus={() => setExpanded(true)}
          onClick={() => setExpanded(true)}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              openRightChat();
            }
          }}
        />

        <button
          type="button"
          className={cx("jenni-float-send", value.trim() && "is-ready")}
          aria-label="AI 채팅으로 보내기"
          title={value.trim() ? "질문 보내고 우측 AI 채팅 열기" : "우측 AI 채팅 패널 열기"}
          onClick={() => openRightChat()}
        >
          <ArrowUp size={15} strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}
