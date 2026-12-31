import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  Diamond,
  Film,
  Image as ImageIcon,
  Layers,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import type { OutlineNode } from "@vibe/outliner/core";
import { cx, notice } from "@just-demo/ui";
import { activeEditor, layout, openFile, useStore, vault } from "../app/store";
import { readOutlineText, writeOutlineText } from "../outline/outline-document";
import {
  bumpTemplateUsage,
  deleteComponentTemplate,
  getDefaultPropValues,
  instantiateTemplateMarkdown,
  instantiateTemplateNodes,
  templateStore,
  type ComponentTemplateItem,
} from "./template-store";
import "./arena-inbox.css";

const KV_RE = /^([^:：]{1,20})\s*[:：]\s*(.+)$/;

function renderPreviewSlotBadge(text: string) {
  const t = text.trim();
  if (t === "[이미지 삽입]") {
    return (
      <span className="tpl-media-slot">
        <ImageIcon size={10} />
        <span>이미지 삽입</span>
      </span>
    );
  }
  if (t === "[영상 삽입]") {
    return (
      <span className="tpl-media-slot">
        <Film size={10} />
        <span>영상 삽입</span>
      </span>
    );
  }
  if (/^\[.+\]$/.test(t)) {
    return <span className="tpl-media-slot">{t.slice(1, -1)}</span>;
  }
  return null;
}

