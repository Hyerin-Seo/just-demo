import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, MessageSquarePlus, Plus, Trash2 } from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { useStore } from "../app/store";
import { addChatContextChip } from "./store";
import {
  addNoteCard,
  deleteNoteCard,
  docNotesStore,
  getDocNotes,
  updateDocOverview,
  updateNoteCard,
} from "./doc-notes-store";

/**
 * Type.ai-style Left `Notes` tab:
 * - Overview (editable document brief)
 * - Collapsible entity/criteria/memo accordion groups
 * - Each card can be edited inline, attached to AI Chat, or updated bidirectionally by AI Chat
 */
export function DocNotesTab({
  path,
  query,
  slotSection,
}: {
  path: string;
  query: string;
  slotSection?: ReactNode;
}) {
  useStore(docNotesStore);
  const state = getDocNotes(path);
  const [overviewOpen, setOverviewOpen] = useState(true);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    "grp-concepts": true,
    "grp-rules": true,
    "grp-memos": true,
  });
  const [openCards, setOpenCards] = useState<Record<string, boolean>>({
    "note-visual-source": true,
    "note-memo-1": true,
    "vnote-gate": true,
    "vnote-next": true,
  });

  const q = query.trim().toLowerCase();

  return (
    <div className="tp-notes-root">
      {/* Overview section */}
      <section className="tp-notes-section">
        <button
          type="button"
          className="tp-notes-sec-head"
          onClick={() => setOverviewOpen((v) => !v)}
        >
          {overviewOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <span>Overview</span>
        </button>
        {overviewOpen && (
          <textarea
            className="tp-notes-overview"
            rows={4}
            value={state.overview}
            placeholder="이 문서의 전체 방향과 핵심 목표를 적어두세요..."
            onChange={(e) => updateDocOverview(e.target.value, path)}
          />
        )}
      </section>

      {/* Slot Memos (Type.ai accordion section directly under Overview) */}
      {slotSection}

      {/* Structured accordion groups (Entities / Criteria / Memos) */}
      {state.groups.map((grp) => {
        const filtered = q
          ? grp.items.filter(
              (i) =>
                i.title.toLowerCase().includes(q) || i.body.toLowerCase().includes(q),
            )
          : grp.items;
        const isGroupOpen = openGroups[grp.id] !== false;

        return (
          <section key={grp.id} className="tp-notes-section">
            <div className="tp-notes-sec-row">
              <button
                type="button"
                className="tp-notes-sec-head"
                onClick={() =>
                  setOpenGroups((prev) => ({ ...prev, [grp.id]: !isGroupOpen }))
                }
              >
                {isGroupOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span>{grp.label}</span>
                <span className="tp-notes-count">{filtered.length}</span>
              </button>
              <button
                type="button"
                className="tp-notes-add-btn"
                title={`${grp.label}에 새 카드 추가`}
                onClick={() => {
                  const created = addNoteCard(grp.id, "새 항목", "", path);
                  setOpenGroups((prev) => ({ ...prev, [grp.id]: true }));
                  setOpenCards((prev) => ({ ...prev, [created.id]: true }));
                }}
              >
                <Plus size={13} />
              </button>
            </div>

            {isGroupOpen && (
              <div className="tp-notes-card-list">
                {filtered.map((card) => {
                  const isCardOpen = Boolean(openCards[card.id]);
                  return (
                    <div
                      key={card.id}
                      className={cx(
                        "tp-notes-card",
                        isCardOpen && "is-open",
                        card.updatedByAi && "is-ai-updated",
                      )}
                    >
                      <div className="tp-notes-card-head">
                        <button
                          type="button"
                          className="tp-notes-card-toggle"
                          onClick={() =>
                            setOpenCards((prev) => ({ ...prev, [card.id]: !isCardOpen }))
                          }
                        >
                          {isCardOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          <span className="tp-notes-card-title">{card.title}</span>
                          {card.updatedByAi && (
                            <span className="tp-notes-ai-dot" title="AI 채팅에서 업데이트됨">
                              AI
                            </span>
                          )}
                        </button>
                        <div className="tp-notes-card-actions">
                          <button
                            type="button"
                            className="tp-notes-mini-btn"
                            title="이 메모를 AI 채팅 컨텍스트에 첨부"
                            onClick={() => {
                              addChatContextChip({
                                kind: "quote",
                                label: card.title,
                                detail: `[Notes: ${card.title}]\n${card.body}`,
                              });
                              notice(`"${card.title}" 메모를 AI 채팅에 첨부했습니다`);
                            }}
                          >
                            <MessageSquarePlus size={11} />
                          </button>
                          <button
                            type="button"
                            className="tp-notes-mini-btn"
                            title="카드 삭제"
                            onClick={() => deleteNoteCard(grp.id, card.id, path)}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>

                      {isCardOpen && (
                        <div className="tp-notes-card-body">
                          <input
                            type="text"
                            className="tp-notes-title-input"
                            value={card.title}
                            onChange={(e) =>
                              updateNoteCard(grp.id, card.id, { title: e.target.value }, path)
                            }
                          />
                          <textarea
                            rows={3}
                            className="tp-notes-body-input"
                            value={card.body}
                            placeholder="이 항목의 기준이나 메모를 입력하세요..."
                            onChange={(e) =>
                              updateNoteCard(grp.id, card.id, { body: e.target.value }, path)
                            }
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
