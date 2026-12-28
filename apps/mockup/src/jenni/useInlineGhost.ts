import { useEffect } from "react";
import { EditorSelection } from "@codemirror/state";
import {
  ghostSuggestionField,
  setGhostSuggestion,
  type GhostSuggestionData,
} from "@just-demo/editor";
import { notice } from "@just-demo/ui";
import { activeEditor, getWritingTab } from "../app/store";
import { jenniUi, openCitationPopover, toggleSaveCitation } from "./store";
import { findSlotForLine, stripInlineRefTokens } from "./slot-memo-store";

export const DEMO_ARTICLE_PATH = "시대별 서양 미술 작품을 통한 서양 문화와 역사의 분석.md";

export const DEMO_ARTICLE_CONTENT = `## 서론

(배재한, 2015) 본 연구는 시대별로 제작된 서양 미술 작품을 문화사 분석의 핵심 자료로 설정하여, 미술 양식의 변화가 서양 사회의 형성과 변동을 어떻게 반영하는지 살펴보고자 한다.

그 이외 문헌 참고 자료 모음.zip 형식으로 정리된 문헌 참고 사료는 본문의 논지를 뒷받침하는 보조 자료로만 활용하며, 본문에서 직접 인용하는 자료는 학술 논문과 연구 보고서로 한정하였다.

## 문헌 검토



## 연구 방법론



## 결과



## 논의



## 결론

`;

interface SectionSuggestion {
  match: RegExp;
  text: string;
  citation?: string;
  citationId?: string;
}

const SECTION_SUGGESTIONS: SectionSuggestion[] = [
  {
    match: /AI\s*이어쓰기|체험\s*존/,
    text: "이처럼 VibeDocStudio의 AI 이어쓰기는 현재 섹션의 헤딩·스캐폴드 맥락과 좌측 Library에서 켜 둔 SOURCE를 함께 참조해, 사용자의 글쓰기 흐름을 끊지 않고 근거가 포함된 다음 문장을 회색 고스트 텍스트로 즉시 제안합니다",
    citation: "(제니 AI 역설계, 2026).",
    citationId: "jenni-reverse-2026",
  },
  {
    match: /미구현|갭\s*분석|잔여/,
    text: "다음 스프린트에서는 GitBook형 Hunk Diff 뷰어와 문서 미니맵 변동 마커를 통합한 뒤, .outline 노드별 [생성] 버튼과 2-Kernel 실제 LLM 1사이클을 우선 관통시켜야 합니다",
    citation: "(2단계 바이브코딩 로드맵, 2026).",
    citationId: "vibe-roadmap-2026",
  },
  {
    match: /구현\s*완료|기능\s*상세|대시보드/,
    text: "현재 목업 단계에서 핵심 워크스페이스 6개 패키지와 3대 매니저 Comments·Library·Notes·Ghost Text 인터랙션이 모두 통합되어 있어, 한 페이지에서 전체 사용자 여정을 즉시 시연할 수 있습니다",
    citation: "(마스터 체크리스트, 2026).",
    citationId: "master-checklist-2026",
  },
  {
    match: /제품\s*정체성|설계\s*3원칙|스프린트|로드맵/,
    text: "모든 AI 개입 지점에 사수(확정형)–신입(제안형) 컨펌 게이트를 일관되게 유지함으로써, 비개발자도 버전 충돌 걱정 없이 신뢰할 수 있는 장문 문서를 완성할 수 있습니다",
    citation: "(CTA 매트릭스, 2026).",
    citationId: "cta-matrix-2026",
  },
  {
    match: /문헌\s*검토/,
    text: "서양 미술사는 흔히 고대, 중세, 르네상스, 바로크, 로코코, 신고전주의, 낭만주의, 인상주의 등으로 시대를 구분하며, 각 시기의 양식적 특징은 당대의 종교관, 정치 질서, 사회적 가치 체계와 밀접하게 연결되어 있다",
    citation: "(Liu & Chen, 2025, p 4).",
    citationId: "liu-chen-2025",
  },
  {
    match: /연구\s*방법론|방법론/,
    text: "본 연구는 시대별 대표 미술 작품 24점을 시각 역사 사료(visual historical sources)로 선정하고, 도상학적 분석과 문헌 사료 대조를 병행하는 질적 비교 방법론을 채택한다",
    citation: "(Haward, 2018).",
    citationId: "haward-2018",
  },
  {
    match: /결과/,
    text: "분석 결과, 르네상스 이후 회화 양식의 전환은 단순한 기법의 진보가 아니라 도시 상공업 계층의 성장과 후원 제도의 재편을 직접적으로 반영하는 것으로 나타났다",
    citation: "(Gaimster, 2012).",
    citationId: "gaimster-2012",
  },
  {
    match: /논의/,
    text: "이러한 결과는 미술 작품을 사회적 현실의 수동적 거울이 아닌, 당대의 인식 체계와 이데올로기가 경합하는 능동적 장으로 해석해야 함을 시사한다",
    citation: "(Gorin 외, 2025, p 3).",
    citationId: "gorin-2025",
  },
  {
    match: /결론/,
    text: "종합하면, 서양 미술사의 양식 변천은 서양 사회의 문화적·제도적 변동을 읽어내는 핵심 지표이며, 향후 연구에서는 비서구권 시각 사료와의 비교 분석으로 확장할 필요가 있다",
    citation: "(Cooper, 2025, p 4).",
    citationId: "cooper-2025",
  },
  {
    match: /서론/,
    text: "특히 시각 자료를 1차 역사 사료로 읽는 접근은 문자 기록만으로는 포착하기 어려운 당대의 감수성과 일상 문화를 복원하는 데 유효하다",
    citation: "(Stamos, 2024).",
    citationId: "stamos-2024",
  },
];

