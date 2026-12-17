import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  FileCode2,
  FileDiff,
  FileText,
  Hand,
  History,
  Loader2,
  Paperclip,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { DRAG_MIME, cx } from "@just-demo/ui";
import { layout, openFile, useStore, vault } from "../app/store";
import { diffStats } from "./diff-model";
import {
  AVAILABLE_MODELS,
  acceptAll,
  acceptFile,
  attachContextPath,
  clearChat,
  diffStore,
  openDiffReview,
  rejectAll,
  rejectFile,
  removeAttachedContext,
  restoreHistorySnapshot,
  sendChatPrompt,
  setMessageFeedback,
  setModel,
  setPermissionMode,
  toggleAttachedRole,
  toggleAutoAttachActive,
  type ChatMessage,
  type PermissionMode,
} from "./diff-store";

const MODE_META: Record<PermissionMode, { label: string; icon: React.ComponentType<{ className?: string }>; hint: string }> = {
  "auto-stage": { label: "자동 제출", icon: ShieldCheck, hint: "수정안을 Staged Diff로 자동 제출 (원본 보호)" },
  ask: { label: "매번 확인", icon: Hand, hint: "변경안마다 사수 확인 후 반영" },
  plan: { label: "계획만", icon: Eye, hint: "문서를 바꾸지 않고 수정 계획만 제안" },
};

const QUICK_PROMPTS = [
  {
    label: "현재 문서를 핵심 요약 포함해 매끄럽게 다듬어줘",
    prompt: "현재 문서를 핵심 요약 포함해 매끄럽게 다듬어줘",
  },
  {
    label: "독자 관점에서 근거·체크포인트 보강해줘",
    prompt: "독자 관점에서 근거와 검토 체크포인트를 보강해줘",
  },
  {
    label: "문서 구조만 먼저 점검하고 수정 계획 세워줘",
    prompt: "현재 문서 구조를 점검하고 개선할 수정 계획을 정리해줘",
  },
];

function formatRelativeTime(ts: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 45) return "방금 전";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  return `${Math.floor(min / 60)}h ago`;
}

