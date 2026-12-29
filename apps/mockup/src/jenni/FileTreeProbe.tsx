import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crosshair,
  File,
  FileText,
  Folder,
  History,
  Image as ImageIcon,
  ListTree,
  MessageSquare,
  Pencil,
  Search,
  StickyNote,
  X,
} from "lucide-react";
import { dirname, isSameOrDescendant, type TFile, type TFolder } from "@just-demo/vault";
import { DRAG_MIME, cx, dragManager, notice } from "@just-demo/ui";
import { createStore, explorer, layout, openFile, settings, ui, useStore, vault } from "../app/store";
import { slotMemoStore } from "./slot-memo-store";
import { commentsStore } from "./comments-store";

export type ProbeMode = "recent" | "remind" | "folder" | "search";

export interface ProbeAttachedChip {
  path: string;
  kind: "folder" | "file";
  label: string;
  ext?: string;
}

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);

function chipIcon(chip: ProbeAttachedChip) {
  if (chip.kind === "folder") return <Folder size={12} className="vds-probe-chip-ico" />;
  if (chip.ext === "md") return <FileText size={12} className="vds-probe-chip-ico" />;
  if (chip.ext === "outline") return <ListTree size={12} className="vds-probe-chip-ico" />;
  if (chip.ext && IMAGE_EXTS.has(chip.ext.toLowerCase())) return <ImageIcon size={12} className="vds-probe-chip-ico" />;
  return <File size={12} className="vds-probe-chip-ico" />;
}

function extractDroppedPaths(dt: DataTransfer): string[] {
  // 1. In-app file/folder drag from FileExplorer via DRAG_MIME
  try {
    const raw = dt.getData(DRAG_MIME);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((p): p is string => typeof p === "string");
    }
  } catch {
    /* ignore */
  }
  // 2. Fallback to dragManager state
  const d = dragManager.draggable;
  if (d?.type === "file") return [d.path];
  if (d?.type === "files") return d.paths;
  // 3. Fallback to obsidian://open?vault=...&file=... plain text URI
  const text = dt.getData("text/plain") || "";
  const m = /[?&]file=([^&\s]+)/.exec(text);
  if (m) {
    try {
      return [decodeURIComponent(m[1])];
    } catch {
      return [m[1]];
    }
  }
  return [];
}

function resolveChip(path: string): ProbeAttachedChip | null {
  const folder = vault.getFolderByPath(path);
  if (folder) {
    return { path: folder.path, kind: "folder", label: `${folder.name}/` };
  }
  const file = vault.getFileByPath(path);
  if (file) {
    return {
      path: file.path,
      kind: "file",
      label: file.name,
      ext: file.extension,
    };
  }
  return null;
}

/** True when the user's question is a general "what's in here?" prompt rather than a keyword filter. */
function isGeneralOverviewPrompt(q: string): boolean {
  const t = q.trim();
  if (!t) return true;
  return /^(뭐\s*있|뭐\s*였|무슨|어떤\s*(파일|자료|내용)|요약|정리|알려|보여|훑어|이거\s*뭐|여기\s*뭐)/i.test(t);
}

/** Semantic topic clusters for natural-language Probe ("전에 그 자료 어딨지?") */
const SEMANTIC_CLUSTERS: Array<{
  triggers: string[];
  matchKeywords: string[];
  reasonFor: (file: TFile) => string;
}> = [
  {
    triggers: ["파리", "에펠탑", "미술관", "루브르", "오르세", "여행", "동선", "야경", "예산", "크루아상", "마레", "프랑스", "4박", "블로그"],
    matchKeywords: ["파리", "프랑스", "에펠탑", "센강", "마레", "미술관", "여행"],
    reasonFor: (f) => {
      if (f.extension === "outline") return "4박 5일 파리 미술관 동선·예산·야경 계획이 정리된 아웃라인이에요.";
      if (f.extension === "pdf") return "루브르·오르세 휴관일과 동선 기준이 담긴 원본 PDF 자료예요.";
      if (f.extension === "mp4") return "센강 에펠탑 야경 클립 영상 자료예요.";
      if (IMAGE_EXTS.has(f.extension.toLowerCase())) return "파리 여행 본문에 첨부된 현장 이미지 자료예요.";
      return "파리 여행 블로그 초안과 인용 근거가 작성된 본문이에요.";
    },
  },
  {
    triggers: ["서양", "미술", "논문", "연구", "방법론", "문헌", "사료", "역사", "레퍼런스", "인용", "cooper", "stamos"],
    matchKeywords: ["미술", "서양", "논문", "레퍼런스", "연구", "방법론", "문헌"],
    reasonFor: (f) => {
      if (f.extension === "pdf") return "본문에서 인용 중인 원본 레퍼런스 논문 PDF예요.";
      return "서론·문헌 검토·연구 방법론과 학술 인용이 정리된 본문이에요.";
    },
  },
  {
    triggers: ["출시", "기획", "현황", "구현", "기능", "설명서", "요구사항", "킥오프", "미구현", "더미", "어디까지", "체크리스트", "vibedoc"],
    matchKeywords: ["출시", "기획", "현황", "설명서", "요구사항", "킥오프", "어디까지", "vibedoc"],
    reasonFor: (f) => {
      if (f.name.includes("어디까지")) return "동작하는 기능과 미구현/더미 영역을 정리한 체크 문서예요.";
      if (f.extension === "outline") return "2027.02.03 출시 기준 구현 현황 아웃라인이에요.";
      if (f.name.includes("킥오프")) return "프로젝트 1단계 목표와 할 일이 적힌 회의록이에요.";
      return "출시 기준 문서와 목업 구현 현황을 대조해 정리한 문서예요.";
    },
  },
  {
    triggers: ["구조도", "다이어그램", "아키텍처", "그림", "이미지", "스크린샷", "캡처", "svg", "png"],
    matchKeywords: ["구조도", "스크린샷", "pasted", "screencapture", "svg", "png"],
    reasonFor: (f) =>
      f.name.includes("구조도")
        ? "Vault · Editor · AI Assistant 흐름이 담긴 구조도 이미지예요."
        : "작업 중 첨부하거나 캡처해 둔 이미지 파일이에요.",
  },
  {
    triggers: ["옵시디언", "단축키", "제니", "jenni", "메모", "문법", "마크다운", "가이드북", "현대카드", "제네시스"],
    matchKeywords: ["옵시디언", "제니", "문법", "가이드북", "제네시스", "단축키"],
    reasonFor: (f) =>
      f.extension === "pdf"
        ? "참조용으로 보관해 둔 PDF 가이드북이에요."
        : "기능 참고·메모 용도로 정리해 둔 문서예요.",
  },
];

const STOP_WORDS = new Set([
  "아", "어", "음", "저", "그", "이", "전에", "예전에", "어제", "그때", "아까", "방금",
  "자료", "파일", "문서", "글", "내용", "거", "것", "어디", "어딨지", "어디있지", "어디에",
  "있지", "있더라", "썼더라", "뒀더라", "넣었더라", "찾아줘", "찾아", "보여줘", "알려줘",
  "정리한", "정리했던", "했던", "쓰던", "보던", "관련", "대한", "좀", "혹시", "뭐", "뭐였지",
]);