function findHeadingAbove(docText: string, lineNumber1Based: number): string {
  const lines = docText.split("\n");
  for (let i = lineNumber1Based - 2; i >= 0; i--) {
    const m = /^#{1,6}\s+(.+)$/.exec(lines[i].trim());
    if (m) return m[1].trim();
  }
  return "";
}

function buildSuggestionForCursor(docText: string, pos: number, lineNumber: number): GhostSuggestionData {
  const heading = findHeadingAbove(docText, lineNumber);
  for (const s of SECTION_SUGGESTIONS) {
    if (s.match.test(heading)) {
      return {
        pos,
        text: s.text,
        citation: s.citation,
        citationId: s.citationId,
        authorLabel: "AI 제안",
      };
    }
  }
  return {
    pos,
    text: "이 문단은 핵심 논지를 뒷받침하는 구체적 사례와 선행 연구를 연결하여 설득력을 높일 수 있습니다",
    citation: "(Cooper, 2025, p 4).",
    citationId: "cooper-2025",
    authorLabel: "AI 제안",
  };
}

/**
 * Connects the active CodeMirror 6 editor to inline Jenni AI ghost autocomplete:
 * - On the demo article, immediately places an inline gray ghost suggestion under `## 문헌 검토`.
 * - When the user moves to an empty line under another heading or pauses at a line end (or presses Alt+\),
 *   shows a contextual inline gray ghost suggestion that commits to real black text on Accept / Tab / →.
 */
export function useInlineGhost(path: string, focused: boolean) {
  useEffect(() => {
    if (!focused) return;

    // Auto-show the iconic demo suggestion right under "## 문헌 검토" when opening the demo article.
    const initTimer = window.setTimeout(() => {
      const view = activeEditor.api?.getEditorView();
      if (!view) return;
      const docText = view.state.doc.toString();
      if (path !== DEMO_ARTICLE_PATH) return;
      const marker = "## 문헌 검토\n\n";
      const idx = docText.indexOf(marker);
      if (idx === -1) return;
      const targetPos = idx + marker.length;
      const line = view.state.doc.lineAt(targetPos);
      // Only show if the line under "## 문헌 검토" is still empty (not yet accepted).
      if (line.text.trim() !== "") return;
      const suggestion = buildSuggestionForCursor(docText, line.from, line.number);
      view.dispatch({
        selection: EditorSelection.cursor(line.from),
        effects: setGhostSuggestion.of(suggestion),
      });
    }, 120);

    const onAccepted = (e: Event) => {
      const detail = (e as CustomEvent<{ text: string; citationId?: string }>).detail;
      if (detail?.citationId && !jenniUi.get().savedCitationIds.includes(detail.citationId)) {
        toggleSaveCitation(detail.citationId);
      }
      notice("제안이 본문에 반영되었습니다");
    };

    const onOpenCitation = (e: Event) => {
      const detail = (e as CustomEvent<{ id: string; rect?: { top: number; left: number } }>).detail;
      if (detail?.id) openCitationPopover(detail.id, detail.rect);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "\\" || e.code === "Backslash")) {
        e.preventDefault();
        triggerGhostAtCursor();
      }
    };

    const onTriggerGhost = () => triggerGhostAtCursor();

    window.addEventListener("jenni:ghost-accepted", onAccepted);
    window.addEventListener("jenni:open-citation", onOpenCitation);
    window.addEventListener("jenni:trigger-ghost", onTriggerGhost);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener("jenni:ghost-accepted", onAccepted);
      window.removeEventListener("jenni:open-citation", onOpenCitation);
      window.removeEventListener("jenni:trigger-ghost", onTriggerGhost);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [path, focused]);
}

