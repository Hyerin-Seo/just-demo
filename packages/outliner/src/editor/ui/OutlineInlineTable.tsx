/**
 * @file OutlineInlineTable.tsx
 * @description Renders a single outline parent node's children inline as an interactive
 * Dataview-style Table View right inside the outline tree — normal bullets continue
 * seamlessly above and below, and every cell edits the underlying `OutlineNode` directly.
 */

import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, List, Plus, Search, Table2 } from 'lucide-react';
import type { NodeId, OutlineNode } from '../../core';
import { useEditorStore } from '../session/context';

interface ParsedField {
  key: string;
  value: string;
  nodeId: NodeId;
}

const KV_RE = /^([^:：]{1,24})\s*[:：]\s*(.+)$/;

function parseKeyValueChild(child: OutlineNode): ParsedField | null {
  const cleaned = child.text.replace(/^\s*[-*+]\s+/, '').trim();
  const m = KV_RE.exec(cleaned);
  if (!m) return null;
  const key = m[1].replace(/\*\*/g, '').trim();
  const value = m[2].trim();
  if (!key) return null;
  return { key, value, nodeId: child.id };
}

interface TableRowModel {
  node: OutlineNode;
  fieldsByKey: Map<string, ParsedField>;
  plainChildren: OutlineNode[];
}

export interface OutlineInlineTableProps {
  node: OutlineNode;
  depth: number;
}

