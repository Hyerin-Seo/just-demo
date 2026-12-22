import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  ListTree,
  MessageSquarePlus,
  Navigation,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { setLibraryHighlight } from "@just-demo/editor";
import { DRAG_MIME, cx, dragManager, notice } from "@just-demo/ui";
import { activeEditor, openExternalUrl, openFile, useStore, vault } from "../app/store";
import { DUMMY_CITATIONS } from "./dummy-data";
import { CitationCardView } from "./CitationCardView";
import { addChatContextChip, openCitationPopover } from "./store";
import type { CitationItem } from "./types";
import {
  addDocLibraryItem,
  docLibraryStore,
  removeDocLibraryItem,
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
  if (kind === "citation") return <BookOpen size={13} className="gb-library-icon" />;
  if (kind === "web") return <Globe size={13} className="gb-library-icon" />;
  if (kind === "image") return <ImageIcon size={13} className="gb-library-icon" />;
  if (kind === "outline") return <ListTree size={13} className="gb-library-icon" />;
  return <FileText size={13} className="gb-library-icon" />;
}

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

export function DocLibraryTab({
  path,
  query,
  cursorLine,
}: {
  path: string;
  query: string;
  cursorLine: number;
}) {
  const libState = useStore(docLibraryStore);
  const storedItems = libState.byDoc[path] ?? [];

  const activeFile = path ? vault.getFileByPath(path) : null;
  const activeMdText = activeFile && activeFile.extension === "md" ? vault.read(activeFile) : "";

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [clickedMatchKey, setClickedMatchKey] = useState<string | null>(null);
  const [addMode, setAddMode] = useState<null | "menu" | "vault" | "url">(null);
  const [vaultPickQuery, setVaultPickQuery] = useState("");
  const [urlTitle, setUrlTitle] = useState("");
  const [urlHref, setUrlHref] = useState("");
  const [urlExcerpt, setUrlExcerpt] = useState("");
  const [dropActive, setDropActive] = useState(false);
  const [hoverPreview, setHoverPreview] = useState<{
    citation: CitationItem;
    top: number;
    left: number;
  } | null>(null);
  const hoverCloseTimer = useRef<number | null>(null);

  const cancelHoverClose = () => {
    if (hoverCloseTimer.current !== null) {
      window.clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
  };

  const scheduleHoverClose = () => {
    cancelHoverClose();
    hoverCloseTimer.current = window.setTimeout(() => {
      setHoverPreview(null);
      hoverCloseTimer.current = null;
    }, 160);
  };

  useEffect(() => () => cancelHoverClose(), []);

  const toCitationItem = (item: EnrichedLibItem): CitationItem => {
    if (item.citationId && DUMMY_CITATIONS[item.citationId]) {
      const base = DUMMY_CITATIONS[item.citationId];
      return {
        ...base,
        vaultPath: item.path ?? base.vaultPath,
        previewKind: item.kind === "pdf" ? "pdf" : item.kind === "image" ? "image" : base.previewKind,
      };
    }
    const yearMatch = /\b(19|20)\d{2}\b/.exec(item.meta) ?? /\b(19|20)\d{2}\b/.exec(item.title);
    const year = yearMatch ? Number(yearMatch[0]) : 2026;
    const isImg = item.kind === "image" || /\.(png|jpe?g|gif|webp|svg)$/i.test(item.path ?? item.title);
    const isPdf = item.kind === "pdf" || /\.pdf$/i.test(item.path ?? item.title);
    const kindType: CitationItem["type"] =
      isPdf ? "논문" : item.kind === "citation" ? "논문" : "볼트 자료";
    return {
      id: item.citationId ?? item.id,
      inlineLabel: item.insertText,
      narrativeLabel: item.title,
      title: item.title,
      authors: item.meta.split("·")[0]?.trim() || "볼트 문서",
      venue: item.meta,
      year,
      type: kindType,
      openAccess: true,
      abstract: item.excerpt || `${item.title} — 볼트 라이브러리 자료입니다.`,
      vaultPath: item.path,
      previewKind: isImg ? "image" : isPdf ? "pdf" : undefined,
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

  // Partition stored items + any live citations/wikilinks found in `.md` into Used vs Collected
  const { usedItems, collectedItems } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const used: EnrichedLibItem[] = [];
    const collected: EnrichedLibItem[] = [];
    const matchedNeedles = new Set<string>();

    for (const item of storedItems) {
      // Try exact insertText first, then fallback to title (e.g. basename inside [[...]])
      let occ = findOccurrences(activeMdText, item.insertText);
      let matchText = item.insertText;
      if (occ.positions.length === 0 && item.kind !== "citation") {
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
        item.excerpt.toLowerCase().includes(q);

      if (!item.isCandidate && occ.positions.length > 0) {
        matchedNeedles.add(matchText.toLowerCase());
        if (passesQuery) used.push(enriched);
      } else if (passesQuery) {
        collected.push(enriched);
      }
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
        if (matchedNeedles.has(raw.toLowerCase()) || matchedNeedles.has(target.toLowerCase())) continue;
        const resolved = vault.resolveLink(target, path);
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
        if (passes) used.push(item);
      }
    }

    return { usedItems: used, collectedItems: collected };
  }, [storedItems, activeMdText, path, query]);

  // Active item driven by editor cursor line OR clicked citation (본문 → Library)
  const activeCrossId = useMemo(() => {
    const byLine = usedItems.find((it) => it.lines.includes(cursorLine));
    if (byLine) return byLine.id;
    if (clickedMatchKey) {
      const byClick = usedItems.find((it) => it.matchText.toLowerCase() === clickedMatchKey);
      if (byClick) return byClick.id;
    }
    return null;
  }, [usedItems, cursorLine, clickedMatchKey]);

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

  const sendToAiChat = (items: DocLibraryItem[]) => {
    for (const item of items) {
      addChatContextChip({
        kind: item.kind === "pdf" ? "pdf" : item.kind === "citation" || item.kind === "web" ? "quote" : "vault-file",
        label: item.title,
        path: item.path,
        detail: `${item.title}\n${item.excerpt}`,
      });
    }
    notice(`자료 ${items.length}개를 AI 채팅 입력창에 첨부했습니다`);
  };

  const addVaultFileToLibrary = (filePath: string) => {
    const f = vault.getFileByPath(filePath);
    if (!f) return;
    const ext = f.extension.toLowerCase();
    const isImg = ["png", "jpg", "jpeg", "svg", "webp", "gif"].includes(ext);
    const kind: DocLibraryKind =
      ext === "pdf" ? "pdf" : isImg ? "image" : ext === "outline" ? "outline" : "note";
    const excerpt =
      ext === "md"
        ? vault.read(f).replace(/^---[\s\S]*?---\n?/, "").replace(/[#>*_`]/g, "").trim().slice(0, 140) ||
          "볼트 노트 자료입니다."
        : `${f.path} 볼트 자료입니다.`;
    addDocLibraryItem(path, {
      kind,
      title: ext === "md" ? f.basename : f.name,
      insertText: isImg ? `![[${f.name}]]` : `[[${ext === "md" ? f.basename : f.name}]]`,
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

  const renderItem = (item: EnrichedLibItem, section: "used" | "collected") => {
    const isExpanded = expandedId === item.id;
    const isCrossActive = activeCrossId === item.id;
    return (
      <div
        key={item.id}
        className={cx(
          "dl-card",
          isExpanded && "is-expanded",
          isCrossActive && "is-cross-active",
        )}
        onMouseEnter={(e) => {
          if (section === "used") setEditorCrossHighlight(item.matchText);
          cancelHoverClose();
          const rect = e.currentTarget.getBoundingClientRect();
          setHoverPreview({
            citation: toCitationItem(item),
            top: Math.min(window.innerHeight - 360, Math.max(56, rect.top - 16)),
            left: Math.min(window.innerWidth - 400, rect.right + 10),
          });
        }}
        onMouseLeave={() => {
          if (section === "used") setEditorCrossHighlight(null);
          scheduleHoverClose();
        }}
      >
        <div
          className="dl-card-row"
          onClick={() => {
            setExpandedId((prev) => (prev === item.id ? null : item.id));
            if (section === "used") jumpToOccurrence(item);
          }}
        >
          {!item.ephemeral && (
            <input
              type="checkbox"
              className="dl-checkbox"
              checked={item.selectedForAi}
              title="AI 컨텍스트에 포함"
              onClick={(e) => e.stopPropagation()}
              onChange={() => toggleDocLibraryAiSelect(path, item.id)}
            />
          )}
          <KindIcon kind={item.kind} />
          <span className="dl-card-title" title={item.title}>
            {item.title}
          </span>
          {section === "used" ? (
            <span className="gb-lib-use-count" title={`본문 ${item.positions.length}곳에서 사용됨`}>
              {item.positions.length}
            </span>
          ) : (
            <button
              type="button"
              className="gb-lib-insert-btn is-always-hover"
              title="본문 커서 위치에 삽입"
              onClick={(e) => {
                e.stopPropagation();
                insertAtCursor(item);
              }}
            >
              <Plus size={12} />
            </button>
          )}
        </div>

        {isExpanded && (
          <div className="dl-card-detail">
            <div className="dl-card-meta">{item.meta}</div>
            <div className="dl-card-excerpt">{item.excerpt}</div>
            <div className="dl-card-actions">
              {section === "used" ? (
                <button
                  type="button"
                  className="dl-action-btn"
                  onClick={() => jumpToOccurrence(item)}
                >
                  <Navigation size={11} />
                  <span>{item.positions.length > 1 ? "다음 위치" : "본문 이동"}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="dl-action-btn is-primary"
                  onClick={() => insertAtCursor(item)}
                >
                  <Plus size={11} />
                  <span>본문에 삽입</span>
                </button>
              )}
              <button
                type="button"
                className="dl-action-btn"
                onClick={() => sendToAiChat([item])}
              >
                <MessageSquarePlus size={11} />
                <span>AI 첨부</span>
              </button>
              {(item.path || item.citationId || item.url) && (
                <button
                  type="button"
                  className="dl-action-btn"
                  title="원본 / 상세 보기"
                  onClick={(e) => {
                    if (item.path) openFile(item.path, "tab");
                    else if (item.url) openExternalUrl(item.url, item.title);
                    else if (item.citationId && DUMMY_CITATIONS[item.citationId]) {
                      const r = e.currentTarget.getBoundingClientRect();
                      openCitationPopover(DUMMY_CITATIONS[item.citationId], { top: r.top - 120, left: r.right + 12 });
                    }
                  }}
                >
                  <ExternalLink size={11} />
                </button>
              )}
              {!item.ephemeral && (
                <button
                  type="button"
                  className="dl-action-btn is-danger"
                  title="이 문서 라이브러리에서 제거"
                  onClick={() => removeDocLibraryItem(path, item.id)}
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          </div>
        )}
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
      {/* Top action bar: + 자료 추가 & AI context sync */}
      <div className="dl-top-actions">
        <button
          type="button"
          className="dl-add-btn"
          onClick={() => setAddMode((m) => (m ? null : "menu"))}
        >
          <Plus size={12} />
          <span>자료 추가</span>
        </button>

        {selectedAiItems.length > 0 && (
          <button
            type="button"
            className="dl-ai-sync-btn"
            title="체크된 자료들을 AI 채팅 입력창에 한 번에 첨부"
            onClick={() => sendToAiChat(selectedAiItems)}
          >
            <Sparkles size={11} />
            <span>AI에 {selectedAiItems.length}개 넘기기</span>
          </button>
        )}
      </div>

      {/* Inline Add Drawer (Vault picker or URL) */}
      {addMode === "menu" && (
        <div className="dl-add-box">
          <button type="button" className="dl-add-option" onClick={() => setAddMode("vault")}>
            <FileText size={12} />
            <span>볼트에서 자료 가져오기</span>
          </button>
          <button type="button" className="dl-add-option" onClick={() => setAddMode("url")}>
            <Globe size={12} />
            <span>웹 리서치 URL 추가</span>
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

      {/* Scrollable 2-section Document Library */}
      <div className="dl-scroll">
        <div className="gb-lib-section-head">
          <span>이 문서에 쓰임</span>
          <span className="gb-lib-section-count">{usedItems.length}</span>
        </div>
        {usedItems.length === 0 ? (
          <div className="gb-lib-empty">아직 본문에 인용·연결된 자료가 없습니다</div>
        ) : (
          <div className="dl-list">{usedItems.map((it) => renderItem(it, "used"))}</div>
        )}

        <div className="gb-lib-section-head mod-archive">
          <span>수집함 · 후보</span>
          <span className="gb-lib-section-count">{collectedItems.length}</span>
        </div>
        {collectedItems.length === 0 ? (
          <div className="gb-lib-empty">좌측 파일 탐색기에서 자료를 끌어오거나 + 자료 추가를 눌러보세요</div>
        ) : (
          <div className="dl-list">{collectedItems.map((it) => renderItem(it, "collected"))}</div>
        )}
      </div>

      {/* Jenni-style floating Citation Preview Card on Library row hover */}
      {hoverPreview && (
        <div
          className="jn-lib-hover-card"
          style={{ top: hoverPreview.top, left: hoverPreview.left }}
          onMouseEnter={cancelHoverClose}
          onMouseLeave={scheduleHoverClose}
        >
          <CitationCardView
            key={hoverPreview.citation.id}
            item={hoverPreview.citation}
            variant="list"
            onAfterInsert={() => setHoverPreview(null)}
          />
        </div>
      )}
    </div>
  );
}