function extractSemanticTokens(rawQuery: string): string[] {
  return rawQuery
    .toLowerCase()
    .replace(/[?!.,~"'()[\]]/g, " ")
    .split(/\s+/)
    .map((t) =>
      t.replace(/(은|는|이|가|을|를|에|에서|으로|로|와|과|랑|이랑|도|만|부터|까지|어딨지|어디있지|였지|더라)$/g, ""),
    )
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export interface ProbeLogItem {
  kind: "activity" | "todo" | "memo" | "comment" | "match" | "folder";
  label: string;
  detail?: string;
}

export interface ProbeCandidate {
  path: string;
  kind: "file" | "folder";
  title: string;
  parentPath: string;
  greeting: string;
  /** Semantic Probe explanation of WHY this file/folder was inferred as a candidate. */
  probeReason?: string;
  remindNote?: string;
  remindAt?: number;
  remindSection?: string;
  remindLineNo?: number;
  /** For folder cards: key child files/subfolders clickable directly from the bubble. */
  folderHighlights?: Array<{ path: string; name: string; kind: "file" | "folder" }>;
  logs: ProbeLogItem[];
  highlightTerm?: string;
  ext?: string;
  score: number;
}

/* ------------------------------------------------------------------ */
/* Cute Flo / Muse-inspired animated mascot SVG                        */
/* ------------------------------------------------------------------ */

export function ProbeMascot({
  size = 18,
  active = false,
  mood = "idle",
}: {
  size?: number;
  active?: boolean;
  mood?: "idle" | "happy" | "searching";
}) {
  return (
    <span
      className={cx("vds-mascot", active && "is-active", `is-${mood}`)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 28 28" width={size} height={size} fill="none">
        <circle cx="14" cy="14" r="12.5" className="vds-mascot-face" />
        <g className="vds-mascot-eyes">
          <rect x="9.6" y="10.2" width="2.4" height="5.2" rx="1.2" className="vds-mascot-eye" />
          <rect x="15.2" y="10.2" width="2.4" height="5.2" rx="1.2" className="vds-mascot-eye" />
        </g>
      </svg>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Persistent Remind & Lightweight Session Activity Log                */
/* ------------------------------------------------------------------ */

interface RemindEntry {
  note: string;
  createdAt: number;
  section?: string;
  lineNo?: number;
}

interface ActivityEntry {
  action: "edited" | "created" | "opened";
  at: number;
}

export const probeMemoryStore = createStore<{
  reminds: Record<string, RemindEntry>;
  activities: Record<string, ActivityEntry>;
}>(
  {
    reminds: {},
    activities: {},
  },
  "probe-memory-v1",
);

let activityListenersBound = false;
function ensureActivityListeners() {
  if (activityListenersBound) return;
  activityListenersBound = true;

  vault.subscribe((e) => {
    if (e.type === "modify" && e.file.kind === "file") {
      const cur = probeMemoryStore.get().activities;
      probeMemoryStore.set({
        activities: {
          ...cur,
          [e.file.path]: { action: "edited", at: Date.now() },
        },
      });
    } else if (e.type === "create" && e.file.kind === "file") {
      const cur = probeMemoryStore.get().activities;
      probeMemoryStore.set({
        activities: {
          ...cur,
          [e.file.path]: { action: "created", at: Date.now() },
        },
      });
    }
  });

  layout.subscribe(() => {
    const p = layout.getActiveTab()?.view.path;
    if (!p) return;
    const cur = probeMemoryStore.get().activities;
    const existing = cur[p];
    if (existing && existing.action !== "opened" && Date.now() - existing.at < 10 * 60_000) return;
    if (existing && existing.action === "opened" && Date.now() - existing.at < 30_000) return;
    probeMemoryStore.set({
      activities: {
        ...cur,
        [p]: { action: "opened", at: Date.now() },
      },
    });
  });
}

export function setProbeRemind(
  path: string,
  note: string,
  meta?: { section?: string; lineNo?: number },
) {
  const trimmed = note.trim();
  const next = { ...probeMemoryStore.get().reminds };
  if (!trimmed) {
    delete next[path];
  } else {
    const prev = next[path];
    next[path] = {
      note: trimmed,
      createdAt: Date.now(),
      section: meta?.section ?? prev?.section,
      lineNo: meta?.lineNo ?? prev?.lineNo,
    };
  }
  probeMemoryStore.set({ reminds: next });
}

/** Detect the current Markdown heading section & 1-based line number for the active cursor. */
export function detectCurrentSection(path: string): { section?: string; lineNo?: number } {
  const f = vault.getFileByPath(path);
  if (!f || f.extension !== "md") return {};
  const headings = vault.getHeadings(f);
  if (!headings.length) return {};
  const cursorLine = ui.get().cursorLine;
  let match = headings[0];
  for (const h of headings) {
    if (h.line <= cursorLine) match = h;
    else break;
  }
  return match ? { section: match.text, lineNo: match.line } : {};
}

/* ------------------------------------------------------------------ */
/* Helpers to extract user-centric logs                                */
/* ------------------------------------------------------------------ */

function formatRelativeTime(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return "방금 전";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  const days = Math.floor(hr / 24);
  return `${days}일 전`;
}

function extractOpenTodos(file: TFile): string[] {
  if (file.extension !== "md") return [];
  const raw = vault.read(file);
  const todos: string[] = [];
  for (const line of raw.split("\n")) {
    const m = /^\s*[-*+]\s+\[\s\]\s+(.+)$/.exec(line);
    if (m) {
      const clean = m[1].replace(/#[a-zA-Z0-9가-힣_-]+/g, "").trim();
      if (clean) todos.push(clean);
    }
  }
  return todos;
}

function extractMatchSnippet(text: string, term: string): string {
  const lower = text.toLowerCase();
  const idx = lower.indexOf(term.toLowerCase());
  if (idx === -1) return "";
  const start = Math.max(0, idx - 24);
  const end = Math.min(text.length, idx + term.length + 48);
  const snippet = text
    .slice(start, end)
    .replace(/\s+/g, " ")
    .replace(/^#{1,6}\s+/, "")
    .trim();
  return `${start > 0 ? "…" : ""}${snippet}${end < text.length ? "…" : ""}`;
}

function buildFileLogs(
  file: TFile,
  opts: { matchSnippet?: string; matchCount?: number; nameMatch?: boolean } = {},
): { greeting: string; logs: ProbeLogItem[] } {
  const logs: ProbeLogItem[] = [];
  const activity = probeMemoryStore.get().activities[file.path];
  const recentOrder = ui.get().recent;
  const recIdx = recentOrder.indexOf(file.path);
  const remind = probeMemoryStore.get().reminds[file.path];

  let greeting = "최근 작업 기록이 있는 파일이에요.";
  if (remind) {
    greeting = "나중에 꼭 보라고 남겨둔 파일이에요!";
  } else if (activity?.action === "edited") {
    greeting = `${formatRelativeTime(activity.at)}에 직접 편집하다 멈췄어요.`;
  } else if (activity?.action === "created") {
    greeting = `${formatRelativeTime(activity.at)}에 새로 만든 파일이에요.`;
  } else if (recIdx === 0) {
    greeting = "가장 마지막으로 열어본 파일이에요.";
  } else if (opts.matchCount || opts.nameMatch) {
    greeting = "찾으시던 키워드가 여기 들어있어요.";
  }

  if (activity) {
    const rel = formatRelativeTime(activity.at);
    const verb =
      activity.action === "edited"
        ? "직접 편집함"
        : activity.action === "created"
          ? "새로 만듦"
          : "열어봄";
    logs.push({ kind: "activity", label: `${rel} · ${verb}` });
  } else if (recIdx >= 0) {
    logs.push({ kind: "activity", label: `최근 열람 · ${formatRelativeTime(file.stat.mtime)}` });
  } else {
    logs.push({ kind: "activity", label: `${formatRelativeTime(file.stat.mtime)} 생성 · 아직 직접 수정 없음` });
  }

  const todos = extractOpenTodos(file);
  if (todos.length > 0) {
    logs.push({
      kind: "todo",
      label: `할 일 ${todos.length}건 남음`,
      detail: todos[0].length > 36 ? `${todos[0].slice(0, 36)}…` : todos[0],
    });
  }

  const openMemos = slotMemoStore.get().slots.filter((s) => s.pagePath === file.path && !s.resolved);
  if (openMemos.length > 0) {
    const latest = openMemos[openMemos.length - 1];
    const memoTitle = (latest.title || latest.memo || "").replace(/\s+/g, " ").trim();
    logs.push({
      kind: "memo",
      label: `진행 중 메모 ${openMemos.length}건`,
      detail: memoTitle ? (memoTitle.length > 34 ? `${memoTitle.slice(0, 34)}…` : memoTitle) : undefined,
    });
  }

  const openThreads = commentsStore.get().threads.filter((t) => t.pagePath === file.path && !t.resolved);
  if (openThreads.length > 0) {
    const lastReply = openThreads[openThreads.length - 1].replies.at(-1)?.body?.trim() ?? "";
    logs.push({
      kind: "comment",
      label: `열린 코멘트 ${openThreads.length}건`,
      detail: lastReply ? (lastReply.length > 34 ? `${lastReply.slice(0, 34)}…` : lastReply) : undefined,
    });
  }

  if (opts.matchSnippet && opts.matchCount) {
    logs.push({
      kind: "match",
      label: `본문 ${opts.matchCount}곳 일치`,
      detail: opts.matchSnippet,
    });
  } else if (opts.nameMatch) {
    logs.push({ kind: "match", label: "파일명 일치" });
  }

  return { greeting, logs: logs.slice(0, 3) };
}

function buildFolderHighlights(folder: TFolder): Array<{ path: string; name: string; kind: "file" | "folder" }> {
  const children = vault.listChildren(folder);
  const files = children.filter((c): c is TFile => c.kind === "file");
  const subFolders = children.filter((c): c is TFolder => c.kind === "folder");
  const prioritized = [
    ...files.filter((f) => f.extension === "md" || f.extension === "outline"),
    ...subFolders,
    ...files.filter((f) => f.extension !== "md" && f.extension !== "outline"),
  ];
  return prioritized.slice(0, 4).map((e) => ({
    path: e.path,
    name: e.kind === "file" ? (e.extension === "md" ? e.basename : e.name) : `${e.name}/`,
    kind: e.kind,
  }));
}

function buildFolderLogs(folder: TFolder): { greeting: string; logs: ProbeLogItem[] } {
  const allFiles = vault.getFiles().filter((f) => isSameOrDescendant(f.path, folder.path));
  const mem = probeMemoryStore.get();
  const remindsInFolder = allFiles.filter((f) => Boolean(mem.reminds[f.path]));
  const openMemos = slotMemoStore.get().slots.filter((s) => !s.resolved && isSameOrDescendant(s.pagePath, folder.path));
  const openTodosCount = allFiles.reduce((acc, f) => acc + extractOpenTodos(f).length, 0);

  const sortedRecent = [...allFiles].sort((a, b) => {
    const ta = mem.activities[a.path]?.at ?? a.stat.mtime;
    const tb = mem.activities[b.path]?.at ?? b.stat.mtime;
    return tb - ta;
  });

  const logs: ProbeLogItem[] = [];
  if (sortedRecent[0]) {
    const latest = sortedRecent[0];
    const ts = mem.activities[latest.path]?.at ?? latest.stat.mtime;
    logs.push({
      kind: "activity",
      label: `최근 작업 · ${formatRelativeTime(ts)}`,
      detail: latest.extension === "md" ? latest.basename : latest.name,
    });
  } else {
    logs.push({ kind: "folder", label: "비어 있는 폴더" });
  }

  if (openTodosCount > 0) logs.push({ kind: "todo", label: `미완료 할 일 ${openTodosCount}건` });
  if (openMemos.length > 0) logs.push({ kind: "memo", label: `진행 중 메모 ${openMemos.length}건` });
  if (remindsInFolder.length > 0) logs.push({ kind: "folder", label: `리마인드 지정 ${remindsInFolder.length}개` });
  if (logs.length === 1 && allFiles.length > 0) logs.push({ kind: "folder", label: `총 파일 ${allFiles.length}개` });

  const greeting =
    allFiles.length === 0
      ? "아직 파일이 없는 빈 폴더예요."
      : `파일 ${allFiles.length}개가 모여 있는 폴더예요.`;

  return { greeting, logs: logs.slice(0, 3) };
}

function buildCandidates(
  mode: ProbeMode,
  rawQuery: string,
  attachedChips: ProbeAttachedChip[] = [],
): ProbeCandidate[] {
  const zoomRoot = explorer.getState().zoomRoot;
  const allFiles = vault.getFiles();
  const scopedFiles = zoomRoot ? allFiles.filter((f) => isSameOrDescendant(f.path, zoomRoot)) : allFiles;
  const recentOrder = ui.get().recent;
  const mem = probeMemoryStore.get();

  // When the user dragged folder/file chips into the ask bar, scope the tour directly to those chips!
  if (mode === "search" && attachedChips.length > 0) {
    const q = rawQuery.trim();
    const overviewOnly = isGeneralOverviewPrompt(q);
    const terms = overviewOnly
      ? []
      : q
          .toLowerCase()
          .split(/\s+/)
          .filter((t) => t.length >= 1);
    const primaryTerm = terms[0] ?? "";
    const out: ProbeCandidate[] = [];
    const seen = new Set<string>();

    const folderChips = attachedChips.filter((c) => c.kind === "folder");
    const fileChips = attachedChips.filter((c) => c.kind === "file");

    // 1. Explicit file chips first
    for (const fc of fileChips) {
      const f = vault.getFileByPath(fc.path);
      if (!f || seen.has(f.path)) continue;
      seen.add(f.path);
      const { greeting, logs } = buildFileLogs(f);
      out.push({
        path: f.path,
        kind: "file",
        title: f.extension === "md" ? f.basename : f.name,
        parentPath: dirname(f.path) || "전체 볼트",
        greeting,
        remindNote: mem.reminds[f.path]?.note,
        remindAt: mem.reminds[f.path]?.createdAt,
        remindSection: mem.reminds[f.path]?.section,
        remindLineNo: mem.reminds[f.path]?.lineNo,
        logs,
        ext: f.extension,
        score: 10_000,
      });
    }

    // 2. Folder chips: if general overview ("뭐 있지?"), show the folder summary first, then its files
    for (const dc of folderChips) {
      const folder = vault.getFolderByPath(dc.path);
      if (!folder) continue;
      if (overviewOnly && !seen.has(folder.path)) {
        seen.add(folder.path);
        const { greeting, logs } = buildFolderLogs(folder);
        out.push({
          path: folder.path,
          kind: "folder",
          title: folder.name,
          parentPath: dirname(folder.path) || "전체 볼트",
          greeting,
          remindNote: mem.reminds[folder.path]?.note,
          remindAt: mem.reminds[folder.path]?.createdAt,
          folderHighlights: buildFolderHighlights(folder),
          logs,
          score: 9_000,
        });
      }
      const inFolder = allFiles
        .filter((f) => isSameOrDescendant(f.path, folder.path))
        .sort((a, b) => (mem.activities[b.path]?.at ?? b.stat.mtime) - (mem.activities[a.path]?.at ?? a.stat.mtime));

      for (const f of inFolder) {
        if (seen.has(f.path)) continue;
        if (terms.length > 0) {
          const remind = mem.reminds[f.path]?.note ?? "";
          const nameLower = `${f.name} ${f.path} ${remind}`.toLowerCase();
          const nameMatch = terms.every((t) => nameLower.includes(t));
          let contentMatchCount = 0;
          let snippet = "";
          if (f.extension === "md" || f.extension === "outline") {
            const text = vault.read(f);
            const lower = text.toLowerCase();
            if (terms.every((t) => lower.includes(t))) {
              const re = new RegExp(primaryTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
              contentMatchCount = (text.match(re) ?? []).length;
              snippet = extractMatchSnippet(text, primaryTerm);
            }
          }
          if (!nameMatch && contentMatchCount === 0) continue;
          seen.add(f.path);
          const { greeting, logs } = buildFileLogs(f, {
            matchSnippet: snippet || undefined,
            matchCount: contentMatchCount || undefined,
            nameMatch,
          });
          out.push({
            path: f.path,
            kind: "file",
            title: f.extension === "md" ? f.basename : f.name,
            parentPath: dirname(f.path) || "전체 볼트",
            greeting,
            remindNote: remind || undefined,
            remindAt: mem.reminds[f.path]?.createdAt,
            logs,
            highlightTerm: primaryTerm,
            ext: f.extension,
            score: 5_000 + contentMatchCount * 20,
          });
        } else {
          seen.add(f.path);
          const { greeting, logs } = buildFileLogs(f);
          out.push({
            path: f.path,
            kind: "file",
            title: f.extension === "md" ? f.basename : f.name,
            parentPath: dirname(f.path) || "전체 볼트",
            greeting,
            remindNote: mem.reminds[f.path]?.note,
            remindAt: mem.reminds[f.path]?.createdAt,
            logs,
            ext: f.extension,
            score: 1_000,
          });
        }
      }
    }

    return out.slice(0, 12);
  }

  if (mode === "remind") {
    const items: ProbeCandidate[] = [];
    for (const [p, entry] of Object.entries(mem.reminds)) {
      const f = vault.getFileByPath(p);
      if (f) {
        const { greeting, logs } = buildFileLogs(f);
        items.push({
          path: f.path,
          kind: "file",
          title: f.extension === "md" ? f.basename : f.name,
          parentPath: dirname(f.path) || "전체 볼트",
          greeting,
          remindNote: entry.note,
          remindAt: entry.createdAt,
          remindSection: entry.section,
          remindLineNo: entry.lineNo,
          logs,
          ext: f.extension,
          score: entry.createdAt,
        });
        continue;
      }
      const folder = vault.getFolderByPath(p);
      if (folder) {
        const { greeting, logs } = buildFolderLogs(folder);
        items.push({
          path: folder.path,
          kind: "folder",
          title: folder.name,
          parentPath: dirname(folder.path) || "전체 볼트",
          greeting,
          remindNote: entry.note,
          remindAt: entry.createdAt,
          remindSection: entry.section,
          remindLineNo: entry.lineNo,
          logs,
          score: entry.createdAt,
        });
      }
    }
    return items.sort((a, b) => b.score - a.score).slice(0, 10);
  }

  if (mode === "recent") {
    const scored = scopedFiles.map((f) => {
      const recIdx = recentOrder.indexOf(f.path);
      const act = mem.activities[f.path];
      const remind = mem.reminds[f.path];
      const recBonus = recIdx >= 0 ? (100 - Math.min(recIdx, 99)) * 1_000_000 : 0;
      const actBonus = act ? (act.action === "edited" ? 5_000_000 : 2_000_000) + act.at : 0;
      const remindBonus = remind ? 3_000_000 : 0;
      const isDoc = f.extension === "md" || f.extension === "outline" ? 10_000 : 0;
      const { greeting, logs } = buildFileLogs(f);
      return {
        path: f.path,
        kind: "file" as const,
        title: f.extension === "md" ? f.basename : f.name,
        parentPath: dirname(f.path) || "전체 볼트",
        greeting,
        remindNote: remind?.note,
        remindAt: remind?.createdAt,
        remindSection: remind?.section,
        remindLineNo: remind?.lineNo,
        logs,
        ext: f.extension,
        score: recBonus + actBonus + remindBonus + f.stat.mtime + isDoc,
      };
    });
    return scored.sort((a, b) => b.score - a.score).slice(0, 10);
  }

  if (mode === "folder") {
    // "할 일 · 메모 · 코멘트 남아있는 파일" — actionable unfinished work tour!
    const unfinished: ProbeCandidate[] = [];
    for (const f of scopedFiles) {
      const todos = extractOpenTodos(f);
      const openMemos = slotMemoStore.get().slots.filter((s) => s.pagePath === f.path && !s.resolved);
      const openThreads = commentsStore.get().threads.filter((t) => t.pagePath === f.path && !t.resolved);
      const totalOpen = todos.length + openMemos.length + openThreads.length;
      if (totalOpen === 0) continue;
      const { greeting, logs } = buildFileLogs(f);
      const remind = mem.reminds[f.path];
      unfinished.push({
        path: f.path,
        kind: "file",
        title: f.extension === "md" ? f.basename : f.name,
        parentPath: dirname(f.path) || "전체 볼트",
        greeting,
        remindNote: remind?.note,
        remindAt: remind?.createdAt,
        remindSection: remind?.section,
        remindLineNo: remind?.lineNo,
        logs,
        ext: f.extension,
        score: totalOpen * 1000 + (mem.activities[f.path]?.at ?? f.stat.mtime) / 1e9,
      });
    }
    return unfinished.sort((a, b) => b.score - a.score).slice(0, 10);
  }

  const q = rawQuery.trim();
  if (!q) return buildCandidates("recent", "");
  const qLower = q.toLowerCase();
  const rawTokens = extractSemanticTokens(q);

  // 1. Detect matching semantic topic clusters (handles natural questions like "전에 파리 미술관 동선 정리한 자료 어딨지?")
  const matchedClusters = SEMANTIC_CLUSTERS.filter((cl) =>
    cl.triggers.some((tr) => qLower.includes(tr)),
  );
  const expandedKeywords = new Set<string>([
    ...rawTokens,
    ...matchedClusters.flatMap((cl) => cl.matchKeywords),
  ]);
  const primaryTerm = rawTokens[0] ?? matchedClusters[0]?.matchKeywords[0] ?? q;

  const results: ProbeCandidate[] = [];

  for (const folder of vault.getAllFolders()) {
    if (!folder.path) continue;
    const remind = mem.reminds[folder.path]?.note ?? "";
    const hay = `${folder.name} ${folder.path} ${remind}`.toLowerCase();
    let hitCount = 0;
    for (const kw of expandedKeywords) {
      if (hay.includes(kw)) hitCount++;
    }
    if (hitCount > 0) {
      const { greeting, logs } = buildFolderLogs(folder);
      results.push({
        path: folder.path,
        kind: "folder",
        title: folder.name,
        parentPath: dirname(folder.path) || "전체 볼트",
        greeting,
        probeReason: `질문하신 주제와 관련된 자료가 모여 있는 폴더예요.`,
        remindNote: remind || undefined,
        remindAt: mem.reminds[folder.path]?.createdAt,
        folderHighlights: buildFolderHighlights(folder),
        logs,
        highlightTerm: primaryTerm,
        score: 320 + hitCount * 140 + vault.listChildren(folder).length * 8,
      });
    }
  }

  for (const f of allFiles) {
    const remind = mem.reminds[f.path]?.note ?? "";
    const nameLower = `${f.name} ${f.path} ${remind}`.toLowerCase();
    let nameHits = 0;
    for (const kw of expandedKeywords) {
      if (nameLower.includes(kw)) nameHits++;
    }
    let contentHits = 0;
    let snippet = "";
    let bestTerm = primaryTerm;
    if (f.extension === "md" || f.extension === "outline") {
      const text = vault.read(f);
      const lower = text.toLowerCase();
      for (const kw of expandedKeywords) {
        if (lower.includes(kw)) {
          contentHits++;
          if (!snippet) {
            snippet = extractMatchSnippet(text, kw);
            bestTerm = kw;
          }
        }
      }
    }
    if (nameHits === 0 && contentHits === 0) continue;

    // Pick best semantic explanation
    const matchedCluster = matchedClusters.find((cl) =>
      cl.matchKeywords.some((kw) => nameLower.includes(kw)),
    );
    const probeReason = matchedCluster
      ? matchedCluster.reasonFor(f)
      : nameHits > 0
        ? `질문하신 키워드와 파일명·경로가 가장 잘 맞아요.`
        : `본문 안에서 관련 맥락을 찾아냈어요.`;

    const recIdx = recentOrder.indexOf(f.path);
    const recBonus = recIdx >= 0 ? 120 - Math.min(recIdx, 100) : 0;
    const { greeting, logs } = buildFileLogs(f, {
      matchSnippet: snippet || undefined,
      matchCount: contentHits || undefined,
      nameMatch: nameHits > 0,
    });
    results.push({
      path: f.path,
      kind: "file",
      title: f.extension === "md" ? f.basename : f.name,
      parentPath: dirname(f.path) || "전체 볼트",
      greeting,
      probeReason,
      remindNote: remind || undefined,
      remindAt: mem.reminds[f.path]?.createdAt,
      remindSection: mem.reminds[f.path]?.section,
      remindLineNo: mem.reminds[f.path]?.lineNo,
      logs,
      highlightTerm: bestTerm,
      ext: f.extension,
      score: nameHits * 260 + contentHits * 110 + (matchedCluster ? 180 : 0) + recBonus + (remind ? 150 : 0),
    });
  }

  // Fallback for vague natural queries ("아 전에 그 자료 어디있지?") — never dead-end with 0 results!
  if (results.length === 0) {
    return buildCandidates("recent", "").slice(0, 5).map((c) => ({
      ...c,
      probeReason: "정확히 일치하는 단어는 없지만, 최근 작업 흐름상 가장 유력한 후보예요.",
    }));
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 6);
}

function renderHighlightedText(text: string, term?: string) {
  if (!term || !term.trim()) return text;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return parts.map((part, idx) =>
    part.toLowerCase() === term.toLowerCase() ? (
      <mark key={idx} className="vds-probe-mark">
        {part}
      </mark>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

function logIcon(kind: ProbeLogItem["kind"]) {
  if (kind === "activity") return <History size={12} className="vds-probe-log-ico" />;
  if (kind === "todo") return <CheckSquare size={12} className="vds-probe-log-ico" />;
  if (kind === "memo") return <StickyNote size={12} className="vds-probe-log-ico" />;
  if (kind === "comment") return <MessageSquare size={12} className="vds-probe-log-ico" />;
  if (kind === "match") return <Search size={12} className="vds-probe-log-ico" />;
  return <Folder size={12} className="vds-probe-log-ico" />;
}

export function useFileTreeProbe() {
  useEffect(() => {
    ensureActivityListeners();
  }, []);

  const mem = useStore(probeMemoryStore);
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<"ask" | "scanning" | "tour">("ask");
  const [mode, setMode] = useState<ProbeMode>("recent");
  const [query, setQuery] = useState("");
  const [attachedChips, setAttachedChips] = useState<ProbeAttachedChip[]>([]);
  const [index, setIndex] = useState(0);
  const [nonce, setNonce] = useState(0);
  const scanTimerRef = useRef<number | null>(null);

  const remindCount = Object.keys(mem.reminds).length;

  const candidates = useMemo(
    () => (open && stage === "tour" ? buildCandidates(mode, query, attachedChips) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, stage, mode, query, attachedChips, nonce, mem],
  );

  const safeIndex = candidates.length > 0 ? Math.max(0, Math.min(index, candidates.length - 1)) : 0;
  const current = open && stage === "tour" ? (candidates[safeIndex] ?? null) : null;

  const clearScanTimer = () => {
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  };

  useEffect(() => () => clearScanTimer(), []);

  const openProbe = useCallback(() => {
    clearScanTimer();
    settings.set({ leftOpen: true, leftTab: "files" });
    setStage("ask");
    setQuery("");
    setAttachedChips([]);
    setIndex(0);
    setNonce((n) => n + 1);
    setOpen(true);
  }, []);

  const closeProbe = useCallback(() => {
    clearScanTimer();
    setOpen(false);
  }, []);

  const toggleProbe = useCallback(() => {
    if (open) closeProbe();
    else openProbe();
  }, [open, closeProbe, openProbe]);

  const startTour = useCallback(
    (nextMode: ProbeMode, nextQuery = "", nextChips?: ProbeAttachedChip[], startAtPath?: string) => {
      clearScanTimer();
      settings.set({ leftOpen: true, leftTab: "files" });
      setMode(nextMode);
      setQuery(nextQuery);
      const chips = nextChips !== undefined ? nextChips : attachedChips;
      if (nextChips !== undefined) setAttachedChips(nextChips);
      let startIdx = 0;
      if (startAtPath) {
        const list = buildCandidates(nextMode, nextQuery, chips);
        const found = list.findIndex((c) => c.path === startAtPath);
        if (found >= 0) startIdx = found;
      }
      setIndex(startIdx);
      setNonce((n) => n + 1);
      setOpen(true);
      // Show a crisp 380ms semantic-probe scanning beat for natural-language queries
      if (nextMode === "search" && (nextQuery.trim().length > 0 || chips.length > 0)) {
        setStage("scanning");
        scanTimerRef.current = window.setTimeout(() => {
          scanTimerRef.current = null;
          setStage("tour");
        }, 380);
      } else {
        setStage("tour");
      }
    },
    [attachedChips],
  );

  const addAttachedPaths = useCallback((paths: string[]) => {
    const resolved = paths.map(resolveChip).filter((c): c is ProbeAttachedChip => c !== null);
    if (!resolved.length) return;
    setAttachedChips((prev) => {
      const seen = new Set(prev.map((c) => c.path));
      const next = [...prev];
      for (const c of resolved) {
        if (!seen.has(c.path)) {
          seen.add(c.path);
          next.push(c);
        }
      }
      return next;
    });
  }, []);

  const removeAttachedChip = useCallback((path: string) => {
    setAttachedChips((prev) => prev.filter((c) => c.path !== path));
  }, []);

  const backToAsk = useCallback(() => {
    setStage("ask");
    setQuery("");
    setAttachedChips([]);
    setIndex(0);
  }, []);

  const step = useCallback(
    (delta: 1 | -1) => {
      if (!candidates.length) return;
      setIndex((prev) => (prev + delta + candidates.length) % candidates.length);
    },
    [candidates.length],
  );

  // Global backtick (`) shortcut when not typing in an editor or input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) {
        e.preventDefault();
        closeProbe();
        return;
      }
      if (e.key === "`" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const isTyping = !target
          ? false
          : target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable ||
            Boolean(target.closest(".cm-editor, [contenteditable='true']"));
        if (isTyping) return;
        e.preventDefault();
        toggleProbe();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, closeProbe, toggleProbe]);

  // Expand ancestors & scroll highlighted row into view whenever current candidate changes
  useEffect(() => {
    if (!current) return;
    if (current.kind === "folder") {
      const parent = dirname(current.path);
      if (parent) explorer.reveal(current.path, true);
      else explorer.setFocused(current.path);
    } else {
      explorer.reveal(current.path, true);
    }
    const raf = window.requestAnimationFrame(() => {
      const escaped =
        typeof CSS !== "undefined" && CSS.escape ? CSS.escape(current.path) : current.path.replace(/"/g, '\\"');
      const row = document.querySelector<HTMLElement>(`.file-explorer [data-path="${escaped}"]`);
      row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [current]);

  const spotlightPaths = useMemo(
    () => (open && stage === "tour" && candidates.length > 0 ? new Set(candidates.map((c) => c.path)) : null),
    [open, stage, candidates],
  );

  // Reveal all spotlighted candidates' ancestor folders so every match is visible in the tree
  useEffect(() => {
    if (!spotlightPaths || spotlightPaths.size === 0) return;
    for (const p of spotlightPaths) {
      explorer.reveal(p, false);
    }
  }, [spotlightPaths]);

  const jumpToCandidate = useCallback(
    (path: string): boolean => {
      if (!open || stage !== "tour") return false;
      const found = candidates.findIndex((c) => c.path === path);
      if (found === -1) return false;
      // Clicking the already-focused candidate lets default open/toggle happen
      if (found === safeIndex) return false;
      setIndex(found);
      return true;
    },
    [open, stage, candidates, safeIndex],
  );

  return {
    open,
    stage,
    mode,
    query,
    attachedChips,
    candidates,
    spotlightPaths,
    remindCount,
    index: safeIndex,
    current,
    openProbe,
    closeProbe,
    toggleProbe,
    startTour,
    backToAsk,
    setQuery,
    addAttachedPaths,
    removeAttachedChip,
    jumpToCandidate,
    step,
  };
}

/**
 * 2-stage tutorial-style flowing speech bubble:
 *  - Stage 1 ("ask"): opens right beside the animated mascot button ("무엇을 도와드릴까요?")
 *  - Stage 2 ("tour"): smoothly glides down to sit right beside each highlighted file/folder row
 *    as the user clicks "다음 >" / "<".
 */
export function FileTreeGuideBubble({
  stage,
  mode,
  query,
  attachedChips,
  candidate,
  index,
  total,
  remindCount,
  onStartTour,
  onBackToAsk,
  onQueryChange,
  onAddAttachedPaths,
  onRemoveAttachedChip,
  onStep,
  onClose,
}: {
  stage: "ask" | "scanning" | "tour";
  mode: ProbeMode;
  query: string;
  attachedChips: ProbeAttachedChip[];
  candidate: ProbeCandidate | null;
  index: number;
  total: number;
  remindCount: number;
  onStartTour: (m: ProbeMode, q?: string, chips?: ProbeAttachedChip[]) => void;
  onBackToAsk: () => void;
  onQueryChange: (q: string) => void;
  onAddAttachedPaths: (paths: string[]) => void;
  onRemoveAttachedChip: (path: string) => void;
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
}) {
  const [pos, setPos] = useState<{ left: number; top: number; arrowTop: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [editingRemind, setEditingRemind] = useState(false);
  const [remindDraft, setRemindDraft] = useState(candidate?.remindNote ?? "");
  const cardRef = useRef<HTMLDivElement>(null);
  const askInputRef = useRef<HTMLInputElement>(null);
  const remindInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setEditingRemind(false);
    setRemindDraft(candidate?.remindNote ?? "");
  }, [candidate?.path, candidate?.remindNote]);

  useEffect(() => {
    if (stage === "ask") {
      const t = window.setTimeout(() => askInputRef.current?.focus(), 40);
      return () => window.clearTimeout(t);
    }
  }, [stage]);

  useEffect(() => {
    if (editingRemind) remindInputRef.current?.focus();
  }, [editingRemind]);

  // Close guide bubble on outside click (keep open when interacting with mascot button, inline search box, or dragging from file tree)
  useEffect(() => {
    const onOutsideDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (cardRef.current?.contains(target)) return;
      if (target.closest(".vds-mascot-tab-btn")) return;
      if (target.closest(".vds-gb-probe-search")) return;
      if (target.closest(".file-explorer .tree-item-self")) return;
      onClose();
    };
    window.addEventListener("mousedown", onOutsideDown, true);
    return () => window.removeEventListener("mousedown", onOutsideDown, true);
  }, [onClose]);

  const measure = useCallback(() => {
    const cardHeight = cardRef.current?.offsetHeight ?? (stage === "ask" ? 210 : 196);
    const cardWidth = 312;
    const explorerEl = document.querySelector<HTMLElement>(".file-explorer");
    const mascotEl = document.querySelector<HTMLElement>(".vds-mascot-tab-btn");
    const expRight = explorerEl?.getBoundingClientRect().right ?? mascotEl?.getBoundingClientRect().right ?? 260;

    if (stage === "ask" || stage === "scanning" || !candidate) {
      const anchor = mascotEl?.getBoundingClientRect();
      if (!anchor) return;
      const left = Math.min(Math.max(anchor.right + 12, expRight + 10), window.innerWidth - cardWidth - 16);
      const top = Math.max(10, Math.min(anchor.top - 4, window.innerHeight - cardHeight - 16));
      const arrowTop = Math.max(18, Math.min(anchor.top + anchor.height / 2 - top, cardHeight - 20));
      setPos({ left, top, arrowTop });
      return;
    }

    const escaped =
      typeof CSS !== "undefined" && CSS.escape ? CSS.escape(candidate.path) : candidate.path.replace(/"/g, '\\"');
    const row = document.querySelector<HTMLElement>(`.file-explorer [data-path="${escaped}"]`);
    if (!row) {
      // Fallback near mascot until row expands
      const anchor = mascotEl?.getBoundingClientRect();
      if (anchor) {
        const left = Math.min(expRight + 12, window.innerWidth - cardWidth - 16);
        setPos({ left, top: Math.max(12, anchor.bottom + 12), arrowTop: 24 });
      }
      return;
    }
    const rowRect = row.getBoundingClientRect();
    const left = Math.min(expRight + 12, window.innerWidth - cardWidth - 16);
    const idealTop = rowRect.top + rowRect.height / 2 - 34;
    const top = Math.max(12, Math.min(idealTop, window.innerHeight - cardHeight - 16));
    const arrowTop = Math.max(18, Math.min(rowRect.top + rowRect.height / 2 - top, cardHeight - 20));
    setPos({ left, top, arrowTop });
  }, [stage, candidate]);

  useLayoutEffect(() => {
    measure();
    const t1 = window.setTimeout(measure, 90);
    const t2 = window.setTimeout(measure, 240);
    const scrollEl = document.querySelector<HTMLElement>(".file-explorer .nav-files-container");
    const onExplorerChange = () => {
      window.requestAnimationFrame(measure);
      window.setTimeout(measure, 80);
    };
    const offExplorer = explorer.subscribe(onExplorerChange);
    scrollEl?.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    return () => {
      offExplorer();
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      scrollEl?.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [measure, index, editingRemind]);

  const saveRemind = () => {
    if (!candidate) return;
    setProbeRemind(candidate.path, remindDraft);
    setEditingRemind(false);
    if (remindDraft.trim()) notice("리마인드를 저장했습니다");
    else notice("리마인드를 해제했습니다");
  };

  const handleOpen = () => {
    if (!candidate) return;
    if (candidate.kind === "file") {
      openFile(candidate.path, "current", candidate.remindLineNo ? { line: candidate.remindLineNo } : {});
      onClose();
    } else {
      explorer.setZoomRoot(candidate.path);
      onClose();
    }
  };

  const handleZoomFolder = () => {
    if (!candidate) return;
    const targetFolder = candidate.kind === "folder" ? candidate.path : dirname(candidate.path);
    explorer.setZoomRoot(targetFolder);
    onClose();
  };

  if (!pos) return null;

  return createPortal(
    <div
      ref={cardRef}
      className={cx("vds-guide-bubble", stage === "tour" && "is-tour")}
      style={{ left: pos.left, top: pos.top }}
      role="dialog"
      aria-label="작업 리마인더 가이드"
    >
      <span className="vds-probe-arrow" style={{ top: pos.arrowTop }} />

      {stage === "ask" ? (
        <>
          <div className="vds-guide-ask-head">
            <div className="vds-comp-brand">
              <ProbeMascot size={22} active mood="happy" />
              <div className="vds-guide-ask-titles">
                <div className="vds-guide-ask-title">무엇을 찾아드릴까요?</div>
                <div className="vds-guide-ask-sub">파일 트리에서 바로 짚어드릴게요</div>
              </div>
            </div>
            <button
              type="button"
              className="vds-comp-close"
              aria-label="닫기"
              title="닫기 (Esc)"
              onClick={onClose}
            >
              <X size={13} />
            </button>
          </div>

          <div className="vds-guide-ask-body">
            <div className="vds-guide-quick-list">
              <button
                type="button"
                className="vds-guide-quick-item"
                onClick={() => onStartTour("recent", "")}
              >
                <Clock size={13} className="vds-guide-quick-ico" />
                <span>마지막으로 작업하던 파일 보기</span>
                <ChevronRight size={13} className="vds-guide-quick-arr" />
              </button>
              <button
                type="button"
                className="vds-guide-quick-item"
                onClick={() => onStartTour("remind", "")}
              >
                <Bell size={13} className="vds-guide-quick-ico" />
                <span>
                  내가 리마인드해 둔 파일
                  {remindCount > 0 ? ` (${remindCount})` : ""}
                </span>
                <ChevronRight size={13} className="vds-guide-quick-arr" />
              </button>
              <button
                type="button"
                className="vds-guide-quick-item"
                onClick={() => onStartTour("folder", "")}
              >
                <CheckSquare size={13} className="vds-guide-quick-ico" />
                <span>할 일·코멘트 남아있는 파일</span>
                <ChevronRight size={13} className="vds-guide-quick-arr" />
              </button>
            </div>
            <div className="vds-guide-examples">
              <div className="vds-guide-examples-label">이렇게 물어보세요</div>
              <div className="vds-guide-example-chips">
                <button
                  type="button"
                  className="vds-guide-example-chip"
                  onClick={() => onStartTour("search", "파리 미술관 동선 정리한 자료 어딨지?")}
                >
                  “파리 미술관 동선 정리한 자료 어딨지?”
                </button>
                <button
                  type="button"
                  className="vds-guide-example-chip"
                  onClick={() => onStartTour("search", "연구 방법론 논문 어디 썼더라?")}
                >
                  “연구 방법론 논문 어디 썼더라?”
                </button>
              </div>
            </div>
          </div>
        </>
      ) : stage === "scanning" ? (
        <div className="vds-guide-scanning">
          <ProbeMascot size={22} active mood="searching" />
          <div className="vds-guide-scanning-copy">
            <div className="vds-guide-ask-title">관련 자료를 추려보고 있어요…</div>
            <div className="vds-guide-ask-sub">
              {query ? `“${query}”` : "선택한 폴더 안을 훑는 중"}
            </div>
          </div>
        </div>
      ) : candidate ? (
        <>
            <div className="vds-probe-head">
              <div className="vds-probe-head-main">
                <ProbeMascot size={20} active mood={mode === "search" ? "searching" : "happy"} />
                <div className="vds-probe-head-titles">
                  <div className="vds-probe-title" title={candidate.title}>
                    {candidate.title}
                  </div>
                  <div className="vds-probe-path" title={candidate.parentPath}>
                    {candidate.parentPath}
                  </div>
                </div>
              </div>
              <div className="vds-comp-head-right">
                {total > 1 && (
                  <span className="vds-probe-step-pill">
                    {index + 1} / {total}
                  </span>
                )}
                <button
                  type="button"
                  className="vds-comp-close"
                  aria-label="다시 묻기"
                  title="다시 묻기"
                  onClick={onBackToAsk}
                >
                  <ArrowLeft size={13} />
                </button>
                <button
                  type="button"
                  className="vds-comp-close"
                  aria-label="닫기"
                  title="닫기 (Esc)"
                  onClick={onClose}
                >
                  <X size={13} />
                </button>
              </div>
            </div>

            <div className="vds-probe-body">
              {candidate.probeReason && (
                <div className="vds-probe-reason-line">{candidate.probeReason}</div>
              )}
              {editingRemind ? (
                <div className="vds-probe-remind-edit">
                  <input
                    ref={remindInputRef}
                    type="text"
                    className="vds-probe-remind-input"
                    value={remindDraft}
                    placeholder="예: 점심 먹고 3장 결론 다시 보기"
                    onChange={(e) => setRemindDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        saveRemind();
                      } else if (e.key === "Escape") {
                        e.stopPropagation();
                        setEditingRemind(false);
                      }
                    }}
                  />
                  <button type="button" className="vds-probe-remind-save" onClick={saveRemind}>
                    저장
                  </button>
                </div>
              ) : candidate.remindNote ? (
                <div className="vds-probe-remind-comment">
                  <div className="vds-probe-remind-comment-head">
                    <span className="fg-avatar is-sm mod-user">Y</span>
                    <span className="vds-probe-remind-author">You</span>
                    <span className="vds-probe-remind-time">
                      {formatRelativeTime(candidate.remindAt ?? Date.now())}
                    </span>
                    <div className="vds-probe-remind-head-actions">
                      <button
                        type="button"
                        className="vds-probe-remind-edit-btn"
                        title="리마인드 수정"
                        aria-label="리마인드 수정"
                        onClick={() => setEditingRemind(true)}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        className="vds-probe-remind-resolve"
                        title="해결 완료"
                        aria-label="리마인드 해결 완료"
                        onClick={() => {
                          setProbeRemind(candidate.path, "");
                          notice("리마인드를 해결 완료했습니다");
                        }}
                      >
                        <CheckCircle2 size={14} />
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="vds-probe-remind-body"
                    title={
                      candidate.remindSection
                        ? `"${candidate.remindSection}" 위치로 바로 이동`
                        : "클릭해 문서로 바로 이동"
                    }
                    onClick={handleOpen}
                  >
                    {candidate.remindSection && (
                      <span className="vds-probe-remind-sec-tag">#{candidate.remindSection}</span>
                    )}
                    <span>{candidate.remindNote}</span>
                  </button>
                </div>
              ) : null}

              {/* For folder cards: show actual key files inside so the user can open them directly */}
              {candidate.folderHighlights && candidate.folderHighlights.length > 0 && (
                <div className="vds-probe-folder-items">
                  {candidate.folderHighlights.map((item) => (
                    <button
                      key={item.path}
                      type="button"
                      className="vds-probe-folder-item"
                      onClick={() => {
                        if (item.kind === "file") {
                          openFile(item.path, "current");
                          onClose();
                        } else {
                          explorer.setZoomRoot(item.path);
                          onClose();
                        }
                      }}
                    >
                      {item.kind === "folder" ? (
                        <Folder size={12} className="vds-probe-chip-ico" />
                      ) : (
                        <FileText size={12} className="vds-probe-chip-ico" />
                      )}
                      <span>{item.name}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Compact 1-line status summary (replaces cluttered multi-row log wall) */}
              {candidate.logs.length > 0 && (
                <div className="vds-probe-meta-line">
                  {candidate.logs
                    .filter((l) => l.kind !== "match")
                    .map((l) => l.label)
                    .join(" · ")}
                </div>
              )}

              {/* Only show snippet box when an explicit keyword search matched inside the file */}
              {candidate.logs
                .filter((l) => l.kind === "match" && l.detail)
                .slice(0, 1)
                .map((m, idx) => (
                  <div key={idx} className="vds-probe-match-box">
                    {renderHighlightedText(m.detail!, candidate.highlightTerm)}
                  </div>
                ))}

              {!editingRemind && !candidate.remindNote && (
                <button
                  type="button"
                  className="vds-probe-add-remind"
                  onClick={() => setEditingRemind(true)}
                >
                  <Bell size={12} />
                  <span>리마인드 남기기</span>
                </button>
              )}
            </div>

            <div className="vds-probe-foot">
              <div className="vds-probe-actions">
                <button type="button" className="vds-probe-open-pill" onClick={handleOpen}>
                  {candidate.kind === "file" ? "열기" : "Zoom"}
                </button>
                {candidate.kind === "file" && dirname(candidate.path) && (
                  <button type="button" className="vds-probe-link is-muted" onClick={handleZoomFolder}>
                    <Crosshair size={11} />
                    <span>Zoom</span>
                  </button>
                )}
              </div>
              {total > 1 && (
                <div className="vds-probe-nav">
                  <button
                    type="button"
                    className="vds-probe-nav-btn"
                    title="이전"
                    onClick={() => onStep(-1)}
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <button
                    type="button"
                    className="vds-probe-nav-btn is-primary"
                    title="다음"
                    onClick={() => onStep(1)}
                  >
                    <span>다음</span>
                    <ChevronRight size={13} />
                  </button>
                </div>
              )}
            </div>
        </>
      ) : (
        <div className="vds-guide-empty-wrap">
          <div className="vds-guide-ask-head">
            <div className="vds-comp-brand">
              <ProbeMascot size={20} active mood="idle" />
              <span className="vds-guide-ask-title">찾은 항목이 없어요</span>
            </div>
            <button type="button" className="vds-comp-close" onClick={onClose}>
              <X size={13} />
            </button>
          </div>
          <div className="vds-comp-empty">
            {mode === "remind"
              ? "아직 리마인드해 둔 파일이 없어요. 최근 작업에서 리마인드를 남겨보세요!"
              : `"${query}"와 일치하는 파일이나 폴더가 없어요.`}
          </div>
          <div className="vds-probe-foot">
            <button type="button" className="vds-probe-link" onClick={onBackToAsk}>
              <ArrowLeft size={12} />
              <span>다시 묻기</span>
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}

/**
 * Document top-bar Remind button (`🔔`).
 * Lets the user leave a 1-line "pick up here tomorrow" reminder anchored to the
 * active document & current heading section (e.g. `연구 방법론`) in 2 seconds.
 */
export function ProbeSidebarPane({
  probe,
}: {
  probe: ReturnType<typeof useFileTreeProbe>;
}) {
  const mem = useStore(probeMemoryStore);
  const st = useStore(ui);
  const [subTab, setSubTab] = useState<"recent" | "remind" | "unfinished" | "tags">("recent");
  const [dragOver, setDragOver] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (st.searchFocus > 0) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [st.searchFocus]);

  const query = st.searchQuery;
  const setQuery = (q: string) => ui.set({ searchQuery: q });

  const hasFilter = query.trim().length > 0 || probe.attachedChips.length > 0;

  // Full-text search results (scoped by attached folder/file chips when present)
  const searchResults = useMemo(() => {
    if (!query.trim()) return [];
    const raw = vault.search(query);
    if (!probe.attachedChips.length) return raw;
    return raw.filter((r) =>
      probe.attachedChips.some((c) =>
        c.kind === "folder" ? isSameOrDescendant(r.file.path, c.path) : r.file.path === c.path,
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, probe.attachedChips, vault.version]);

  const searchTotal = searchResults.reduce((n, r) => n + Math.max(1, r.matches.length), 0);

  // Candidates for Recent / Remind / Unfinished / Attached-chip-only views
  const listMode: ProbeMode =
    probe.attachedChips.length > 0
      ? "search"
      : subTab === "remind"
        ? "remind"
        : subTab === "unfinished"
          ? "folder"
          : "recent";

  const items = useMemo(() => {
    if (query.trim()) return [];
    return buildCandidates(listMode, "", probe.attachedChips);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listMode, query, probe.attachedChips, mem, vault.version]);

  const tags = useMemo(
    () => [...vault.getAllTags().entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vault.version],
  );

  const launchTreeTour = (startAtPath?: string) => {
    const modeToUse: ProbeMode = query.trim() || probe.attachedChips.length > 0 ? "search" : listMode;
    probe.startTour(modeToUse, query.trim(), probe.attachedChips, startAtPath);
  };

  return (
    <div className="vds-probe-pane">
      {/* Unified search + drag-drop chip box */}
      <div
        className={cx("vds-guide-drop-box vds-probe-pane-input", dragOver && "is-drag-over")}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(DRAG_MIME) || dragManager.draggable || e.dataTransfer.types.includes("text/plain")) {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = "copy";
            setDragOver(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOver(false);
          const paths = extractDroppedPaths(e.dataTransfer);
          if (paths.length) {
            probe.addAttachedPaths(paths);
            inputRef.current?.focus();
          }
        }}
      >
        {probe.attachedChips.length > 0 && (
          <div className="vds-guide-chip-row">
            {probe.attachedChips.map((chip) => (
              <span
                key={chip.path}
                className={cx("vds-guide-chip", chip.kind === "folder" ? "is-folder" : "is-file")}
                title={chip.path}
              >
                {chipIcon(chip)}
                <span className="vds-guide-chip-label">{chip.label}</span>
                <button
                  type="button"
                  className="vds-guide-chip-x"
                  aria-label={`${chip.label} 제거`}
                  onClick={() => probe.removeAttachedChip(chip.path)}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="vds-guide-input-inner">
          <Search size={13} className="vds-probe-input-ico" />
          <input
            ref={inputRef}
            type="text"
            className="vds-probe-input"
            value={query}
            spellCheck={false}
            placeholder="검색, #태그, 또는 폴더·파일 드래그..."
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
              } else if (e.key === "Backspace" && !query && probe.attachedChips.length > 0) {
                probe.removeAttachedChip(probe.attachedChips[probe.attachedChips.length - 1].path);
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="vds-probe-close-btn"
              aria-label="검색어 지우기"
              onClick={() => setQuery("")}
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Segment pills (shown when not typing a search query and no chips attached) */}
      {!hasFilter && (
        <div className="vds-probe-seg-bar" role="tablist">
          <button
            type="button"
            className={cx("vds-probe-seg-btn", subTab === "recent" && "is-active")}
            onClick={() => setSubTab("recent")}
          >
            최근
          </button>
          <button
            type="button"
            className={cx("vds-probe-seg-btn", subTab === "remind" && "is-active")}
            onClick={() => setSubTab("remind")}
          >
            리마인드{probe.remindCount > 0 ? ` ${probe.remindCount}` : ""}
          </button>
          <button
            type="button"
            className={cx("vds-probe-seg-btn", subTab === "unfinished" && "is-active")}
            onClick={() => setSubTab("unfinished")}
          >
            미완료
          </button>
          <button
            type="button"
            className={cx("vds-probe-seg-btn", subTab === "tags" && "is-active")}
            onClick={() => setSubTab("tags")}
          >
            # 태그
          </button>
        </div>
      )}

      {/* Results / Hub body */}
      <div className="vds-probe-pane-body">
        {query.trim() ? (
          <>
            <div className="vds-probe-pane-meta">
              <span>{searchTotal ? `${searchTotal}건 일치` : "일치하는 항목이 없어요"}</span>
              {searchResults.length > 0 && (
                <button
                  type="button"
                  className="vds-probe-tour-btn"
                  title="파일 트리에서 위치 하나씩 짚어보기"
                  onClick={() => launchTreeTour()}
                >
                  <Crosshair size={11} />
                  <span>트리에서 짚기</span>
                </button>
              )}
            </div>
            <div className="search-results-children">
              {searchResults.map((r) => {
                const isCollapsed = collapsed.has(r.file.path);
                return (
                  <div key={r.file.path} className="tree-item search-result">
                    <div
                      className="tree-item-self search-result-file-title is-clickable"
                      onClick={() => {
                        const next = new Set(collapsed);
                        if (isCollapsed) next.delete(r.file.path);
                        else next.add(r.file.path);
                        setCollapsed(next);
                      }}
                    >
                      <div className={cx("tree-item-icon collapse-icon", isCollapsed && "is-collapsed")}>
                        <ChevronRight className="svg-icon right-triangle" />
                      </div>
                      <div className="tree-item-inner">
                        {r.file.extension === "md" ? r.file.basename : r.file.name}
                      </div>
                      <div className="tree-item-flair">{r.matches.length || ""}</div>
                    </div>
                    {!isCollapsed && (
                      <div className="search-result-file-matches">
                        {r.matches.slice(0, 12).map((m, i) => {
                          const start = Math.max(0, m.from - 32);
                          return (
                            <div
                              key={i}
                              className="search-result-file-match"
                              onClick={(e) =>
                                openFile(r.file.path, e.ctrlKey || e.metaKey ? "tab" : "current", { line: m.line })
                              }
                            >
                              {start > 0 && "…"}
                              {m.text.slice(start, m.from)}
                              <span className="search-result-file-matched-text">
                                {m.text.slice(m.from, m.from + m.length)}
                              </span>
                              {m.text.slice(m.from + m.length, m.from + m.length + 64)}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        ) : !hasFilter && subTab === "tags" ? (
          <div className="vds-probe-tag-cloud">
            {tags.length === 0 ? (
              <div className="pane-empty">등록된 태그가 없어요.</div>
            ) : (
              tags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  className="vds-probe-tag-pill"
                  onClick={() => setQuery(`#${tag}`)}
                >
                  <span>#{tag}</span>
                  <span className="vds-probe-tag-cnt">{count}</span>
                </button>
              ))
            )}
          </div>
        ) : (
          <>
            {items.length > 0 && (
              <div className="vds-probe-pane-meta">
                <span>{items.length}개 항목</span>
                <button
                  type="button"
                  className="vds-probe-tour-btn"
                  title="파일 트리에서 위치 하나씩 짚어보기"
                  onClick={() => launchTreeTour()}
                >
                  <Crosshair size={11} />
                  <span>트리에서 짚기</span>
                </button>
              </div>
            )}
            {items.length === 0 ? (
              <div className="pane-empty">
                {subTab === "remind"
                  ? "아직 리마인드해 둔 파일이 없어요. 문서 우측 상단 🔔 버튼으로 남겨보세요."
                  : "표시할 항목이 없어요."}
              </div>
            ) : (
              <div className="vds-probe-card-list">
                {items.map((item) => (
                  <div key={item.path} className="vds-probe-list-card">
                    <div className="vds-probe-list-card-head">
                      <button
                        type="button"
                        className="vds-probe-list-card-title"
                        title={item.path}
                        onClick={() => {
                          if (item.kind === "file") {
                            openFile(item.path, "current", item.remindLineNo ? { line: item.remindLineNo } : {});
                          } else {
                            settings.set({ leftTab: "files" });
                            explorer.setZoomRoot(item.path);
                          }
                        }}
                      >
                        {item.title}
                      </button>
                      <button
                        type="button"
                        className="vds-probe-list-locate"
                        title="파일 트리에서 짚어보기"
                        aria-label="파일 트리에서 짚어보기"
                        onClick={() => launchTreeTour(item.path)}
                      >
                        <Crosshair size={12} />
                      </button>
                    </div>
                    <div className="vds-probe-list-card-path">{item.parentPath}</div>
                    {item.remindNote && (
                      <div className="vds-probe-remind-comment vds-probe-list-remind">
                        <div className="vds-probe-remind-comment-head">
                          <span className="fg-avatar is-sm mod-user">Y</span>
                          <span className="vds-probe-remind-author">You</span>
                          <span className="vds-probe-remind-time">
                            {formatRelativeTime(item.remindAt ?? Date.now())}
                          </span>
                          <button
                            type="button"
                            className="vds-probe-remind-resolve"
                            title="해결 완료"
                            onClick={() => {
                              setProbeRemind(item.path, "");
                              notice("리마인드를 해결 완료했습니다");
                            }}
                          >
                            <CheckCircle2 size={13} />
                          </button>
                        </div>
                        <button
                          type="button"
                          className="vds-probe-remind-body"
                          onClick={() =>
                            openFile(item.path, "current", item.remindLineNo ? { line: item.remindLineNo } : {})
                          }
                        >
                          {item.remindSection && (
                            <span className="vds-probe-remind-sec-tag">#{item.remindSection}</span>
                          )}
                          <span>{item.remindNote}</span>
                        </button>
                      </div>
                    )}
                    {item.logs.length > 0 && (
                      <div className="vds-probe-meta-line">
                        {item.logs
                          .filter((l) => l.kind !== "match")
                          .map((l) => l.label)
                          .join(" · ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function FileTreeProbeInlineSearch({
  query,
  attachedChips,
  onQueryChange,
  onAddAttachedPaths,
  onRemoveAttachedChip,
  onSubmit,
  onClose,
}: {
  query: string;
  attachedChips: ProbeAttachedChip[];
  onQueryChange: (q: string) => void;
  onAddAttachedPaths: (paths: string[]) => void;
  onRemoveAttachedChip: (path: string) => void;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div
      className={cx("vds-gb-probe-search", dragOver && "is-drag-over")}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_MIME) || dragManager.draggable || e.dataTransfer.types.includes("text/plain")) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "copy";
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        const paths = extractDroppedPaths(e.dataTransfer);
        if (paths.length) {
          onAddAttachedPaths(paths);
          inputRef.current?.focus();
        }
      }}
    >
      {attachedChips.length > 0 && (
        <div className="vds-guide-chip-row">
          {attachedChips.map((chip) => (
            <span
              key={chip.path}
              className={cx("vds-guide-chip", chip.kind === "folder" ? "is-folder" : "is-file")}
              title={chip.path}
            >
              {chipIcon(chip)}
              <span className="vds-guide-chip-label">{chip.label}</span>
              <button
                type="button"
                className="vds-guide-chip-x"
                aria-label={`${chip.label} 제거`}
                onClick={() => onRemoveAttachedChip(chip.path)}
              >
                <X size={10} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="vds-gb-probe-search-row">
        <input
          ref={inputRef}
          type="text"
          className="vds-gb-probe-input"
          value={query}
          spellCheck={false}
          placeholder={
            attachedChips.length > 0
              ? "Enter로 훑기 또는 질문..."
              : "“전에 그 자료 어딨지?”"
          }
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (query.trim() || attachedChips.length > 0)) {
              e.preventDefault();
              onSubmit();
            } else if (e.key === "Backspace" && !query && attachedChips.length > 0) {
              onRemoveAttachedChip(attachedChips[attachedChips.length - 1].path);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
        />
        {(query.trim() || attachedChips.length > 0) && (
          <button
            type="button"
            className="vds-guide-go-btn"
            title="찾기 (Enter)"
            onClick={onSubmit}
          >
            <ChevronRight size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

export function DocRemindButton({ path }: { path: string }) {
  const mem = useStore(probeMemoryStore);
  const existing = path ? mem.reminds[path] : undefined;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [sectionMeta, setSectionMeta] = useState<{ section?: string; lineNo?: number }>({});
  const [pos, setPos] = useState<{ right: number; top: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (popRef.current?.contains(target) || btnRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  useEffect(() => {
    if (open && (!existing || editing)) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 30);
      return () => window.clearTimeout(t);
    }
  }, [open, existing, editing]);

  if (!path) return null;

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      setPos({ right: Math.max(12, window.innerWidth - r.right), top: r.bottom + 6 });
    }
    const detected = detectCurrentSection(path);
    setSectionMeta(detected);
    setDraft(existing?.note ?? "");
    setEditing(!existing);
    setOpen(true);
  };

  const handleSave = () => {
    setProbeRemind(path, draft, sectionMeta);
    if (draft.trim()) {
      notice(sectionMeta.section ? `"${sectionMeta.section}" 위치로 리마인드를 저장했습니다` : "리마인드를 저장했습니다");
    } else {
      notice("리마인드를 해제했습니다");
    }
    setEditing(false);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={cx("jenni-header-icon-btn vds-doc-remind-btn", existing && "has-remind")}
        aria-label={existing ? "리마인드 보기 / 수정" : "리마인드 남기기"}
        title={existing ? `리마인드: ${existing.note}` : "리마인드 남기기"}
        onClick={toggle}
      >
        <Bell size={15} />
        {existing && <span className="vds-doc-remind-dot" />}
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={popRef}
            className="vds-doc-remind-pop"
            style={{ right: pos.right, top: pos.top }}
            role="dialog"
            aria-label="리마인드"
          >
            <div className="vds-doc-remind-head">
              <span className="vds-doc-remind-title">리마인드</span>
              {(existing?.section ?? sectionMeta.section) && (
                <span className="vds-doc-remind-loc" title={existing?.section ?? sectionMeta.section}>
                  · {existing?.section ?? sectionMeta.section}
                </span>
              )}
            </div>

            {existing && !editing ? (
              <div className="vds-probe-remind-comment">
                <div className="vds-probe-remind-comment-head">
                  <span className="fg-avatar is-sm mod-user">Y</span>
                  <span className="vds-probe-remind-author">You</span>
                  <span className="vds-probe-remind-time">{formatRelativeTime(existing.createdAt)}</span>
                  <div className="vds-probe-remind-head-actions">
                    <button
                      type="button"
                      className="vds-probe-remind-edit-btn"
                      title="수정"
                      aria-label="리마인드 수정"
                      onClick={() => {
                        setDraft(existing.note);
                        setEditing(true);
                      }}
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      className="vds-probe-remind-resolve"
                      title="해결 완료"
                      aria-label="리마인드 해결 완료"
                      onClick={() => {
                        setProbeRemind(path, "");
                        notice("리마인드를 해결 완료했습니다");
                        setOpen(false);
                      }}
                    >
                      <CheckCircle2 size={14} />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  className="vds-probe-remind-body"
                  title={existing.section ? `"${existing.section}" 위치로 이동` : "문서로 이동"}
                  onClick={() => {
                    if (existing.lineNo) openFile(path, "current", { line: existing.lineNo });
                    setOpen(false);
                  }}
                >
                  {existing.note}
                </button>
              </div>
            ) : (
              <div className="vds-doc-remind-pill-input">
                <input
                  ref={inputRef}
                  type="text"
                  className="vds-doc-remind-field"
                  value={draft}
                  placeholder="다음에 이어할 메모..."
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleSave();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setOpen(false);
                    }
                  }}
                />
                <button
                  type="button"
                  className={cx("vds-doc-remind-submit", draft.trim() && "is-ready")}
                  aria-label="저장"
                  title="저장 (Enter)"
                  onClick={handleSave}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