export const OutlineInlineTable: React.FC<OutlineInlineTableProps> = ({ node, depth }) => {
  const store = useEditorStore((s) => s);
  const [filter, setFilter] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [editingCell, setEditingCell] = useState<{
    rowId: NodeId;
    colKey: string;
    fieldNodeId?: NodeId;
    draft: string;
  } | null>(null);

  const { columns, rows, hasKvColumns } = useMemo(() => {
    const colOrder: string[] = [];
    const colSeen = new Set<string>();
    const rowModels: TableRowModel[] = node.children.map((rowNode) => {
      const fieldsByKey = new Map<string, ParsedField>();
      const plainChildren: OutlineNode[] = [];
      for (const ch of rowNode.children) {
        const kv = parseKeyValueChild(ch);
        if (kv) {
          if (!colSeen.has(kv.key)) {
            colSeen.add(kv.key);
            colOrder.push(kv.key);
          }
          if (!fieldsByKey.has(kv.key)) fieldsByKey.set(kv.key, kv);
        } else {
          plainChildren.push(ch);
        }
      }
      return { node: rowNode, fieldsByKey, plainChildren };
    });

    const hasKv = colOrder.length > 0;
    return {
      columns: hasKv ? colOrder : ['세부 내용'],
      rows: rowModels,
      hasKvColumns: hasKv,
    };
  }, [node.children]);

  const visibleRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let list = rows;
    if (q) {
      list = rows.filter((r) => {
        if (r.node.text.toLowerCase().includes(q)) return true;
        for (const f of r.fieldsByKey.values()) {
          if (f.value.toLowerCase().includes(q)) return true;
        }
        return r.plainChildren.some((c) => c.text.toLowerCase().includes(q));
      });
    }
    if (sortCol) {
      const dir = sortDir === 'asc' ? 1 : -1;
      list = [...list].sort((a, b) => {
        const va =
          sortCol === '__title__'
            ? a.node.text
            : hasKvColumns
              ? a.fieldsByKey.get(sortCol)?.value ?? ''
              : a.plainChildren.map((c) => c.text).join(', ');
        const vb =
          sortCol === '__title__'
            ? b.node.text
            : hasKvColumns
              ? b.fieldsByKey.get(sortCol)?.value ?? ''
              : b.plainChildren.map((c) => c.text).join(', ');
        return va.localeCompare(vb, 'ko') * dir;
      });
    }
    return list;
  }, [rows, filter, sortCol, sortDir, hasKvColumns]);

  const toggleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  };

  const commitEdit = () => {
    if (!editingCell) return;
    const { rowId, colKey, fieldNodeId, draft } = editingCell;
    const trimmed = draft.trim();
    if (colKey === '__title__') {
      store.updateText(rowId, trimmed);
    } else if (hasKvColumns) {
      if (fieldNodeId) {
        store.updateText(fieldNodeId, `${colKey} : ${trimmed}`);
      } else if (trimmed) {
        store.appendChild(rowId, `${colKey} : ${trimmed}`);
      }
    } else {
      if (fieldNodeId) {
        store.updateText(fieldNodeId, trimmed);
      } else if (trimmed) {
        store.appendChild(rowId, trimmed);
      }
    }
    setEditingCell(null);
  };

  const handleAddRow = () => {
    store.batch((s) => {
      const newRowId = s.appendChild(node.id, '새 항목');
      if (newRowId && hasKvColumns) {
        for (const col of columns.slice(0, 4)) {
          s.appendChild(newRowId, `${col} : -`);
        }
      }
    });
  };

  return (
    <div
      data-row-control
      data-outline-inline-table={node.id}
      className="relative my-1.5"
      style={{ paddingLeft: `${(depth + 1) * 24 + 14}px`, paddingRight: '12px' }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Vertical guide rail connecting cleanly to parent outline bullet */}
      <div
        className="absolute top-0 bottom-0 w-[1px] bg-(--background-modifier-border) pointer-events-none"
        style={{ left: `${depth * 24 + 46}px` }}
      />

      <div className="rounded-[4px] border border-(--background-modifier-border) bg-(--background-primary) overflow-hidden">
        {/* Compact Are.na-style Dataview toolbar */}
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-(--background-modifier-border) bg-(--background-secondary)">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-(--text-muted)">
            <Table2 className="w-3.5 h-3.5" />
            <span>Table</span>
            <span className="text-(--text-faint) font-normal">{visibleRows.length}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border border-(--background-modifier-border) bg-(--background-primary)">
              <Search className="w-3 h-3 text-(--text-faint)" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="필터..."
                className="w-24 bg-transparent border-0 outline-none text-[11px] text-(--text-normal) placeholder:text-(--text-faint)"
              />
            </div>

            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] border border-(--background-modifier-border) bg-(--background-primary) text-[11px] font-medium text-(--text-normal) hover:bg-(--background-modifier-hover) cursor-pointer"
              title="테이블에 새 행(하위 불릿) 추가"
            >
              <Plus className="w-3 h-3" />
              <span>행 추가</span>
            </button>

            <button
              type="button"
              onClick={() => store.setNodesViewMode([node.id], 'bullets')}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] border border-(--background-modifier-border) bg-(--background-primary) text-[11px] font-medium text-(--text-muted) hover:text-(--text-normal) hover:bg-(--background-modifier-hover) cursor-pointer"
              title="일반 불릿 아웃라인으로 되돌리기"
            >
              <List className="w-3 h-3" />
              <span>불릿으로</span>
            </button>
          </div>
        </div>

        {/* Scrollable Dataview Table */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px] leading-[1.45]">
            <thead>
              <tr className="border-b border-(--background-modifier-border) bg-(--background-secondary)/60 text-left text-[11px] font-semibold text-(--text-muted)">
                <th className="w-7 px-2 py-1.5 text-center" />
                <th
                  className="px-2.5 py-1.5 cursor-pointer select-none hover:text-(--text-normal) whitespace-nowrap"
                  onClick={() => toggleSort('__title__')}
                >
                  <span className="inline-flex items-center gap-1">
                    항목
                    {sortCol === '__title__' &&
                      (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                  </span>
                </th>
                {columns.map((col) => (
                  <th
                    key={col}
                    className="px-2.5 py-1.5 cursor-pointer select-none hover:text-(--text-normal) whitespace-nowrap"
                    onClick={() => toggleSort(col)}
                  >
                    <span className="inline-flex items-center gap-1">
                      {col}
                      {sortCol === col &&
                        (sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length + 2}
                    className="px-3 py-4 text-center text-[11.5px] text-(--text-faint)"
                  >
                    조건에 맞는 항목이 없습니다.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const isDone = Boolean(row.node.isCompleted);
                  return (
                    <tr
                      key={row.node.id}
                      className="border-b last:border-b-0 border-(--background-modifier-border) hover:bg-(--background-modifier-hover)/40"
                    >
                      <td className="px-2 py-1.5 text-center align-top">
                        <button
                          type="button"
                          onClick={() => store.toggleCompleted(row.node.id)}
                          className={`w-3.5 h-3.5 mt-0.5 rounded-[2px] border inline-flex items-center justify-center cursor-pointer ${
                            isDone
                              ? 'bg-(--text-normal) border-(--text-normal) text-(--background-primary)'
                              : 'border-(--text-faint) bg-transparent'
                          }`}
                          title="완료 토글"
                        >
                          {isDone && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                        </button>
                      </td>

                      {/* Title cell */}
                      <td
                        className={`px-2.5 py-1.5 font-medium align-top min-w-[130px] cursor-text ${
                          isDone ? 'line-through text-(--text-faint)' : 'text-(--text-normal)'
                        }`}
                        onClick={() =>
                          setEditingCell({
                            rowId: row.node.id,
                            colKey: '__title__',
                            draft: row.node.text,
                          })
                        }
                      >
                        {editingCell?.rowId === row.node.id && editingCell.colKey === '__title__' ? (
                          <input
                            type="text"
                            autoFocus
                            value={editingCell.draft}
                            onChange={(e) => setEditingCell({ ...editingCell, draft: e.target.value })}
                            onBlur={commitEdit}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitEdit();
                              if (e.key === 'Escape') setEditingCell(null);
                            }}
                            className="w-full px-1 py-0 rounded border border-(--text-normal) bg-(--background-primary) text-[12px] outline-none"
                          />
                        ) : (
                          row.node.text || <span className="text-(--text-faint)">제목 없음</span>
                        )}
                      </td>

                      {/* Dynamic property columns or fallback details column */}
                      {columns.map((col) => {
                        const field = hasKvColumns ? row.fieldsByKey.get(col) : undefined;
                        const fallbackFirst = !hasKvColumns ? row.plainChildren[0] : undefined;
                        const displayText = hasKvColumns
                          ? field?.value ?? ''
                          : row.plainChildren.map((c) => c.text).join(' · ');
                        const isEditing =
                          editingCell?.rowId === row.node.id && editingCell.colKey === col;

                        return (
                          <td
                            key={col}
                            className="px-2.5 py-1.5 text-(--text-muted) align-top min-w-[96px] cursor-text"
                            onClick={() =>
                              setEditingCell({
                                rowId: row.node.id,
                                colKey: col,
                                fieldNodeId: hasKvColumns ? field?.nodeId : fallbackFirst?.id,
                                draft: hasKvColumns ? field?.value ?? '' : fallbackFirst?.text ?? '',
                              })
                            }
                          >
                            {isEditing ? (
                              <input
                                type="text"
                                autoFocus
                                value={editingCell.draft}
                                onChange={(e) =>
                                  setEditingCell({ ...editingCell, draft: e.target.value })
                                }
                                onBlur={commitEdit}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitEdit();
                                  if (e.key === 'Escape') setEditingCell(null);
                                }}
                                className="w-full px-1 py-0 rounded border border-(--text-normal) bg-(--background-primary) text-[12px] text-(--text-normal) outline-none"
                              />
                            ) : displayText ? (
                              <span>{displayText}</span>
                            ) : (
                              <span className="text-(--text-faint)">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