/** Manually or automatically trigger an inline ghost suggestion at the current cursor. */
export function triggerGhostAtCursor(customText?: string) {
  const view = activeEditor.api?.getEditorView();
  if (!view) return;
  const sel = view.state.selection.main;
  let pos = sel.to;
  let line = view.state.doc.lineAt(pos);
  // If cursor landed at the very start of a heading right below a blank/numbered slot (e.g. "4."), snap back to that slot line.
  if (pos === line.from && /^#{1,6}\s/.test(line.text) && line.number > 1) {
    const prev = view.state.doc.line(line.number - 1);
    if (/^(?:\s*|(?:[-*+]|\d+[.)])\s*)$/.test(prev.text)) {
      line = prev;
      pos = prev.to;
    }
  }

  const activePath = getWritingTab()?.view.path ?? "";
  // 현재 커서 줄에 직접 연결된 메모만 근거로 판별 (메모 플로우는 V1 확정)
  const lineSlot = activePath ? findSlotForLine(activePath, line.number, line.text) : null;

  const base = buildSuggestionForCursor(view.state.doc.toString(), pos, line.number);
  let rawText = customText ?? base.text;
  let sourceBadge: string | undefined;
  let sourceBadgeTitle: string | undefined;
  let sourceSlotId: string | undefined;
  let sourcePath: string | undefined;
  let showMemoAction = false;

  if (!customText && lineSlot) {
    const cleanMemo = stripInlineRefTokens(lineSlot.memo)
      .split("\n")
      .filter((l) => !/^\s*[-*•]\s*\[[xX]\]/.test(l))
      .map((l) => l.replace(/^\s*[-*•]\s*(?:\[\s\]\s*)?/, "").trim())
      .filter(Boolean)
      .join(", ");
    if (cleanMemo) {
      rawText = `${cleanMemo}을(를) 바탕으로 핵심 논지와 근거를 자연스럽게 이어 정리합니다`;
    }
    sourceBadge = `근거: Context 1건${lineSlot.sources.length ? ` · 자료 ${lineSlot.sources.length}` : ""}`;
    sourceBadgeTitle = cleanMemo ? `메모: ${cleanMemo} (클릭해서 열기)` : `${lineSlot.title} (클릭해서 열기)`;
    sourceSlotId = lineSlot.id;
    sourcePath = activePath;
  }

  const needsSpace = line.text.length > 0 && !line.text.endsWith(" ") && !rawText.startsWith(" ");
  const next: GhostSuggestionData = {
    ...base,
    pos,
    text: (needsSpace ? " " : "") + rawText,
    sourceBadge,
    sourceBadgeTitle,
    sourceSlotId,
    sourcePath,
    showMemoAction,
  };
  view.dispatch({
    selection: EditorSelection.cursor(pos),
    effects: setGhostSuggestion.of(next),
  });
  view.focus();
}