function TemplateMiniPreview({
  nodes,
  compact = false,
}: {
  nodes: OutlineNode[];
  compact?: boolean;
}) {
  const first = nodes[0];
  if (!first) return <div className="tpl-preview-empty">빈 템플릿</div>;

  // If root is Table View (Dataview), render a clean miniature table preview
  if (first.viewMode === "table" && first.children.length > 0) {
    const colOrder: string[] = [];
    const seen = new Set<string>();
    const rows = first.children.slice(0, compact ? 2 : 4).map((r) => {
      const kvMap = new Map<string, string>();
      for (const c of r.children) {
        const m = KV_RE.exec(c.text.trim());
        if (m) {
          const k = m[1].trim();
          if (!seen.has(k)) {
            seen.add(k);
            colOrder.push(k);
          }
          kvMap.set(k, m[2].trim());
        }
      }
      return { title: r.text, kvMap, fallback: r.children[0]?.text ?? "" };
    });
    const cols = colOrder.length > 0 ? colOrder.slice(0, compact ? 2 : 3) : ["내용"];

    return (
      <div className={cx("tpl-mini-table-wrap", compact && "is-compact")}>
        <div className="tpl-mini-table-head">
          <Table2 size={10} />
          <span>{first.text}</span>
        </div>
        <table className="tpl-mini-table">
          <thead>
            <tr>
              <th>항목</th>
              {cols.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => (
              <tr key={idx}>
                <td className="is-strong">{r.title}</td>
                {cols.map((c) => (
                  <td key={c}>{colOrder.length > 0 ? r.kvMap.get(c) ?? "—" : r.fallback || "—"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className={cx("tpl-mini-tree", compact && "is-compact")}>
      {nodes.slice(0, compact ? 1 : 3).map((root) => (
        <div key={root.id} className="tpl-mini-root">
          <div className="tpl-mini-root-title">
            <span className="tpl-mini-bullet is-root" />
            <span>{root.text}</span>
          </div>
          {root.note && <div className="tpl-mini-note">{root.note}</div>}
          {root.children.length > 0 && (
            <div className="tpl-mini-children">
              {root.children.slice(0, compact ? 3 : 6).map((ch) => {
                const slotBadge = renderPreviewSlotBadge(ch.text);
                return (
                  <div key={ch.id} className="tpl-mini-child">
                    <div className="tpl-mini-child-line">
                      <span className="tpl-mini-bullet" />
                      {slotBadge ?? <span>{ch.text}</span>}
                    </div>
                    {ch.children.length > 0 && (
                      <div className="tpl-mini-grandchildren">
                        {ch.children.slice(0, compact ? 1 : 2).map((gc) => {
                          const gcSlot = renderPreviewSlotBadge(gc.text);
                          return (
                            <div key={gc.id} className="tpl-mini-child-line is-sub">
                              {gcSlot ?? <span>{gc.text}</span>}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function TemplateLibraryPanel() {
  const state = useStore(templateStore);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"all" | "extracted" | "builtin">("all");
  const [propValues, setPropValues] = useState<Record<string, string | boolean>>({});

  const activeTemplate = useMemo(
    () => state.items.find((x) => x.id === state.activeDetailId) ?? null,
    [state.items, state.activeDetailId],
  );

  // Sync state inspector values whenever a different template is opened
  useEffect(() => {
    if (activeTemplate) {
      setPropValues(getDefaultPropValues(activeTemplate));
    }
  }, [activeTemplate?.id]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.items.filter((item) => {
      if (category === "extracted" && item.category !== "발췌된 컴포넌트") return false;
      if (category === "builtin" && item.category === "발췌된 컴포넌트") return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.originTitle?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [state.items, query, category]);

  const handleInsertTemplate = (tpl: ComponentTemplateItem, values: Record<string, string | boolean>) => {
    const activeTab = layout.getActiveTab();
    const activePath = activeTab?.view.path;
    const activeFile = activePath ? vault.getFileByPath(activePath) : null;

    if (activeFile && activeFile.extension === "outline") {
      const { project } = readOutlineText(vault.read(activeFile), activeFile.basename);
      if (project) {
        const instantiated = instantiateTemplateNodes(tpl, values);
        const nextText = writeOutlineText(
          {
            ...project,
            rootNodes: [...project.rootNodes, ...instantiated],
            updatedAt: Date.now(),
          },
          activeFile.basename,
        );
        vault.modify(activeFile, nextText);
        bumpTemplateUsage(tpl.id);
        notice(`"${activeFile.basename}" 아웃라인에 "${tpl.title}" 템플릿을 삽입했습니다.`);
        return;
      }
    }

    const mdView = activeEditor.api?.getEditorView();
    if (mdView) {
      const md = instantiateTemplateMarkdown(tpl, values);
      const pos = mdView.state.selection.main.to;
      const prefix = pos > 0 && mdView.state.sliceDoc(pos - 1, pos) !== "\n" ? "\n\n" : "\n";
      const insertFrom = pos + prefix.length;
      const insertTo = insertFrom + md.length;
      mdView.dispatch({
        changes: { from: pos, to: pos, insert: prefix + md },
        selection: { anchor: insertFrom, head: insertTo },
        scrollIntoView: true,
        userEvent: "input.paste",
      });
      mdView.focus();
      bumpTemplateUsage(tpl.id);
      notice(`현재 문서에 "${tpl.title}" 템플릿을 삽입했습니다.`);
      return;
    }

    const md = instantiateTemplateMarkdown(tpl, values);
    navigator.clipboard?.writeText(md).catch(() => {});
    bumpTemplateUsage(tpl.id);
    notice(`열린 문서가 없어 "${tpl.title}" 템플릿을 클립보드에 복사했습니다.`);
  };

  const livePreviewNodes = useMemo(() => {
    if (!activeTemplate) return [];
    return instantiateTemplateNodes(activeTemplate, propValues);
  }, [activeTemplate, propValues]);

  return (
    <aside className="rw-notebook fb-hub is-global tpl-sidebar" aria-label="재사용 컴포넌트 템플릿">
      {/* Header */}
      <div className="fb-min-head">
        <div className="fb-min-title-wrap">
          <span className="fb-min-title">템플릿</span>
          <span className="fb-min-count">{state.items.length}</span>
        </div>
      </div>

      {/* Search + Category filter */}
      <div className="fb-min-controls">
        <div className="fb-min-search">
          <Search size={12} />
          <input
            type="text"
            placeholder="템플릿·원본 출처 검색..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" onClick={() => setQuery("")}>
              <X size={11} />
            </button>
          )}
        </div>

        <div className="tpl-cat-row">
          {(
            [
              ["all", "전체"],
              ["extracted", "내 컴포넌트"],
              ["builtin", "기본 블록"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={cx("arena-suggest-chip", category === id && "is-on")}
              onClick={() => setCategory(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 2-Column Visual Template Grid */}
      <div className="rw-nb-list is-grid is-arena-grid">
        <div className="arena-grid-inner">
          {filtered.length === 0 ? (
            <div className="rw-nb-empty">
              저장된 템플릿이 없습니다.
              <div className="rw-nb-empty-sub">
                아웃라인 불릿의 ⋯ 메뉴에서 &apos;템플릿으로 빼기…&apos;를 누르면 여기에 컴포넌트로 저장됩니다.
              </div>
            </div>
          ) : (
            filtered.map((tpl) => {
              const previewNodes = instantiateTemplateNodes(tpl, getDefaultPropValues(tpl));
              return (
                <div
                  key={tpl.id}
                  className="arena-block tpl-card"
                  onClick={() => templateStore.set({ activeDetailId: tpl.id })}
                >
                  <div className="arena-block-square tpl-card-square">
                    <TemplateMiniPreview nodes={previewNodes} compact />
                    <span className="arena-block-badge">
                      {tpl.props.length > 0 ? `속성 ${tpl.props.length}` : "TPL"}
                    </span>
                  </div>
                  <div className="arena-block-caption" title={tpl.title}>
                    {tpl.title}
                  </div>
                  <div className="tpl-card-sub">
                    {tpl.usageCount > 0 ? `${tpl.usageCount}번 씀` : tpl.category}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* In-Sidebar Detail & State Properties Inspector */}
      {activeTemplate && (
        <div className="cosmos-modal-backdrop is-in-sidebar">
          <div className="cosmos-modal-shell tpl-detail-shell">
            <div className="cosmos-modal-topbar">
              <div className="cosmos-topbar-left">
                <button
                  type="button"
                  className="cosmos-circle-btn"
                  title="목록으로"
                  onClick={() => templateStore.set({ activeDetailId: null })}
                >
                  <ChevronLeft size={15} />
                </button>
                <div className="tpl-detail-head-meta">
                  <span className="tpl-detail-head-title">세부 정보</span>
                  <span className="tpl-detail-head-cat">{activeTemplate.category}</span>
                </div>
              </div>
              <div className="cosmos-topbar-right">
                <button
                  type="button"
                  className="cosmos-circle-btn"
                  title="템플릿 삭제"
                  onClick={() => {
                    deleteComponentTemplate(activeTemplate.id);
                    notice("템플릿을 삭제했습니다.");
                  }}
                >
                  <Trash2 size={13} />
                </button>
                <button
                  type="button"
                  className="cosmos-circle-btn"
                  title="닫기"
                  onClick={() => templateStore.set({ activeDetailId: null })}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="cosmos-modal-scroll tpl-detail-scroll">
              {/* Live Interactive Preview Stage */}
              <div className="tpl-preview-stage">
                <TemplateMiniPreview nodes={livePreviewNodes} />
              </div>

              {/* Title + Description + Origin Backlink */}
              <div className="tpl-detail-info">
                <h2 className="cosmos-title">{activeTemplate.title}</h2>
                <p className="tpl-detail-desc">{activeTemplate.description}</p>

                {activeTemplate.originPath && (
                  <button
                    type="button"
                    className="tpl-origin-backlink"
                    title={`원본 파일 열기: ${activeTemplate.originPath}`}
                    onClick={() => {
                      const f = vault.getFileByPath(activeTemplate.originPath!);
                      if (f) openFile(f.path, "tab");
                      else notice("원본 파일을 찾을 수 없습니다.");
                    }}
                  >
                    <Layers size={11} />
                    <span className="tpl-origin-label">
                      원본: {activeTemplate.originTitle || activeTemplate.originPath.split("/").pop()}
                    </span>
                    <ArrowUpRight size={11} />
                  </button>
                )}

                <button
                  type="button"
                  className="tpl-insert-cta"
                  onClick={() => handleInsertTemplate(activeTemplate, propValues)}
                >
                  <Sparkles size={13} />
                  <span>현재 문서에 삽입</span>
                </button>
              </div>

              {/* Component State Properties Panel (Figma-style) */}
              {activeTemplate.props.length > 0 && (
                <div className="tpl-props-section">
                  <div className="tpl-props-head">
                    <span className="tpl-props-title">
                      <Diamond size={11} />
                      <span>속성 (State)</span>
                    </span>
                    <button
                      type="button"
                      className="cosmos-circle-btn"
                      title="속성 기본값으로 초기화"
                      onClick={() => setPropValues(getDefaultPropValues(activeTemplate))}
                    >
                      <RotateCcw size={12} />
                    </button>
                  </div>

                  <div className="tpl-props-list">
                    {activeTemplate.props.map((prop) => {
                      const val = propValues[prop.key] ?? prop.defaultValue;
                      return (
                        <div key={prop.key} className="tpl-prop-row">
                          <label className="tpl-prop-label">{prop.label}</label>
                          {prop.type === "select" ? (
                            <select
                              className="tpl-prop-control"
                              value={String(val)}
                              onChange={(e) =>
                                setPropValues((prev) => ({ ...prev, [prop.key]: e.target.value }))
                              }
                            >
                              {(prop.options ?? []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : prop.type === "boolean" ? (
                            <button
                              type="button"
                              className={cx("tpl-prop-toggle", Boolean(val) && "is-on")}
                              onClick={() =>
                                setPropValues((prev) => ({ ...prev, [prop.key]: !Boolean(val) }))
                              }
                            >
                              <span>{Boolean(val) ? "포함" : "숨김"}</span>
                            </button>
                          ) : (
                            <input
                              type="text"
                              className="tpl-prop-control"
                              value={String(val)}
                              placeholder={prop.placeholder || "값을 입력하세요"}
                              onChange={(e) =>
                                setPropValues((prev) => ({ ...prev, [prop.key]: e.target.value }))
                              }
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <p className="tpl-props-hint">
                    노출된 속성(State) 값을 바꾸면 위 미리보기와 문서 삽입 결과에 즉시 반영됩니다.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