/** Render inline markdown: **bold**, `code`, and [[path]] clickable IDE file links. */
function renderInline(line: string, onOpenPath: (path: string) => void): React.ReactNode[] {
  const tokenRe = /(\[\[[^\]]+\]\]|\*\*[^*]+\*\*|`[^`]+`)/g;
  const parts = line.split(tokenRe);
  return parts.map((part, idx) => {
    if (part.startsWith("[[") && part.endsWith("]]")) {
      const targetPath = part.slice(2, -2);
      const file = vault.getFileByPath(targetPath);
      const label = file?.name ?? targetPath.split("/").pop() ?? targetPath;
      const ext = (file?.extension ?? label.split(".").pop() ?? "md").toUpperCase();
      return (
        <button
          key={idx}
          type="button"
          className="ide-file-link"
          title={`${targetPath} 열기`}
          onClick={() => onOpenPath(targetPath)}
        >
          <span className={cx("ide-file-link-badge", `ext-${ext.toLowerCase()}`)}>{ext.slice(0, 3)}</span>
          <span className="ide-file-link-name">{label}</span>
        </button>
      );
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={idx} className="ide-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function RichMessageBody({ text, onOpenPath }: { text: string; onOpenPath: (path: string) => void }) {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (key: string) => {
    if (!listItems.length) return;
    blocks.push(
      <ul key={key} className="ide-msg-list">
        {listItems.map((item, i) => (
          <li key={i}>{renderInline(item, onOpenPath)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((raw, idx) => {
    const line = raw.trimEnd();
    if (line.startsWith("- ")) {
      listItems.push(line.slice(2));
      return;
    }
    flushList(`ul-${idx}`);
    if (!line.trim()) {
      blocks.push(<div key={`sp-${idx}`} className="ide-msg-spacer" />);
    } else if (line.startsWith("### ")) {
      blocks.push(
        <div key={`h3-${idx}`} className="ide-msg-h3">
          {renderInline(line.slice(4), onOpenPath)}
        </div>,
      );
    } else {
      blocks.push(
        <p key={`p-${idx}`} className="ide-msg-p">
          {renderInline(line, onOpenPath)}
        </p>,
      );
    }
  });
  flushList("ul-end");
  return <div className="ide-msg-body">{blocks}</div>;
}

function StepsBlock({ msg }: { msg: ChatMessage }) {
  const [open, setOpen] = useState(false);
  if (!msg.steps || msg.steps.length === 0) return null;
  const doneCount = msg.steps.filter((s) => s.status === "done").length;
  const running = doneCount < msg.steps.length;

  return (
    <div className="ide-steps-block">
      <button type="button" className="ide-steps-toggle" onClick={() => setOpen((v) => !v)}>
        {running ? (
          <Loader2 className="svg-icon is-spin" />
        ) : open ? (
          <ChevronDown className="svg-icon" />
        ) : (
          <ChevronRight className="svg-icon" />
        )}
        <span>
          {running
            ? `작업 중… · ${doneCount}/${msg.steps.length} steps`
            : `Worked for ${msg.workedSeconds ?? 1}s · ${doneCount}/${msg.steps.length} steps`}
        </span>
      </button>
      {(open || running) && (
        <ul className="ide-steps-list">
          {msg.steps.map((s, i) => (
            <li key={i} className={cx("ide-step-item", `is-${s.status}`)}>
              {s.status === "done" ? <Check className="svg-icon" /> : <Loader2 className="svg-icon is-spin" />}
              <span>{s.label}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function AiChatPane() {
  const st = useStore(diffStore);
  const [input, setInput] = useState("");
  const [changesExpanded, setChangesExpanded] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerIndex, setPickerIndex] = useState(0);
  const [dropping, setDropping] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const dragDepth = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const activeTabPath = layout.getActiveTab()?.view.path ?? null;
  const activeFile = activeTabPath ? vault.getFileByPath(activeTabPath) : null;
  const proposals = Object.values(st.proposals).filter((p) => p.original !== p.proposed);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [st.messages.length, st.busy]);

  const vaultFiles = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return vault
      .getFiles()
      .filter((f) => !q || f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q))
      .slice(0, 12);
  }, [pickerQuery, pickerOpen]);

  const handleInputChange = (val: string) => {
    setInput(val);
    const match = /(?:^|\s)@([^\s]*)$/.exec(val);
    if (match) {
      setPickerOpen(true);
      setPickerQuery(match[1]);
      setPickerIndex(0);
    } else if (pickerOpen && !val.includes("@")) {
      setPickerOpen(false);
    }
  };

  const selectPickerFile = (path: string) => {
    attachContextPath(path, "reference");
    setInput((prev) => prev.replace(/(?:^|\s)@([^\s]*)$/, " ").trimStart());
    setPickerOpen(false);
    setPickerQuery("");
    textareaRef.current?.focus();
  };

  const submit = () => {
    if (!input.trim() || st.busy) return;
    sendChatPrompt(input);
    setInput("");
    setPickerOpen(false);
  };

  const handleCopy = (msg: ChatMessage) => {
    void navigator.clipboard?.writeText(msg.text);
    setCopiedId(msg.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === msg.id ? null : cur)), 1400);
  };

  const cycleMode = () => {
    const order: PermissionMode[] = ["auto-stage", "ask", "plan"];
    const next = order[(order.indexOf(st.permissionMode) + 1) % order.length];
    setPermissionMode(next);
  };

  const ModeIcon = MODE_META[st.permissionMode].icon;

  const canAcceptDrag = (dt: DataTransfer | null) => Boolean(dt && dt.types.includes(DRAG_MIME));

  const onDragEnter = (e: React.DragEvent) => {
    if (!canAcceptDrag(e.dataTransfer)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDropping(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    if (!canAcceptDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropping(false);
  };
  const onDrop = (e: React.DragEvent) => {
    dragDepth.current = 0;
    setDropping(false);
    if (!canAcceptDrag(e.dataTransfer)) return;
    e.preventDefault();
    try {
      const raw = e.dataTransfer.getData(DRAG_MIME);
      const parsed = JSON.parse(raw) as { paths?: string[]; path?: string };
      const paths = parsed.paths ?? (parsed.path ? [parsed.path] : []);
      for (const p of paths) attachContextPath(p, "reference");
    } catch {
      /* ignore malformed drag payload */
    }
  };

  return (
    <div
      className="ide-ai-panel"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {dropping && (
        <div className="ide-drop-overlay">
          <Paperclip className="svg-icon" />
          <div className="ide-drop-title">여기에 놓아 컨텍스트 첨부</div>
          <div className="ide-drop-desc">파일이 칩으로 붙습니다. 칩을 눌러 대상 · 참조 역할을 바꿀 수 있어요.</div>
        </div>
      )}

      {/* Top IDE Header */}
      <div className="ide-ai-header">
        <div className="ide-ai-header-left">
          <Sparkles className="svg-icon ide-accent-icon" />
          <span className="ide-ai-title">AI 어시스턴트</span>
        </div>
        <div className="ide-ai-header-actions">
          <button
            type="button"
            className={cx("ide-mode-pill", `mod-${st.permissionMode}`)}
            title={MODE_META[st.permissionMode].hint}
            onClick={cycleMode}
          >
            <ModeIcon className="svg-icon" />
            <span>{MODE_META[st.permissionMode].label}</span>
          </button>
          <button
            type="button"
            className={cx("clickable-icon ide-history-btn", historyOpen && "is-active")}
            title="버전 히스토리 스냅샷"
            aria-label="버전 히스토리"
            onClick={() => setHistoryOpen((v) => !v)}
          >
            <History className="svg-icon" />
            {st.history.length > 0 && <span className="ide-history-count">{st.history.length}</span>}
          </button>
          <button
            type="button"
            className="clickable-icon"
            title="새 대화"
            aria-label="새 대화"
            onClick={clearChat}
          >
            <RotateCcw className="svg-icon" />
          </button>
        </div>
      </div>

      {historyOpen ? (
        <div className="ide-history-pane">
          <div className="ide-history-pane-head">
            <span>버전 히스토리 (반영된 스냅샷)</span>
            <button type="button" className="ide-history-back" onClick={() => setHistoryOpen(false)}>
              채팅으로 돌아가기
            </button>
          </div>
          {st.history.length === 0 ? (
            <div className="ide-history-empty">
              아직 원본에 반영된 스냅샷이 없습니다. AI 수정안을 <strong>Accept</strong>하면 여기에 자동 기록됩니다.
            </div>
          ) : (
            <div className="ide-history-list">
              {st.history.map((h) => (
                <div key={h.id} className="ide-history-item">
                  <div className="ide-history-item-top">
                    <span className="ide-history-file">{vault.getFileByPath(h.path)?.name ?? h.path}</span>
                    <span className="ide-history-time">{formatRelativeTime(h.timestamp)}</span>
                  </div>
                  <div className="ide-history-title">{h.title}</div>
                  <div className="ide-history-item-bottom">
                    <div className="ide-history-stats">
                      <span className="diff-stat-add">+{h.added}</span>
                      <span className="diff-stat-del">-{h.removed}</span>
                    </div>
                    <button
                      type="button"
                      className="ide-mini-review-btn"
                      onClick={() => {
                        restoreHistorySnapshot(h.id);
                        setHistoryOpen(false);
                      }}
                    >
                      이전과 비교/복원
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
      {/* Conversation Thread */}
      <div className="ide-ai-thread" ref={listRef}>
        {st.messages.length === 0 ? (
          <div className="ide-ai-empty">
            <div className="ide-ai-empty-icon">
              <Sparkles className="svg-icon" />
            </div>
            <div className="ide-ai-empty-title">무엇을 함께 다듬어볼까요?</div>
            <div className="ide-ai-empty-desc">
              좌측 탐색기에서 파일을 끌어다 놓거나 <code>@</code>로 문서를 첨부해 지시할 수 있습니다.
              수정안은 원본을 덮어쓰지 않고 Diff 시안으로 올라옵니다.
            </div>
            <div className="ide-quick-list">
              {QUICK_PROMPTS.map((q) => (
                <button key={q.label} type="button" className="ide-quick-btn" onClick={() => sendChatPrompt(q.prompt)}>
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          st.messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="ide-msg-user-wrap">
                {m.attachedRefs && m.attachedRefs.length > 0 && (
                  <div className="ide-msg-user-chips">
                    {m.attachedRefs.map((r) => (
                      <button
                        key={r.path}
                        type="button"
                        className="ide-mini-ref-chip"
                        onClick={() => openFile(r.path, "current")}
                      >
                        <FileText className="svg-icon" />
                        <span>{r.name}</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="ide-msg-user-bubble">{m.text}</div>
              </div>
            ) : (
              <div key={m.id} className="ide-msg-ai-wrap">
                <StepsBlock msg={m} />
                {m.text && <RichMessageBody text={m.text} onOpenPath={(p) => openFile(p, "current")} />}

                {/* IDE-style inline "N files changed +A -R > [Review]" card */}
                {m.changes && m.changes.length > 0 && (
                  <div className="ide-review-card">
                    {m.changes.map((c) => {
                      const stillPending = Boolean(st.proposals[c.path]);
                      return (
                        <div key={c.path} className="ide-review-card-row">
                          <button
                            type="button"
                            className="ide-review-card-info"
                            onClick={() => (stillPending ? openDiffReview(c.path) : openFile(c.path, "current"))}
                          >
                            <span className="ide-review-count">1 file changed</span>
                            <span className="diff-stat-add">+{c.added}</span>
                            <span className="diff-stat-del">-{c.removed}</span>
                            <ChevronRight className="svg-icon" />
                          </button>
                          <button
                            type="button"
                            className={cx("ide-review-btn", !stillPending && "is-resolved")}
                            onClick={() => (stillPending ? openDiffReview(c.path) : openFile(c.path, "current"))}
                          >
                            <FileDiff className="svg-icon" />
                            <span>{stillPending ? "Review" : "열기"}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {m.text && (
                  <div className="ide-msg-footer">
                    <button
                      type="button"
                      className="clickable-icon"
                      title="복사"
                      onClick={() => handleCopy(m)}
                    >
                      {copiedId === m.id ? <Check className="svg-icon" /> : <Copy className="svg-icon" />}
                    </button>
                    <button
                      type="button"
                      className={cx("clickable-icon", m.feedback === "up" && "is-active")}
                      title="도움이 됨"
                      onClick={() => setMessageFeedback(m.id, "up")}
                    >
                      <ThumbsUp className="svg-icon" />
                    </button>
                    <button
                      type="button"
                      className={cx("clickable-icon", m.feedback === "down" && "is-active")}
                      title="아쉬움"
                      onClick={() => setMessageFeedback(m.id, "down")}
                    >
                      <ThumbsDown className="svg-icon" />
                    </button>
                    <span className="ide-msg-time">{formatRelativeTime(m.timestamp)}</span>
                  </div>
                )}
              </div>
            ),
          )
        )}
      </div>

      {/* Antigravity IDE Changes Bar right above composer */}
      {proposals.length > 0 && (
        <div className="ide-changes-bar">
          <div className="ide-changes-bar-top">
            <button
              type="button"
              className="ide-changes-toggle"
              onClick={() => setChangesExpanded((v) => !v)}
            >
              {changesExpanded ? <ChevronDown className="svg-icon" /> : <ChevronRight className="svg-icon" />}
              <span>
                {proposals.length} {proposals.length === 1 ? "File" : "Files"} With Changes
              </span>
            </button>
            <div className="ide-changes-actions">
              <button type="button" className="ide-btn-reject" onClick={rejectAll}>
                Reject all
              </button>
              <button type="button" className="ide-btn-accept" onClick={acceptAll}>
                Accept all
              </button>
            </div>
          </div>

          {changesExpanded && (
            <div className="ide-changes-list">
              {proposals.map((p) => {
                const s = diffStats(p.original, p.proposed);
                const name = vault.getFileByPath(p.path)?.name ?? p.path;
                const isReviewing = Boolean(st.diffViewOpenFor[p.path]);
                return (
                  <div key={p.path} className={cx("ide-change-row", isReviewing && "is-active")}>
                    <button
                      type="button"
                      className="ide-change-file"
                      onClick={() => openDiffReview(p.path)}
                      title={`${p.path} Diff 비교 열기`}
                    >
                      <span className="ide-change-badge">M</span>
                      <span className="diff-stat-add">+{s.added}</span>
                      <span className="diff-stat-del">-{s.removed}</span>
                      <span className="ide-change-name">{name}</span>
                    </button>
                    <div className="ide-change-row-btns">
                      <button
                        type="button"
                        className="ide-mini-review-btn"
                        title="Diff 바로 비교"
                        onClick={() => openDiffReview(p.path)}
                      >
                        Review
                      </button>
                      <button type="button" className="clickable-icon" title="반려" onClick={() => rejectFile(p.path)}>
                        <X className="svg-icon" />
                      </button>
                      <button type="button" className="clickable-icon" title="원본 반영" onClick={() => acceptFile(p.path)}>
                        <Check className="svg-icon" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Composer Box (Context Chips + @ Picker + Input + Model Selector) */}
      <div className="ide-composer-wrap">
        {pickerOpen && (
          <div className="ide-mention-popover">
            <div className="ide-mention-header">볼트 파일 첨부 (@)</div>
            {vaultFiles.length === 0 ? (
              <div className="ide-mention-empty">일치하는 파일이 없습니다</div>
            ) : (
              vaultFiles.map((f, i) => (
                <button
                  key={f.path}
                  type="button"
                  className={cx("ide-mention-item", i === pickerIndex && "is-selected")}
                  onMouseEnter={() => setPickerIndex(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectPickerFile(f.path);
                  }}
                >
                  <FileCode2 className="svg-icon" />
                  <span className="ide-mention-name">{f.name}</span>
                  <span className="ide-mention-path">{f.path}</span>
                </button>
              ))
            )}
          </div>
        )}

        {/* Context Chips */}
        <div className="ide-context-chips">
          {activeFile && (
            <div className={cx("ide-ctx-chip", st.autoAttachActive ? "is-auto" : "is-muted")}>
              <button
                type="button"
                className="ide-ctx-chip-main"
                title={st.autoAttachActive ? "현재 열린 문서 자동 첨부 중 (클릭해 끄기)" : "클릭해 현재 문서 다시 첨부"}
                onClick={toggleAutoAttachActive}
              >
                <span className="ide-ctx-role">대상</span>
                <span className="ide-ctx-name">{activeFile.name}</span>
              </button>
              {st.autoAttachActive && (
                <button type="button" className="ide-ctx-close" onClick={toggleAutoAttachActive} title="제외">
                  <X className="svg-icon" />
                </button>
              )}
            </div>
          )}

          {st.attachedContexts.map((c) => (
            <div key={c.path} className="ide-ctx-chip">
              <button
                type="button"
                className="ide-ctx-chip-main"
                title="클릭하여 대상 ↔ 참조 역할 전환"
                onClick={() => toggleAttachedRole(c.path)}
              >
                <span className={cx("ide-ctx-role", `is-${c.role}`)}>{c.role === "target" ? "대상" : "참조"}</span>
                <span className="ide-ctx-name">{c.name}</span>
              </button>
              <button type="button" className="ide-ctx-close" onClick={() => removeAttachedContext(c.path)} title="제거">
                <X className="svg-icon" />
              </button>
            </div>
          ))}
        </div>

        <div className="ide-composer-box">
          <textarea
            ref={textareaRef}
            className="ide-composer-input"
            rows={2}
            placeholder="무엇이든 요청하세요 · @로 파일 첨부 · 파일 드래그 가능"
            value={input}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (pickerOpen && vaultFiles.length > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setPickerIndex((i) => (i + 1) % vaultFiles.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setPickerIndex((i) => (i - 1 + vaultFiles.length) % vaultFiles.length);
                  return;
                }
                if (e.key === "Enter") {
                  e.preventDefault();
                  selectPickerFile(vaultFiles[pickerIndex].path);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setPickerOpen(false);
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="ide-composer-footer">
            <div className="ide-composer-footer-left">
              <button
                type="button"
                className="clickable-icon ide-attach-btn"
                title="볼트 파일 첨부 (@)"
                onClick={() => {
                  setPickerOpen((v) => !v);
                  setPickerQuery("");
                  setPickerIndex(0);
                }}
              >
                <Plus className="svg-icon" />
              </button>
              <select
                className="ide-model-select"
                aria-label="모델 선택"
                value={st.model}
                onChange={(e) => setModel(e.target.value)}
              >
                {AVAILABLE_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="ide-send-btn"
              disabled={!input.trim() || st.busy}
              onClick={submit}
              title="전송 (Enter)"
              aria-label="전송"
            >
              {st.busy ? <Loader2 className="svg-icon is-spin" /> : <ArrowUp className="svg-icon" />}
            </button>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
}