/** Update the currently visible inline ghost suggestion (used by "제안 다듬기"). */
export function refineActiveGhost(
  label: string,
  opts?: { sources?: string[]; sourceBadge?: string; sourceBadgeTitle?: string; sourceSlotId?: string; sourcePath?: string },
): { text: string; citation?: string; citationId?: string; lineNo: number; pos: number } | null {
  const view = activeEditor.api?.getEditorView();
  if (!view) return null;
  const cur = view.state.field(ghostSuggestionField, false);
  const pos = cur ? cur.pos : view.state.selection.main.head;
  const lineNo = view.state.doc.lineAt(Math.min(pos, view.state.doc.length)).number;
  const srcPrefix = opts?.sources && opts.sources.length > 0 ? `${opts.sources.join(" · ")}을(를) 반영해 ` : "";

  let refinedText: string;
  let citation: string | undefined = cur?.citation ?? "(Liu & Chen, 2025, p 4).";
  let citationId: string | undefined = cur?.citationId ?? "liu-chen-2025";

  if (label === "인용 없이 다시 쓰기") {
    refinedText = `${srcPrefix}서양 미술사의 시대별 양식 전환은 당대의 종교적 세계관, 정치 질서, 사회적 가치 체계와 밀접하게 맞물려 전개되어 왔다.`;
    citation = undefined;
    citationId = undefined;
  } else if (label === "주제에 집중") {
    refinedText = `${srcPrefix}이처럼 시대별 대표 작품의 양식 변화는 당대의 사회 구조와 문화적 변동이 시각 언어로 응축된 핵심 사료로 해석할 수 있습니다`;
  } else if (label === "이 문단 완성") {
    refinedText = `${srcPrefix}특히 회화·조각의 도상학적 특징을 당대 문헌 기록과 교차 대조함으로써, 문자 사료만으로는 포착하기 어려운 일상 문화와 집단 감수성을 입체적으로 복원할 수 있습니다`;
  } else if (label === "참신함 높이기") {
    refinedText = `${srcPrefix}미술 작품을 시대의 수동적 반영물이 아니라, 당대의 권력과 대중의 인식 체계가 서로 경합하며 새로운 의미를 생산한 능동적 무대로 읽어낼 수 있습니다`;
  } else if (label === "표현 단순화") {
    refinedText = `${srcPrefix}미술 작품은 그 시대의 사회와 문화를 가장 직접적으로 보여주는 핵심 역사 자료입니다`;
  } else if (label === "근거 자료 검증") {
    refinedText = `${srcPrefix}선행 연구의 도상학적 분석과 1차 문헌 대조 결과에 따르면, 양식 전환은 후원 제도와 도시 계층의 재편과 직접 연동됩니다`;
  } else if (label === "내 라이브러리에서 인용") {
    refinedText = `${srcPrefix}내 라이브러리에 저장된 선행 문헌과 비교해 볼 때, 시각 사료의 맥락적 해석이 연구의 설득력을 크게 높여줍니다`;
  } else {
    refinedText = `${srcPrefix}${label} — 이를 바탕으로 시대별 미술 양식의 변화와 사회적 맥락을 더욱 선명하고 논리적으로 연결해 정리합니다`;
  }

  const prevVariants =
    cur?.variants && cur.variants.length > 0
      ? cur.variants
      : cur
        ? [
            {
              text: cur.text,
              citation: cur.citation,
              citationId: cur.citationId,
              sourceBadge: cur.sourceBadge,
              sourceBadgeTitle: cur.sourceBadgeTitle,
              sourceSlotId: cur.sourceSlotId,
              sourcePath: cur.sourcePath,
            },
          ]
        : [];
  const nextVariant = {
    text: refinedText,
    citation,
    citationId,
    sourceBadge: opts?.sourceBadge ?? cur?.sourceBadge,
    sourceBadgeTitle: opts?.sourceBadgeTitle ?? cur?.sourceBadgeTitle,
    sourceSlotId: opts?.sourceSlotId ?? cur?.sourceSlotId,
    sourcePath: opts?.sourcePath ?? cur?.sourcePath,
  };
  const allVariants = [...prevVariants, nextVariant];

  const next: GhostSuggestionData = {
    pos,
    text: refinedText,
    citation,
    citationId,
    authorLabel: "AI 제안",
    sourceBadge: nextVariant.sourceBadge,
    sourceBadgeTitle: nextVariant.sourceBadgeTitle,
    sourceSlotId: nextVariant.sourceSlotId,
    sourcePath: nextVariant.sourcePath,
    variants: allVariants,
    variantIndex: allVariants.length - 1,
  };
  view.dispatch({ effects: setGhostSuggestion.of(next) });
  notice(`"${label}" 기준으로 인라인 제안을 다듬었습니다`);
  return { text: refinedText, citation, citationId, lineNo, pos };
}
