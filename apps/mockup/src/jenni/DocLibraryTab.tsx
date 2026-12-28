import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ExternalLink,
  FileText,
  Film,
  Globe,
  Highlighter,
  Image as ImageIcon,
  ListTree,
  MoreHorizontal,
  Navigation,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { importAttachments, setLibraryHighlight } from "@just-demo/editor";
import { generateNodeId, type OutlineNode } from "@vibe/outliner/core";
import { DRAG_MIME, cx, dragManager, notice } from "@just-demo/ui";
import { activeEditor, settings, ui, useStore, vault } from "../app/store";
import { readOutlineText, writeOutlineText } from "../outline/outline-document";
import { DUMMY_CITATIONS } from "./dummy-data";
import { openFileBeside, openPdfSource, openSourceReader, openWebBeside } from "./store";
import type { CitationItem } from "./types";
import {
  addDocLibraryItem,
  docLibraryStore,
  removeDocLibraryItem,
  setAllDocLibraryAiSelect,
  toggleDocLibraryAiSelect,
  type DocLibraryItem,
  type DocLibraryKind,
} from "./doc-library-store";

interface EnrichedLibItem extends DocLibraryItem {
  /** Character offsets in the active Markdown document */
  positions: number[];
  /** 1-based line numbers in the active Markdown document */
  lines: number[];
  /** Exact text matched in the document (for Cross-Highlight) */
  matchText: string;
  /** True if discovered directly from .md text without being saved in store */
  ephemeral?: boolean;
}

function KindIcon({ kind }: { kind: DocLibraryKind }) {
  if (kind === "highlight") return <Highlighter size={13} className="gb-library-icon" />;
  if (kind === "citation") return <BookOpen size={13} className="gb-library-icon" />;
  if (kind === "web") return <Globe size={13} className="gb-library-icon" />;
  if (kind === "image") return <ImageIcon size={13} className="gb-library-icon" />;
  if (kind === "video") return <Film size={13} className="gb-library-icon" />;
  if (kind === "outline") return <ListTree size={13} className="gb-library-icon" />;
  return <FileText size={13} className="gb-library-icon" />;
}

const ORIGIN_LABEL: Record<NonNullable<DocLibraryItem["origin"]>, string> = {
  user: "내 밑줄",
  ai: "AI",
  comment: "코멘트",
};

function findOccurrences(haystack: string, needle: string): { positions: number[]; lines: number[] } {
  const positions: number[] = [];
  const lines: number[] = [];
  if (!haystack || !needle || needle.length < 2) return { positions, lines };
  const lowerH = haystack.toLowerCase();
  const lowerN = needle.toLowerCase();
  let idx = 0;
  while ((idx = lowerH.indexOf(lowerN, idx)) !== -1) {
    positions.push(idx);
    lines.push(haystack.slice(0, idx).split("\n").length);
    idx += needle.length;
  }
  return { positions, lines };
}

const NO_ITEMS: DocLibraryItem[] = [];

