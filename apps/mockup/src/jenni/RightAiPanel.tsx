import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsRight,
  Copy,
  CornerDownRight,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  Library,
  Loader2,
  Paperclip,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  SquarePen,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, layout, settings, useStore, vault } from "../app/store";
import { DUMMY_CHAT_HISTORY, DUMMY_CITATIONS } from "./dummy-data";
import {
  jenniUi,
  openCitationPopover,
  restoreDemoChat,
  runDummyReview,
  sendDummyChatMessage,
  startNewChat,
} from "./store";
import type { ChatMessage } from "./types";

function insertTextIntoActiveEditor(text: string) {
  const view = activeEditor.api?.getEditorView();
  if (!view) {
    notice("열려 있는 마크다운 편집기가 없어 클립보드에 복사했습니다");
    void navigator.clipboard?.writeText(text);
    return;
  }
  const end = view.state.doc.length;
  const prefix = end > 0 && !view.state.doc.toString().endsWith("\n") ? "\n\n" : "";
  view.dispatch({
    changes: { from: end, to: end, insert: prefix + text },
    selection: { anchor: end + prefix.length + text.length },
  });
  view.focus();
  notice("문서 끝에 추가되었습니다");
}

function messageToPlainText(msg: ChatMessage): string {
  if (msg.plainText) return msg.plainText;
  const parts: string[] = [];
  for (const sec of msg.sections ?? []) {
    if (sec.heading) parts.push(`### ${sec.heading}`);
    for (const b of sec.bullets ?? []) {
      const cit = b.citationId ? DUMMY_CITATIONS[b.citationId]?.inlineLabel : "";
      parts.push(`- ${b.lead ? `**${b.lead}** ` : ""}${b.text}${cit ? ` ${cit}` : ""}`);
    }
    for (const p of sec.paragraphs ?? []) parts.push(p);
  }
  return parts.join("\n\n");
}

