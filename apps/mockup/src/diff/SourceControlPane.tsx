import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  GitBranch,
  GitCommitHorizontal,
  Minus,
  Plus,
  Sparkles,
  Undo2,
} from "lucide-react";
import { cx } from "@just-demo/ui";
import { openFile, useStore, vault } from "../app/store";
import {
  commitChanges,
  discardFile,
  generateCommitMessage,
  getWorkingChanges,
  gitStore,
  openCommitFileDiff,
  openWorkingDiff,
  stageAll,
  stageFile,
  unstageAll,
  unstageFile,
} from "./git-store";

function formatTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function SourceControlPane() {
  const git = useStore(gitStore);
  const [message, setMessage] = useState("");
  const [stagedOpen, setStagedOpen] = useState(true);
  const [changesOpen, setChangesOpen] = useState(true);
  const [commitsOpen, setCommitsOpen] = useState(true);
  const [expandedCommitId, setExpandedCommitId] = useState<string | null>(null);

  const allChanges = getWorkingChanges(git);
  const staged = allChanges.filter((c) => c.staged);
  const unstaged = allChanges.filter((c) => !c.staged);

  const handleCommit = () => {
    const res = commitChanges(message);
    if (res) setMessage("");
  };

  return (
    <div className="scm-pane">
      <div className="scm-header">
        <div className="scm-header-title">
          <GitBranch className="svg-icon" />
          <span>Source Control</span>
        </div>
        <span className="scm-branch-pill">main</span>
      </div>

      {/* Commit Box */}
      <div className="scm-commit-box">
        <div className="scm-input-row">
          <input
            type="text"
            className="scm-message-input"
            placeholder="Message (Ctrl+Enter to commit)"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                handleCommit();
              }
            }}
          />
          <button
            type="button"
            className="scm-generate-btn"
            title="변경 내용 기반 메시지 자동 생성"
            disabled={allChanges.length === 0}
            onClick={() => setMessage(generateCommitMessage())}
          >
            <Sparkles className="svg-icon" />
            <span>Generate</span>
          </button>
        </div>
        <button
          type="button"
          className="scm-commit-btn"
          disabled={allChanges.length === 0}
          onClick={handleCommit}
        >
          <Check className="svg-icon" />
          <span>
            Commit{staged.length > 0 ? ` (${staged.length} staged)` : allChanges.length > 0 ? ` (${allChanges.length})` : ""}
          </span>
        </button>
      </div>

      <div className="scm-scroll">
        {/* Staged Changes */}
        {staged.length > 0 && (
          <div className="scm-section">
            <div className="scm-section-head">
              <button type="button" className="scm-section-toggle" onClick={() => setStagedOpen((v) => !v)}>
                {stagedOpen ? <ChevronDown className="svg-icon" /> : <ChevronRight className="svg-icon" />}
                <span>Staged Changes</span>
                <span className="scm-count-badge">{staged.length}</span>
              </button>
              <button type="button" className="clickable-icon" title="Unstage All" onClick={unstageAll}>
                <Minus className="svg-icon" />
              </button>
            </div>
            {stagedOpen && (
              <div className="scm-file-list">
                {staged.map((c) => {
                  const name = c.path.split("/").pop() ?? c.path;
                  return (
                    <div key={c.path} className="scm-file-row">
                      <button
                        type="button"
                        className="scm-file-main"
                        title={`${c.path} Diff 열기`}
                        onClick={() => openWorkingDiff(c)}
                      >
                        <span className={cx("scm-file-name", `is-git-${c.status.toLowerCase()}`)}>{name}</span>
                        <span className="scm-file-dir">{c.path.includes("/") ? c.path.slice(0, c.path.lastIndexOf("/")) : ""}</span>
                      </button>
                      <div className="scm-file-actions">
                        <button type="button" className="clickable-icon" title="Unstage" onClick={() => unstageFile(c.path)}>
                          <Minus className="svg-icon" />
                        </button>
                        <span className={cx("scm-status-letter", `is-git-${c.status.toLowerCase()}`)}>{c.status}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Unstaged Changes */}
        <div className="scm-section">
          <div className="scm-section-head">
            <button type="button" className="scm-section-toggle" onClick={() => setChangesOpen((v) => !v)}>
              {changesOpen ? <ChevronDown className="svg-icon" /> : <ChevronRight className="svg-icon" />}
              <span>Changes</span>
              <span className="scm-count-badge">{unstaged.length}</span>
            </button>
            {unstaged.length > 0 && (
              <button type="button" className="clickable-icon" title="Stage All" onClick={stageAll}>
                <Plus className="svg-icon" />
              </button>
            )}
          </div>
          {changesOpen && (
            <div className="scm-file-list">
              {unstaged.length === 0 ? (
                <div className="scm-empty">변경된 파일이 없습니다. 문서를 수정·생성·삭제하면 M / U / D로 자동 추적됩니다.</div>
              ) : (
                unstaged.map((c) => {
                  const name = c.path.split("/").pop() ?? c.path;
                  return (
                    <div key={c.path} className="scm-file-row">
                      <button
                        type="button"
                        className="scm-file-main"
                        title={`${c.path} Diff 열기`}
                        onClick={() => openWorkingDiff(c)}
                      >
                        <span className={cx("scm-file-name", `is-git-${c.status.toLowerCase()}`)}>{name}</span>
                        <span className="scm-file-dir">{c.path.includes("/") ? c.path.slice(0, c.path.lastIndexOf("/")) : ""}</span>
                      </button>
                      <div className="scm-file-actions">
                        <button
                          type="button"
                          className="clickable-icon"
                          title="Discard Changes (원본 복원)"
                          onClick={() => discardFile(c.path)}
                        >
                          <Undo2 className="svg-icon" />
                        </button>
                        <button type="button" className="clickable-icon" title="Stage Changes" onClick={() => stageFile(c.path)}>
                          <Plus className="svg-icon" />
                        </button>
                        <span className={cx("scm-status-letter", `is-git-${c.status.toLowerCase()}`)}>{c.status}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Commits / Graph Timeline */}
        <div className="scm-section">
          <div className="scm-section-head">
            <button type="button" className="scm-section-toggle" onClick={() => setCommitsOpen((v) => !v)}>
              {commitsOpen ? <ChevronDown className="svg-icon" /> : <ChevronRight className="svg-icon" />}
              <span>Commits</span>
              <span className="scm-count-badge">{git.commits.length}</span>
            </button>
          </div>
          {commitsOpen && (
            <div className="scm-commit-list">
              {git.commits.length === 0 ? (
                <div className="scm-empty">아직 커밋 기록이 없습니다.</div>
              ) : (
                git.commits.map((cm) => {
                  const expanded = expandedCommitId === cm.id;
                  return (
                    <div key={cm.id} className="scm-commit-item">
                      <button
                        type="button"
                        className="scm-commit-row"
                        onClick={() => setExpandedCommitId(expanded ? null : cm.id)}
                      >
                        <GitCommitHorizontal className="svg-icon scm-commit-dot" />
                        <span className="scm-commit-msg">{cm.message}</span>
                        <span className="scm-commit-meta">
                          {cm.hash} · {formatTime(cm.timestamp)}
                        </span>
                      </button>
                      {expanded && (
                        <div className="scm-commit-files">
                          {cm.files.map((f) => (
                            <button
                              key={f.path}
                              type="button"
                              className="scm-commit-file-btn"
                              onClick={() => {
                                if (vault.getFileByPath(f.path)) {
                                  openCommitFileDiff(cm, f);
                                } else {
                                  openFile(f.path, "current");
                                }
                              }}
                            >
                              <span className={cx("scm-status-letter", `is-git-${f.status.toLowerCase()}`)}>{f.status}</span>
                              <span className="scm-commit-file-name">{f.path.split("/").pop() ?? f.path}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
