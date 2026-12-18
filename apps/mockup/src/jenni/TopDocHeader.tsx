import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Code2,
  FilePlus2,
  FolderInput,
  Link,
  ListFilter,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Search,
  Sparkles,
  SquareSplitHorizontal,
  SquareSplitVertical,
  Trash2,
} from "lucide-react";
import type { ViewMode } from "@just-demo/editor";
import type { ViewContext } from "@just-demo/tab-layout";
import { cx, notice, openConfirm, openMenu, type MenuItem } from "@just-demo/ui";
import { explorer, layout, setTabMode, settings, useStore, vault } from "../app/store";
import { formatHotkey } from "../app/commands";
import { jenniUi } from "./store";
import { triggerGhostAtCursor } from "./useInlineGhost";

/**
 * Slim sub-header inside each Markdown leaf, sitting directly beneath the
 * Obsidian top tab bar (no duplicate document title).
 * Left: back/forward nav + Prompt drawer toggle + AI 이어쓰기 trigger
 * Right: Reading/Edit toggle + More options
 */
export function DocActionBar({ ctx }: { ctx: ViewContext }) {
  const s = useStore(settings);
  const j = useStore(jenniUi);
  const { tab } = ctx;

  const path = tab.view.path ?? "";
  const file = path ? vault.getFileByPath(path) : null;
  const mode = (tab.view.mode as ViewMode) ?? s.defaultMode;
  const reading = mode === "reading";

  const toggleReading = () => {
    if (reading) {
      setTabMode(tab.id, ((tab.view.lastEditMode as ViewMode) ?? s.defaultMode) as ViewMode);
    } else {
      layout.updateViewState(tab.id, { lastEditMode: mode });
      setTabMode(tab.id, "reading");
    }
  };

  const openMoreMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const items: MenuItem[] = [
      {
        title: reading ? "편집 보기로 전환" : "읽기 보기로 전환",
        icon: reading ? <Pencil /> : <BookOpen />,
        hotkey: formatHotkey("Mod+E"),
        onClick: toggleReading,
      },
      {
        title: "소스 모드",
        icon: <Code2 />,
        checked: mode === "source",
        disabled: reading,
        onClick: () => setTabMode(tab.id, mode === "source" ? "live" : "source"),
      },
      { separator: true },
      { title: "오른쪽으로 분할", icon: <SquareSplitHorizontal />, onClick: () => layout.splitTab(tab.id, "right") },
      { title: "아래로 분할", icon: <SquareSplitVertical />, onClick: () => layout.splitTab(tab.id, "down") },
      { title: "새 탭에서 복제", icon: <FilePlus2 />, onClick: () => layout.duplicateTab(tab.id) },
      { separator: true },
    ];
    if (path) {
      items.push(
        {
          title: "파일 이동...",
          icon: <FolderInput />,
          onClick: () => window.dispatchEvent(new CustomEvent("run-command", { detail: "move" })),
        },
        {
          title: "경로 복사",
          icon: <Link />,
          onClick: () => {
            void navigator.clipboard?.writeText(path);
            notice("경로가 복사되었습니다");
          },
        },
        {
          title: "탐색기에서 위치 보기",
          icon: <PanelLeft />,
          onClick: () => {
            settings.set({ leftOpen: true, leftTab: "files" });
            explorer.reveal(path);
            explorer.clickSelect(path, {});
          },
        },
        {
          title: "문서 내 찾기...",
          icon: <Search />,
          hotkey: formatHotkey("Mod+F"),
          onClick: () => window.dispatchEvent(new CustomEvent("run-command", { detail: "find" })),
        },
      );
    }
    if (file) {
      items.push(
        { separator: true },
        {
          title: "파일 삭제",
          icon: <Trash2 />,
          warning: true,
          onClick: async () => {
            if (settings.get().confirmDelete) {
              const res = await openConfirm({
                title: "파일 삭제",
                message: `"${file.basename}" 파일을 삭제할까요?`,
                confirmText: "삭제",
                warning: true,
              });
              if (!res.ok) return;
            }
            vault.trash(file);
          },
        },
      );
    }
    openMenu({ x: r.right - 220, y: r.bottom + 4 }, items);
  };

  return (
    <div className="jenni-doc-subbar">
      <div className="jenni-doc-subbar-left">
        <button
          type="button"
          className={cx("jenni-header-icon-btn", !tab.back.length && "is-disabled")}
          aria-label="뒤로"
          title="뒤로"
          disabled={!tab.back.length}
          onClick={() => layout.goBack(tab.id)}
        >
          <ArrowLeft size={15} />
        </button>
        <button
          type="button"
          className={cx("jenni-header-icon-btn", !tab.forward.length && "is-disabled")}
          aria-label="앞으로"
          title="앞으로"
          disabled={!tab.forward.length}
          onClick={() => layout.goForward(tab.id)}
        >
          <ArrowRight size={15} />
        </button>

        <span className="jenni-subbar-sep" />

        <button
          type="button"
          className={cx("jenni-subbar-pill", j.promptDrawerOpen && "is-active")}
          title="스캐폴드 목차 열기/닫기"
          onClick={() => jenniUi.set({ promptDrawerOpen: !j.promptDrawerOpen })}
        >
          <ListFilter size={14} />
          <span>스캐폴드</span>
        </button>

        <button
          type="button"
          className="jenni-subbar-pill"
          title="현재 커서 위치에서 AI 이어쓰기 제안 (Alt+\)"
          onClick={() => triggerGhostAtCursor()}
        >
          <Sparkles size={13} />
          <span>AI 이어쓰기</span>
        </button>
      </div>

      <div className="jenni-top-header-actions">
        <button
          type="button"
          className="jenni-header-icon-btn"
          aria-label={reading ? "편집 보기로 전환" : "읽기 보기로 전환"}
          title={reading ? "편집 보기 (Ctrl+E)" : "읽기 보기 (Ctrl+E)"}
          onClick={toggleReading}
        >
          {reading ? <Pencil size={15} /> : <BookOpen size={15} />}
        </button>

        <button
          type="button"
          className="jenni-header-icon-btn"
          aria-label="더 보기"
          title="더 보기"
          onClick={openMoreMenu}
        >
          <MoreHorizontal size={15} />
        </button>
      </div>
    </div>
  );
}