export function RightAiPanel() {
  const j = useStore(jenniUi);
  const [historyOpen, setHistoryOpen] = useState(false);

  return (
    <aside className="jenni-right-panel" aria-label="AI 어시스턴트 패널">
      <div className="jenni-right-header">
        <div className="jenni-right-header-left">
          <button
            type="button"
            className="jenni-panel-icon-btn"
            aria-label="패널 접기"
            title="패널 접기"
            onClick={() => settings.set({ rightOpen: false })}
          >
            <ChevronsRight size={16} />
          </button>
          <span className="jenni-right-title">{j.rightPanelMode === "review" ? "검토" : "AI 채팅"}</span>
        </div>

        <div className="jenni-right-header-right">
          {j.rightPanelMode === "review" ? (
            <button
              type="button"
              className="jenni-panel-text-btn"
              onClick={() => jenniUi.set({ rightPanelMode: "chat" })}
            >
              AI 채팅으로
            </button>
          ) : (
            <>
              <div className="jenni-popover-anchor">
                <button
                  type="button"
                  className={cx("jenni-panel-icon-btn", historyOpen && "is-active")}
                  aria-label="대화 기록"
                  title="대화 기록"
                  onClick={() => setHistoryOpen((v) => !v)}
                >
                  <History size={16} />
                </button>
                {historyOpen && (
                  <div className="jenni-history-popover">
                    <div className="jenni-popover-head">
                      <span>대화 기록</span>
                      <button type="button" className="jenni-panel-icon-btn" onClick={() => setHistoryOpen(false)}>
                        <X size={13} />
                      </button>
                    </div>
                    <div className="jenni-history-list">
                      {DUMMY_CHAT_HISTORY.map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          className="jenni-history-item"
                          onClick={() => {
                            restoreDemoChat();
                            setHistoryOpen(false);
                            notice(`"${h.title}" 대화를 불러왔습니다 (더미)`);
                          }}
                        >
                          <div className="jenni-history-item-title">{h.title}</div>
                          <div className="jenni-history-item-sub">
                            <span>{h.preview}</span>
                            <span>{h.updatedAt}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="jenni-new-chat-btn"
                aria-label="새 대화"
                title="새 대화"
                onClick={() => {
                  if (j.messages.length === 0) {
                    restoreDemoChat();
                    notice("데모 대화를 복원했습니다");
                  } else {
                    startNewChat();
                  }
                }}
              >
                <SquarePen size={15} />
              </button>
            </>
          )}
        </div>
      </div>

      {j.rightPanelMode === "review" ? <ReviewPaneBody /> : <ChatPaneBody />}
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Chat Body + Composer                                                */
/* ------------------------------------------------------------------ */

function ChatPaneBody() {
  const j = useStore(jenniUi);
  const layoutState = useSyncExternalStore(layout.subscribe, layout.getState);
  void layoutState;

  const activePath = layout.getActiveTab()?.view.path ?? null;
  const activeFile = activePath ? vault.getFileByPath(activePath) : null;

  const [input, setInput] = useState("");
  const [mentionOpen, setMentionOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const vaultFiles = useMemo(() => vault.getFiles().slice(0, 8), [layoutState]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [j.messages.length]);

  const handleSend = () => {
    if (!input.trim()) return;
    sendDummyChatMessage(input);
    setInput("");
    setMentionOpen(false);
  };

  const handleInputChange = (val: string) => {
    setInput(val);
    setMentionOpen(/(^|\s)@[^\s]*$/.test(val));
  };

  const insertMention = (name: string, path: string) => {
    const next = input.replace(/@[^\s]*$/, `@${name} `);
    setInput(next);
    setMentionOpen(false);
    const exists = j.contextChips.some((c) => c.path === path);
    if (!exists) {
      jenniUi.set({
        contextChips: [
          ...j.contextChips,
          { id: `chip-${Date.now()}`, label: name, kind: path.endsWith(".pdf") ? "pdf" : "vault-file", path },
        ],
      });
    }
  };

  return (
    <div className="jenni-chat-body">
      <div className="jenni-chat-scroll" ref={scrollRef}>
        {j.messages.length === 0 ? (
          <div className="jenni-chat-empty">
            <div className="jenni-chat-empty-icon">
              <Sparkles size={20} />
            </div>
            <div className="jenni-chat-empty-title">문서와 볼트 자료를 바탕으로 질문해 보세요</div>
            <div className="jenni-chat-empty-sub">
              현재 문서나 @로 언급한 볼트 자료(PDF·노트·아웃라인)를 근거로 답변합니다.
            </div>
            <button type="button" className="jenni-restore-demo-btn" onClick={restoreDemoChat}>
              <RotateCcw size={13} />
              데모 대화 다시 보기
            </button>
          </div>
        ) : (
          j.messages.map((msg) => <ChatMessageCard key={msg.id} msg={msg} />)
        )}
      </div>

      {/* Bottom Composer — pixel-matched to Jenni AI */}
      <div className="jenni-composer-wrap">
        {mentionOpen && (
          <div className="jenni-mention-popover">
            <div className="jenni-mention-head">볼트 자료 언급 (@)</div>
            {vaultFiles.map((f) => (
              <button
                key={f.path}
                type="button"
                className="jenni-mention-item"
                onClick={() => insertMention(f.extension === "md" ? f.basename : f.name, f.path)}
              >
                <FileText size={13} />
                <span className="jenni-mention-name">{f.extension === "md" ? f.basename : f.name}</span>
                <span className="jenni-mention-ext">{f.extension.toUpperCase()}</span>
              </button>
            ))}
          </div>
        )}

        {/* Top context/toggle chip bar */}
        <div className="jenni-composer-chips">
          <div className="jenni-popover-anchor">
            <button
              type="button"
              className="jenni-chip-plus"
              aria-label="컨텍스트 추가"
              title="컨텍스트 추가"
              onClick={() => setAttachOpen((v) => !v)}
            >
              <Plus size={14} />
            </button>
            {attachOpen && (
              <div className="jenni-attach-popover">
                <button
                  type="button"
                  onClick={() => {
                    jenniUi.set({ includeCurrentDoc: true });
                    setAttachOpen(false);
                  }}
                >
                  <FileText size={13} /> 현재 문서 포함
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMentionOpen(true);
                    setAttachOpen(false);
                  }}
                >
                  <Library size={13} /> 볼트 파일에서 선택 (@)
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className={cx("jenni-chip-toggle", j.webSearchEnabled && "is-on")}
            onClick={() => jenniUi.set({ webSearchEnabled: !j.webSearchEnabled })}
          >
            <Globe size={13} />
            <span>웹 묻기</span>
          </button>

          <button
            type="button"
            className={cx("jenni-chip-toggle", j.libraryEnabled && "is-on")}
            onClick={() => jenniUi.set({ libraryEnabled: !j.libraryEnabled })}
          >
            <Library size={13} />
            <span>라이브러리 묻기</span>
          </button>

          {j.includeCurrentDoc && (
            <span className="jenni-chip-context" title={activeFile?.path ?? "현재 문서"}>
              <FileText size={12} />
              <span>현재 문서</span>
              <button
                type="button"
                aria-label="현재 문서 컨텍스트 제거"
                onClick={() => jenniUi.set({ includeCurrentDoc: false })}
              >
                <X size={11} />
              </button>
            </span>
          )}

          {j.contextChips.map((chip) => (
            <span key={chip.id} className="jenni-chip-context" title={chip.path ?? chip.label}>
              <FileText size={12} />
              <span>{chip.label}</span>
              <button
                type="button"
                aria-label="컨텍스트 제거"
                onClick={() =>
                  jenniUi.set({ contextChips: j.contextChips.filter((c) => c.id !== chip.id) })
                }
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>

        {/* Input box */}
        <div className="jenni-composer-box">
          <textarea
            className="jenni-composer-input"
            rows={2}
            placeholder="AI에게 질문, @를 사용하여 특정 PDF 언급..."
            value={input}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              } else if (e.key === "Escape") {
                setMentionOpen(false);
              }
            }}
          />
          <div className="jenni-composer-footer">
            <div className="jenni-composer-tools">
              <button
                type="button"
                className="jenni-panel-icon-btn"
                title="파일 첨부 (더미)"
                onClick={() => setMentionOpen((v) => !v)}
              >
                <Paperclip size={15} />
              </button>
              <button
                type="button"
                className="jenni-panel-icon-btn"
                title="이미지 첨부 (더미)"
                onClick={() => notice("이미지 첨부 (추후 연결 예정)")}
              >
                <ImageIcon size={15} />
              </button>
              <button
                type="button"
                className="jenni-panel-icon-btn"
                title="문서 프롬프트 열기"
                onClick={() => jenniUi.set({ promptDrawerOpen: true })}
              >
                <BookOpen size={15} />
              </button>
            </div>
            <button
              type="button"
              className={cx("jenni-send-btn", input.trim() && "is-ready")}
              aria-label="전송"
              title="전송"
              onClick={handleSend}
            >
              <ArrowUp size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ChatMessageCard({ msg }: { msg: ChatMessage }) {
  const [sourcesExpanded, setSourcesExpanded] = useState(false);
  const [sourceTab, setSourceTab] = useState<"refs" | "sources">("sources");
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<"up" | "down" | null>(msg.feedback ?? null);

  if (msg.role === "user") {
    return (
      <div className="jenni-msg-user">
        <div className="jenni-msg-user-bubble">{msg.plainText}</div>
      </div>
    );
  }

  const handleCopy = () => {
    void navigator.clipboard?.writeText(messageToPlainText(msg));
    setCopied(true);
    notice("답변이 복사되었습니다");
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="jenni-msg-assistant">
      {msg.sections?.map((sec, idx) => (
        <div key={idx} className="jenni-msg-section">
          {sec.heading && <h3 className="jenni-msg-heading">{sec.heading}</h3>}

          {sec.bullets && (
            <ul className="jenni-msg-bullets">
              {sec.bullets.map((b, bi) => {
                const cit = b.citationId ? DUMMY_CITATIONS[b.citationId] : null;
                return (
                  <li key={bi}>
                    {b.lead && <strong>{b.lead} </strong>}
                    <span>{b.text}</span>
                    {cit && (
                      <>
                        {" "}
                        <button
                          type="button"
                          className="jenni-inline-citation"
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            openCitationPopover(cit, { top: r.bottom + 6, left: r.left });
                          }}
                        >
                          {cit.inlineLabel}
                        </button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {sec.paragraphs?.map((p, pi) => (
            <p key={pi} className="jenni-msg-para">
              {p}
            </p>
          ))}
        </div>
      ))}

      {/* Action bar: 복사 / + 문서에 추가 / 👍 👎 */}
      <div className="jenni-msg-actions">
        <div className="jenni-msg-actions-left">
          <button type="button" className="jenni-msg-action-btn" onClick={handleCopy}>
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? "복사됨" : "복사"}</span>
          </button>
          <button
            type="button"
            className="jenni-msg-action-btn"
            onClick={() => insertTextIntoActiveEditor(messageToPlainText(msg))}
          >
            <Plus size={13} />
            <span>문서에 추가</span>
          </button>
        </div>
        <div className="jenni-msg-actions-right">
          <button
            type="button"
            className={cx("jenni-panel-icon-btn", feedback === "up" && "is-active")}
            aria-label="도움이 됨"
            onClick={() => setFeedback(feedback === "up" ? null : "up")}
          >
            <ThumbsUp size={13} />
          </button>
          <button
            type="button"
            className={cx("jenni-panel-icon-btn", feedback === "down" && "is-active")}
            aria-label="아쉬움"
            onClick={() => setFeedback(feedback === "down" ? null : "down")}
          >
            <ThumbsDown size={13} />
          </button>
        </div>
      </div>

      {/* Collapsible sources bundle ("18개의 출처 / APA (7th ed.)") */}
      {msg.sources && (
        <div className="jenni-sources-card">
          <button
            type="button"
            className="jenni-sources-header"
            onClick={() => setSourcesExpanded((v) => !v)}
          >
            <div className="jenni-sources-avatars" aria-hidden="true">
              <span className="jenni-src-dot mod-a">C</span>
              <span className="jenni-src-dot mod-b">d</span>
              <span className="jenni-src-dot mod-c">h</span>
            </div>
            <div className="jenni-sources-meta">
              <div className="jenni-sources-count">{msg.sources.count}개의 출처</div>
              <div className="jenni-sources-style">{msg.sources.styleLabel}</div>
            </div>
            <ChevronDown size={15} className={cx("jenni-sources-chevron", sourcesExpanded && "is-open")} />
          </button>

          {sourcesExpanded && (
            <div className="jenni-sources-drawer">
              <div className="jenni-sources-tabs">
                <button
                  type="button"
                  className={cx(sourceTab === "sources" && "is-active")}
                  onClick={() => setSourceTab("sources")}
                >
                  출처 ({msg.sources.items.length})
                </button>
                <button
                  type="button"
                  className={cx(sourceTab === "refs" && "is-active")}
                  onClick={() => setSourceTab("refs")}
                >
                  참고문헌
                </button>
              </div>
              <div className="jenni-sources-list">
                {msg.sources.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="jenni-source-row"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      openCitationPopover(item, { top: r.bottom + 6, left: r.left - 40 });
                    }}
                  >
                    <div className="jenni-source-row-title">{item.title}</div>
                    <div className="jenni-source-row-sub">
                      {item.authors} · {item.venue} ({item.year})
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Follow-up question chips */}
      {msg.followUps && msg.followUps.length > 0 && (
        <div className="jenni-followups">
          {msg.followUps.map((q, qi) => (
            <button
              key={qi}
              type="button"
              className="jenni-followup-btn"
              onClick={() => sendDummyChatMessage(q)}
            >
              <CornerDownRight size={13} />
              <span>{q}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Review Panel Body (검토)                                            */
/* ------------------------------------------------------------------ */

function ReviewPaneBody() {
  const j = useStore(jenniUi);

  return (
    <div className="jenni-review-body">
      <div className="jenni-review-intro">
        <div className="jenni-review-intro-title">문서 검토</div>
        <div className="jenni-review-intro-sub">
          현재 열려 있는 문서의 근거·논리·문체를 항목별로 점검합니다. (더미 인터랙션)
        </div>
      </div>

      <div className="jenni-review-list">
        {j.reviews.map((rev) => (
          <div key={rev.id} className="jenni-review-card">
            <div className="jenni-review-card-top">
              <div className="jenni-review-card-title">
                <ShieldCheck size={15} />
                <span>{rev.title}</span>
              </div>
              <button
                type="button"
                className="jenni-review-run-btn"
                disabled={rev.status === "scanning"}
                onClick={() => runDummyReview(rev.id)}
              >
                {rev.status === "scanning" ? (
                  <>
                    <Loader2 size={12} className="jenni-spin" /> 스캔 중
                  </>
                ) : rev.status === "ok" ? (
                  "다시 스캔"
                ) : (
                  "검토 실행"
                )}
              </button>
            </div>
            <p className="jenni-review-card-desc">{rev.description}</p>
            {rev.status === "ok" && (
              <div className="jenni-review-ok">
                <Check size={13} />
                <span>{rev.summary}</span>
                {rev.lastRun && <span className="jenni-review-time">{rev.lastRun}</span>}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="jenni-review-next">
        <span>다음으로 시도하기</span>
        <button
          type="button"
          className="jenni-review-next-btn"
          onClick={() => jenniUi.set({ rightPanelMode: "chat" })}
        >
          <span>AI 채팅에서 문헌 검토 이어가기</span>
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