export function DocLibraryTab({
  path,
  query,
  addTriggerNonce = 0,
}: {
  path: string;
  query: string;
  addTriggerNonce?: number;
}) {
  const libState = useStore(docLibraryStore);
  const storedItems = libState.byDoc[path] ?? NO_ITEMS;

  const [vaultRev, setVaultRev] = useState(0);
  useEffect(
    () =>
      vault.subscribe((ev) => {
        if ((ev.type === "modify" && ev.file.path === path) || ev.type === "rename" || ev.type === "delete") {
          // The list may follow a moment later: typing goes first.
          startTransition(() => setVaultRev((n) => n + 1));
        }
      }),
    [path],
  );

  const activeFile = path ? vault.getFileByPath(path) : null;
  const activeMdText = useMemo(() => {
    void vaultRev;
    if (!activeFile) return "";
    if (activeFile.extension === "md") return vault.read(activeFile);
    if (activeFile.extension === "outline") {
      const { project } = readOutlineText(vault.read(activeFile), activeFile.basename);
      if (!project) return "";
      const chunks: string[] = [];
      const walk = (nodes: OutlineNode[]) => {
        for (const n of nodes) {
          if (n.text) chunks.push(n.text);
          if (n.note) chunks.push(n.note);
          if (n.file?.target) {
            chunks.push(`[[${n.file.target}]]`);
            const bare = n.file.target.split("/").pop();
            if (bare) chunks.push(`[[${bare}]]`);
          }
          if (n.children.length) walk(n.children);
        }
      };
      walk(project.rootNodes);
      return chunks.join("\n");
    }
    return "";
  }, [activeFile, path, libState, vaultRev]);

  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [clickedMatchKey, setClickedMatchKey] = useState<string | null>(null);
  const [addMode, setAddMode] = useState<null | "menu" | "vault" | "url" | "highlight">(null);
  const [vaultPickQuery, setVaultPickQuery] = useState("");
  const [urlTitle, setUrlTitle] = useState("");
  const [urlHref, setUrlHref] = useState("");
  const [urlExcerpt, setUrlExcerpt] = useState("");
  const [hlText, setHlText] = useState("");
  const [hlSourceRef, setHlSourceRef] = useState("");
  const [dropActive, setDropActive] = useState(false);
  const localFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (addTriggerNonce > 0) {
      setAddMode((m) => (m ? null : "menu"));
    }
  }, [addTriggerNonce]);

  useEffect(() => {
    if (!menuOpenId) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && !t.closest(".dl-more-wrap")) setMenuOpenId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpenId(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpenId]);

  const toCitationItem = (item: EnrichedLibItem): CitationItem => {
    if (item.citationId && DUMMY_CITATIONS[item.citationId]) {
      const base = DUMMY_CITATIONS[item.citationId];
      return {
        ...base,
        isAcademic: true,
        vaultPath: item.path ?? base.vaultPath,
        previewKind: item.kind === "pdf" ? "pdf" : item.kind === "image" ? "image" : base.previewKind,
      };
    }
    const yearMatch = /\b(19|20)\d{2}\b/.exec(item.meta) ?? /\b(19|20)\d{2}\b/.exec(item.title);
    const year = yearMatch ? Number(yearMatch[0]) : 0;
    const isImg = item.kind === "image" || /\.(png|jpe?g|gif|webp|svg)$/i.test(item.path ?? item.title);
    const isPdf = item.kind === "pdf" || /\.pdf$/i.test(item.path ?? item.title);
    const isVideo = item.kind === "video" || /\.(mp4|webm|mov|m4v|ogv)$/i.test(item.path ?? item.title);
    const isWeb = item.kind === "web" || Boolean(item.url && !item.path && item.kind !== "highlight");
    const isHighlight = item.kind === "highlight";
    const isAcademic = item.kind === "citation";

    const kindType: CitationItem["type"] = isHighlight
      ? "하이라이트"
      : isAcademic
        ? "논문"
        : isPdf
          ? "PDF"
          : isImg
            ? "이미지"
            : isVideo
              ? "동영상"
              : isWeb
                ? "웹 링크"
                : "문서";

    return {
      id: item.citationId ?? item.id,
      inlineLabel: item.insertText,
      narrativeLabel: item.title,
      title: item.title,
      authors: item.sourceRef || item.meta.split("·")[0]?.trim() || "소스",
      venue: item.meta,
      year,
      type: kindType,
      isAcademic,
      openAccess: isAcademic,
      abstract: item.excerpt || `${item.title}`,
      citedPage: item.page,
      vaultPath: item.path,
      previewKind: isHighlight
        ? "highlight"
        : isImg
          ? "image"
          : isVideo
            ? "video"
            : isPdf
              ? "pdf"
              : isWeb
                ? "web"
                : undefined,
      highlightOrigin: item.origin,
      sourceRef: item.sourceRef,
      url: item.url,
    };
  };

  const jumpCursorRef = useRef<Map<string, number>>(new Map());

  // Listen for inline citation clicks in the editor (본문 → Library sync)
  useEffect(() => {
    const onCitClick = (e: Event) => {
      const label = (e as CustomEvent<{ label?: string }>).detail?.label;
      if (label) setClickedMatchKey(label.toLowerCase());
    };
    window.addEventListener("jenni:editor-citation-click", onCitClick);
    return () => window.removeEventListener("jenni:editor-citation-click", onCitClick);
  }, []);

  // Partition into NotebookLM 2-section Source Vault:
  // 1) `sourceItems`: Full sources (PDF, 이미지, 동영상, 웹 링크, 볼트 문서/아웃라인)
  // 2) `highlightItems`: Highlights & clips (내 밑줄, AI 발췌, 코멘트 근거, 인용문)
  const { sourceItems, highlightItems, allEnriched } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sources: EnrichedLibItem[] = [];
    const highlights: EnrichedLibItem[] = [];
    const matchedNeedles = new Set<string>();

    const pushToBucket = (enriched: EnrichedLibItem) => {
      if (enriched.kind === "highlight" || enriched.kind === "citation") {
        highlights.push(enriched);
      } else {
        sources.push(enriched);
      }
    };

    for (const item of storedItems) {
      let occ = findOccurrences(activeMdText, item.insertText);
      let matchText = item.insertText;
      if (occ.positions.length === 0 && item.kind !== "citation" && item.kind !== "highlight") {
        const bare = item.title.replace(/\.md$/i, "");
        const alt = findOccurrences(activeMdText, `[[${bare}`);
        if (alt.positions.length > 0) {
          occ = alt;
          matchText = bare;
        }
      }

      const enriched: EnrichedLibItem = {
        ...item,
        positions: occ.positions,
        lines: occ.lines,
        matchText,
      };

      const passesQuery =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.meta.toLowerCase().includes(q) ||
        item.excerpt.toLowerCase().includes(q) ||
        (item.sourceRef?.toLowerCase().includes(q) ?? false);

      if (occ.positions.length > 0) {
        matchedNeedles.add(matchText.toLowerCase());
        matchedNeedles.add(item.insertText.toLowerCase());
        matchedNeedles.add(item.title.toLowerCase());
        if (item.path) {
          matchedNeedles.add(item.path.toLowerCase());
          const pathBare = item.path.split("/").pop();
          if (pathBare) matchedNeedles.add(pathBare.toLowerCase());
        }
      }
      if (passesQuery) pushToBucket(enriched);
    }

    // Also auto-discover any citations or wikilinks in `.md` not yet in storedItems
    if (activeMdText) {
      const citRe = /\([^()\n]{2,56},\s*(?:19|20)\d{2}[a-z]?(?:,\s*p\.?\s*\d+(?:[-–]\d+)?)?\)/g;
      const discovered = new Map<string, EnrichedLibItem>();
      let m: RegExpExecArray | null;
      while ((m = citRe.exec(activeMdText)) !== null) {
        const raw = m[0];
        if (matchedNeedles.has(raw.toLowerCase())) continue;
        const existing = discovered.get(raw);
        const line = activeMdText.slice(0, m.index).split("\n").length;
        if (existing) {
          existing.positions.push(m.index);
          existing.lines.push(line);
        } else {
          const norm = raw.toLowerCase();
          const cit = Object.values(DUMMY_CITATIONS).find(
            (c) =>
              c.inlineLabel.toLowerCase() === norm ||
              norm.includes(c.authors.split(",")[0].trim().toLowerCase()),
          );
          discovered.set(raw, {
            id: `auto-cit-${raw}`,
            kind: "citation",
            title: cit?.narrativeLabel ?? raw.replace(/[()]/g, ""),
            insertText: raw,
            meta: cit ? `${cit.venue} · ${cit.year}` : "본문 인용",
            excerpt: cit ? `${cit.title} — ${cit.abstract}` : "본문에서 직접 인용된 참고문헌입니다.",
            citationId: cit?.id,
            selectedForAi: false,
            positions: [m.index],
            lines: [line],
            matchText: raw,
            ephemeral: true,
          });
        }
      }

      const linkRe = /!?\[\[([^\]|#\n]+)(?:#[^\]|\n]+)?(?:\|[^\]\n]+)?\]\]/g;
      while ((m = linkRe.exec(activeMdText)) !== null) {
        const raw = m[0];
        const target = m[1].trim();
        const resolved = vault.resolveLink(target, path);
        if (
          matchedNeedles.has(raw.toLowerCase()) ||
          matchedNeedles.has(target.toLowerCase()) ||
          (resolved &&
            (matchedNeedles.has(resolved.path.toLowerCase()) ||
              matchedNeedles.has(resolved.name.toLowerCase())))
        ) {
          continue;
        }
        const key = resolved?.path ?? target;
        const existing = discovered.get(key);
        const line = activeMdText.slice(0, m.index).split("\n").length;
        if (existing) {
          existing.positions.push(m.index);
          existing.lines.push(line);
        } else {
          const ext = resolved?.extension.toLowerCase() ?? target.split(".").pop()?.toLowerCase() ?? "md";
          const kind: DocLibraryKind =
            ext === "pdf"
              ? "pdf"
              : ["png", "jpg", "jpeg", "svg", "webp", "gif"].includes(ext)
                ? "image"
                : ["mp4", "webm", "mov", "m4v", "ogv"].includes(ext)
                  ? "video"
                  : ext === "outline"
                    ? "outline"
                    : "note";
          const bodyPreview =
            resolved && resolved.extension === "md"
              ? vault.read(resolved).replace(/^---[\s\S]*?---\n?/, "").replace(/[#>*_`]/g, "").trim().slice(0, 140)
              : `${resolved?.path ?? target} 연결 자료`;
          discovered.set(key, {
            id: `auto-link-${key}`,
            kind,
            title: resolved ? (resolved.extension === "md" ? resolved.basename : resolved.name) : target,
            insertText: raw,
            meta: resolved?.path ?? "볼트 링크",
            excerpt: bodyPreview || "볼트에 연결된 문서입니다.",
            path: resolved?.path,
            selectedForAi: false,
            positions: [m.index],
            lines: [line],
            matchText: raw,
            ephemeral: true,
          });
        }
      }

      for (const item of discovered.values()) {
        const passes =
          !q ||
          item.title.toLowerCase().includes(q) ||
          item.meta.toLowerCase().includes(q) ||
          item.excerpt.toLowerCase().includes(q);
        if (passes) pushToBucket(item);
      }
    }

    return {
      sourceItems: sources,
      highlightItems: highlights,
      allEnriched: [...sources, ...highlights],
    };
  }, [storedItems, activeMdText, path, query]);

  // Active item driven by editor cursor line OR clicked citation (본문 → Library)
  const cursorItemId = useStore(ui, ({ cursorLine }) => allEnriched.find((it) => it.lines.includes(cursorLine))?.id ?? null);
  const activeCrossId = useMemo(() => {
    if (cursorItemId) return cursorItemId;
    if (clickedMatchKey) {
      const byClick = allEnriched.find((it) => it.matchText.toLowerCase() === clickedMatchKey);
      if (byClick) return byClick.id;
    }
    return null;
  }, [allEnriched, cursorItemId, clickedMatchKey]);

  const selectedAiItems = useMemo(
    () => storedItems.filter((it) => it.selectedForAi),
    [storedItems],
  );

  const setEditorCrossHighlight = (needle: string | null) => {
    const view = activeEditor.api?.getEditorView();
    if (view) view.dispatch({ effects: setLibraryHighlight.of(needle) });
  };

  const jumpToOccurrence = (item: EnrichedLibItem) => {
    const view = activeEditor.api?.getEditorView();
    if (!view || item.positions.length === 0) return;
    const prevIdx = jumpCursorRef.current.get(item.id) ?? -1;
    const nextIdx = (prevIdx + 1) % item.positions.length;
    jumpCursorRef.current.set(item.id, nextIdx);
    const pos = item.positions[nextIdx];
    const end = Math.min(view.state.doc.length, pos + item.matchText.length);
    view.dispatch({
      selection: { anchor: pos, head: end },
      effects: setLibraryHighlight.of(item.matchText),
      scrollIntoView: true,
    });
    setClickedMatchKey(item.matchText.toLowerCase());
    if (item.positions.length > 1) {
      notice(`"${item.title}" 본문 위치 (${nextIdx + 1}/${item.positions.length})`);
    }
  };

  const insertAtCursor = (item: DocLibraryItem) => {
    if (activeFile && activeFile.extension === "outline") {
      const { project } = readOutlineText(vault.read(activeFile), activeFile.basename);
      if (project) {
        const now = Date.now();
        const newNode: OutlineNode = {
          id: generateNodeId(),
          text: item.kind === "web" || item.kind === "citation" ? item.insertText : item.title,
          ...(item.path ? { file: { target: item.path } } : {}),
          children: [],
          createdAt: now,
          updatedAt: now,
        };
        vault.modify(
          activeFile,
          writeOutlineText(
            { ...project, rootNodes: [...project.rootNodes, newNode], updatedAt: now },
            activeFile.basename,
          ),
        );
        notice(`"${item.title}"을(를) 아웃라인에 추가했습니다`);
        return;
      }
    }
    const view = activeEditor.api?.getEditorView();
    if (!view) {
      notice("열려 있는 마크다운 편집기가 없습니다");
      return;
    }
    const sel = view.state.selection.main;
    const snippet = item.kind === "citation" ? ` ${item.insertText}` : item.insertText;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: snippet },
      selection: { anchor: sel.from + snippet.length },
      scrollIntoView: true,
    });
    view.focus();
    notice(`"${item.title}"을(를) 본문에 삽입했습니다`);
  };

  const openItemSource = (item: EnrichedLibItem) => {
    if (item.url) {
      openWebBeside(item.url, item.title);
      return;
    }
    if (item.path && (item.kind === "pdf" || /\.pdf$/i.test(item.path))) {
      openPdfSource(item.path, item.page);
      return;
    }
    if (item.path) {
      openFileBeside(item.path);
      return;
    }
    if (item.citationId) {
      openSourceReader(toCitationItem(item));
      return;
    }
    if (item.positions.length > 0) {
      jumpToOccurrence(item);
      return;
    }
    notice(item.excerpt ? `"${item.excerpt.slice(0, 72)}…"` : `"${item.title}"`);
  };

  const addVaultFileToLibrary = (filePath: string) => {
    const f = vault.getFileByPath(filePath);
    if (!f) return;
    const ext = f.extension.toLowerCase();
    const isImg = ["png", "jpg", "jpeg", "svg", "webp", "gif"].includes(ext);
    const isVid = ["mp4", "webm", "mov", "ogv", "m4v"].includes(ext);
    const kind: DocLibraryKind =
      ext === "pdf" ? "pdf" : isImg ? "image" : isVid ? "video" : ext === "outline" ? "outline" : "note";
    const excerpt =
      ext === "md"
        ? vault.read(f).replace(/^---[\s\S]*?---\n?/, "").replace(/[#>*_`]/g, "").trim().slice(0, 140) ||
          "볼트 노트 자료입니다."
        : `${f.path} 볼트 자료입니다.`;
    addDocLibraryItem(path, {
      kind,
      title: ext === "md" ? f.basename : f.name,
      insertText: isImg || isVid ? `![[${f.name}]]` : `[[${ext === "md" ? f.basename : f.name}]]`,
      meta: `볼트 ${ext.toUpperCase()} · ${f.path}`,
      excerpt,
      path: f.path,
      selectedForAi: true,
    });
    notice(`"${f.name}"을(를) 이 문서 라이브러리에 추가했습니다`);
  };

  const handleDrop = (e: React.DragEvent) => {
    setDropActive(false);
    const dt = e.dataTransfer;
    let paths: string[] = [];
    const raw = dt.getData(DRAG_MIME);
    if (raw) {
      try {
        paths = JSON.parse(raw) as string[];
      } catch {
        paths = [];
      }
    } else if (dragManager.draggable) {
      const d = dragManager.draggable;
      if (d.type === "file") paths = [d.path];
      else if (d.type === "files") paths = d.paths;
    }
    if (paths.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    for (const p of paths) addVaultFileToLibrary(p);
  };

  const vaultPickerFiles = useMemo(() => {
    const q = vaultPickQuery.trim().toLowerCase();
    const existingPaths = new Set(storedItems.map((i) => i.path).filter(Boolean));
    return vault
      .getFiles()
      .filter((f) => f.path !== path && !existingPaths.has(f.path))
      .filter((f) => !q || f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q))
      .slice(0, 12);
  }, [path, storedItems, vaultPickQuery]);

  const renderItem = (item: EnrichedLibItem) => {
    const isCrossActive = activeCrossId === item.id;
    const isMenuOpen = menuOpenId === item.id;
    return (
      <div
        key={item.id}
        className={cx(
          "dl-card",
          isCrossActive && "is-cross-active",
          isMenuOpen && "is-menu-open",
        )}
        onMouseEnter={() => {
          if (item.positions.length > 0) setEditorCrossHighlight(item.matchText);
        }}
        onMouseLeave={() => {
          if (item.positions.length > 0) setEditorCrossHighlight(null);
        }}
      >
        <div
          className="dl-card-row"
          title={item.excerpt ? `${item.title}\n${item.excerpt}` : item.title}
          onClick={() => openItemSource(item)}
        >
          {!item.ephemeral && (
            <input
              type="checkbox"
              className="dl-checkbox"
              checked={item.selectedForAi}
              title={item.selectedForAi ? "RAG 근거 활성 (클릭해 제외)" : "RAG 근거 비활성 (클릭해 포함)"}
              onClick={(e) => e.stopPropagation()}
              onChange={() => toggleDocLibraryAiSelect(path, item.id)}
            />
          )}
          <KindIcon kind={item.kind} />
          <span className="dl-card-title">{item.title}</span>

          <span className="dl-row-meta-slot">
            {item.positions.length > 0 ? (
              <span className="gb-lib-use-count" title={`본문 ${item.positions.length}곳에서 사용됨`}>
                {item.positions.length}
              </span>
            ) : item.kind === "highlight" && item.origin ? (
              <span className="dl-origin-pill">{ORIGIN_LABEL[item.origin]}</span>
            ) : null}
          </span>

          <div className="dl-row-hover-acts" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="dl-row-ico-btn"
              title="본문 커서 위치에 삽입"
              onClick={() => insertAtCursor(item)}
            >
              <Plus size={12} />
            </button>
            <div className="dl-more-wrap">
              <button
                type="button"
                className={cx("dl-row-ico-btn", isMenuOpen && "is-active")}
                title="더보기"
                onClick={() => setMenuOpenId((cur) => (cur === item.id ? null : item.id))}
              >
                <MoreHorizontal size={12} />
              </button>
              {isMenuOpen && (
                <div className="dl-more-pop">
                  <button
                    type="button"
                    className="dl-more-opt"
                    onClick={() => {
                      setMenuOpenId(null);
                      openItemSource(item);
                    }}
                  >
                    <ExternalLink size={12} />
                    <span>원본 열기</span>
                  </button>
                  {item.positions.length > 0 && (
                    <button
                      type="button"
                      className="dl-more-opt"
                      onClick={() => {
                        setMenuOpenId(null);
                        jumpToOccurrence(item);
                      }}
                    >
                      <Navigation size={12} />
                      <span>본문 위치 이동</span>
                    </button>
                  )}
                  {!item.ephemeral && (
                    <button
                      type="button"
                      className="dl-more-opt is-danger"
                      onClick={() => {
                        setMenuOpenId(null);
                        removeDocLibraryItem(path, item.id);
                      }}
                    >
                      <Trash2 size={12} />
                      <span>라이브러리에서 제거</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={cx("dl-root", dropActive && "is-drop-active")}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_MIME) || dragManager.draggable) {
          e.preventDefault();
          setDropActive(true);
        }
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={handleDrop}
      onMouseLeave={() => setEditorCrossHighlight(null)}
    >
      {/* Hidden local file uploader (PDF, 이미지, 동영상, 문서 등 전문 업로드) */}
      <input
        ref={localFileInputRef}
        type="file"
        multiple
        style={{ display: "none" }}
        onChange={async (e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = "";
          if (files.length === 0) return;
          try {
            const created = await importAttachments(vault, files, {
              sourcePath: path,
              attachmentFolderPath: settings.get().attachmentFolderPath,
            });
            for (const f of created) addVaultFileToLibrary(f.path);
            notice(`로컬 파일 ${created.length}건을 라이브러리에 추가했습니다`);
          } catch {
            /* ignore */
          }
        }}
      />

      {/* Live RAG status & bulk toggle row (`+` add button now lives in the unified top sub-header) */}
      {storedItems.length > 0 && (
        <div className="dl-top-actions is-rag-only">
          <button
            type="button"
            className="nlm-src-all-btn"
            title={
              selectedAiItems.length === storedItems.length
                ? "모든 소스를 RAG 근거에서 해제"
                : "모든 소스를 RAG 근거에 포함"
            }
            onClick={() =>
              setAllDocLibraryAiSelect(path, selectedAiItems.length < storedItems.length)
            }
          >
            <span className="nlm-src-all-cnt">
              RAG {selectedAiItems.length}/{storedItems.length}
            </span>
            <span className="nlm-src-all-dot">·</span>
            <span>
              {selectedAiItems.length === storedItems.length ? "모두 해제" : "모두 선택"}
            </span>
          </button>
        </div>
      )}

      {/* Inline Add Drawer (Vault file / Local upload / Web URL / Highlight clip) */}
      {addMode === "menu" && (
        <div className="dl-add-box">
          <button type="button" className="dl-add-option" onClick={() => setAddMode("vault")}>
            <FileText size={12} />
            <span>볼트에서 파일 가져오기</span>
          </button>
          <button
            type="button"
            className="dl-add-option"
            onClick={() => {
              setAddMode(null);
              localFileInputRef.current?.click();
            }}
          >
            <Upload size={12} />
            <span>로컬 파일 업로드 (PDF · 이미지 · 영상 · 문서)</span>
          </button>
          <button type="button" className="dl-add-option" onClick={() => setAddMode("url")}>
            <Globe size={12} />
            <span>웹 링크 · 원문 스크랩</span>
          </button>
          <button type="button" className="dl-add-option" onClick={() => setAddMode("highlight")}>
            <Highlighter size={12} />
            <span>하이라이트 · 발췌 직접 추가</span>
          </button>
        </div>
      )}

      {addMode === "vault" && (
        <div className="dl-add-box">
          <div className="dl-add-box-head">
            <span>볼트에서 선택</span>
            <button type="button" onClick={() => setAddMode(null)}>
              <X size={12} />
            </button>
          </div>
          <input
            type="text"
            className="dl-mini-input"
            placeholder="파일 검색..."
            autoFocus
            value={vaultPickQuery}
            onChange={(e) => setVaultPickQuery(e.target.value)}
          />
          <div className="dl-vault-pick-list">
            {vaultPickerFiles.map((f) => (
              <button
                key={f.path}
                type="button"
                className="dl-add-option"
                onClick={() => {
                  addVaultFileToLibrary(f.path);
                  setAddMode(null);
                  setVaultPickQuery("");
                }}
              >
                <FileText size={12} />
                <span className="dl-pick-name">{f.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {addMode === "url" && (
        <div className="dl-add-box">
          <div className="dl-add-box-head">
            <span>웹 링크 추가</span>
            <button type="button" onClick={() => setAddMode(null)}>
              <X size={12} />
            </button>
          </div>
          <input
            type="text"
            className="dl-mini-input"
            placeholder="제목 (예: Met Museum Essay)"
            autoFocus
            value={urlTitle}
            onChange={(e) => setUrlTitle(e.target.value)}
          />
          <input
            type="text"
            className="dl-mini-input"
            placeholder="https://..."
            value={urlHref}
            onChange={(e) => setUrlHref(e.target.value)}
          />
          <textarea
            rows={2}
            className="dl-mini-input"
            placeholder="핵심 발췌 메모 (선택)"
            value={urlExcerpt}
            onChange={(e) => setUrlExcerpt(e.target.value)}
          />
          <button
            type="button"
            className="dl-action-btn is-primary"
            disabled={!urlTitle.trim()}
            onClick={() => {
              if (!urlTitle.trim()) return;
              const href = urlHref.trim() || "https://example.com";
              addDocLibraryItem(path, {
                kind: "web",
                title: urlTitle.trim(),
                insertText: `[${urlTitle.trim()}](${href})`,
                meta: href.replace(/^https?:\/\//, "").split("/")[0] || "웹 리서치",
                excerpt: urlExcerpt.trim() || "웹 리서치 참고 링크입니다.",
                url: href,
                selectedForAi: true,
              });
              setUrlTitle("");
              setUrlHref("");
              setUrlExcerpt("");
              setAddMode(null);
              notice("웹 자료를 이 문서 라이브러리에 추가했습니다");
            }}
          >
            추가
          </button>
        </div>
      )}

      {addMode === "highlight" && (
        <div className="dl-add-box">
          <div className="dl-add-box-head">
            <span>하이라이트 · 발췌 추가</span>
            <button type="button" onClick={() => setAddMode(null)}>
              <X size={12} />
            </button>
          </div>
          <textarea
            rows={3}
            className="dl-mini-input"
            placeholder="밑줄 친 문장이나 핵심 발췌 내용을 붙여넣으세요..."
            autoFocus
            value={hlText}
            onChange={(e) => setHlText(e.target.value)}
          />
          <input
            type="text"
            className="dl-mini-input"
            placeholder="출처 (예: 파리 가이드.pdf p.2, 인터뷰 메모)"
            value={hlSourceRef}
            onChange={(e) => setHlSourceRef(e.target.value)}
          />
          <button
            type="button"
            className="dl-action-btn is-primary"
            disabled={!hlText.trim()}
            onClick={() => {
              const snippet = hlText.trim();
              if (!snippet) return;
              const src = hlSourceRef.trim() || "직접 발췌";
              const shortTitle = snippet.length > 42 ? `${snippet.slice(0, 40)}…` : snippet;
              addDocLibraryItem(path, {
                kind: "highlight",
                origin: "user",
                title: shortTitle,
                insertText: `> ${snippet}${hlSourceRef.trim() ? ` (${hlSourceRef.trim()})` : ""}`,
                meta: `내 밑줄 · ${src}`,
                sourceRef: src,
                excerpt: snippet,
                selectedForAi: true,
              });
              setHlText("");
              setHlSourceRef("");
              setAddMode(null);
              notice("하이라이트를 라이브러리에 저장했습니다");
            }}
          >
            저장
          </button>
        </div>
      )}

      {/* Scrollable 2-section NotebookLM Source Vault (원본 소스 / 하이라이트 · 발췌) */}
      <div className="dl-scroll">
        <div className="gb-lib-section-head">
          <span>원본 소스</span>
          <span className="gb-lib-section-count">{sourceItems.length}</span>
        </div>
        {sourceItems.length === 0 ? (
          <div className="gb-lib-empty">PDF · 이미지 · 영상 · 웹 링크를 끌어오거나 + 자료 추가를 눌러보세요</div>
        ) : (
          <div className="dl-list">{sourceItems.map((it) => renderItem(it))}</div>
        )}

        <div className="gb-lib-section-head mod-archive">
          <span>하이라이트 · 발췌</span>
          <span className="gb-lib-section-count">{highlightItems.length}</span>
        </div>
        {highlightItems.length === 0 ? (
          <div className="gb-lib-empty">밑줄 친 발췌 · AI 대화 조각 · 코멘트 근거가 여기에 모입니다</div>
        ) : (
          <div className="dl-list">{highlightItems.map((it) => renderItem(it))}</div>
        )}
      </div>
    </div>
  );
}
