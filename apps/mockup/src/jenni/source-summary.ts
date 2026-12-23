import type { CitationItem } from "./types";

export interface SummaryBullet {
  id: string;
  passageId: string;
  text: string;
  page: number;
}

export interface SummarySection {
  title: string;
  items: SummaryBullet[];
}

export interface SourceSummary {
  headline: SummaryBullet;
  topBullets: SummaryBullet[];
  sections: SummarySection[];
  /** Figures and tables; `id` is the passage to highlight. */
  figures: Array<{ id: string; label: string; caption: string; page: number; summaryId: string }>;
}

export function buildPaperSummary(item: CitationItem): SourceSummary {
  const citedPage = item.citedPage ?? 2;
  return {
    figures: [
      { id: "p2-fig1", label: "그림 1.", caption: "3단계 검증 절차", page: 2, summaryId: "sum-m-1" },
      { id: "p3-table1", label: "표 1.", caption: "가설별 분석 결과", page: 3, summaryId: "sum-r-2" },
    ],
    headline: {
      id: "sum-headline",
      passageId: "p1-abstract",
      text: `${item.title}의 핵심 주장과 실증적 근거를 ${item.year}년 기준으로 요약했습니다.`,
      page: 1,
    },
    topBullets: [
      {
        id: "sum-top-1",
        passageId: "p1-scope",
        text: `${item.authors}의 연구는 ${item.venue}에 게재되었으며, 핵심 개념과 분석 틀을 체계적으로 정리합니다.`,
        page: 1,
      },
      {
        id: "sum-top-2",
        passageId: "p2-cited",
        text: item.abstract,
        page: citedPage,
      },
      {
        id: "sum-top-3",
        passageId: "p2-method",
        text: `본문 인용 표기 ${item.inlineLabel}는 해당 연구의 핵심 검증 결과 및 방법론적 근거와 직접 연결됩니다.`,
        page: 2,
      },
    ],
    sections: [
      {
        title: "연구 질문",
        items: [
          {
            id: "sum-rq-1",
            passageId: "p1-abstract",
            text: `이 자료는 "${item.title}"에서 제기된 핵심 문제의식과 구조적 변동을 규명하는 데 초점을 둡니다.`,
            page: 1,
          },
          {
            id: "sum-rq-2",
            passageId: "p1-rq",
            text: "기존 접근의 한계를 보완하고 실무·학술 현장에서 재현 가능한 검증 기준을 도출합니다.",
            page: 1,
          },
        ],
      },
      {
        title: "방법",
        items: [
          {
            id: "sum-m-1",
            passageId: "p2-method",
            text: "1차 원문 사료와 비교 대조군을 교차 분석하여 편향을 최소화하는 다층 검증 절차를 적용했습니다.",
            page: 2,
          },
          {
            id: "sum-m-2",
            passageId: "p2-meta",
            text: "정성적 맥락 해석과 구조화된 평가 지표를 결합해 해석의 객관성을 확보했습니다.",
            page: 2,
          },
        ],
      },
      {
        title: "결과",
        items: [
          {
            id: "sum-r-1",
            passageId: "p2-cited",
            text: item.citedQuote ?? item.abstract,
            page: citedPage,
          },
          {
            id: "sum-r-2",
            passageId: "p3-findings",
            text: "핵심 변수 간 상관관계가 일관되게 관측되었으며, 대안 가설 대비 높은 설명력을 보였습니다.",
            page: 3,
          },
        ],
      },
      {
        title: "중요한 이유",
        items: [
          {
            id: "sum-w-1",
            passageId: "p2-cited",
            text: `현재 작성 중인 문서의 논지를 뒷받침하는 직접 인용 근거(${item.inlineLabel})로 즉시 활용할 수 있습니다.`,
            page: citedPage,
          },
          {
            id: "sum-w-2",
            passageId: "p3-implications",
            text: "후속 섹션의 방법론 설계 및 비교 논의에서 기준 프레임워크로 확장 가능합니다.",
            page: 3,
          },
        ],
      },
      {
        title: "한계",
        items: [
          {
            id: "sum-l-1",
            passageId: "p3-limits",
            text: "표본 범위와 시기적 맥락에 따른 일반화 한계가 존재하므로, 후속 연구와의 교차 대조가 권장됩니다.",
            page: 3,
          },
        ],
      },
    ],
  };
}

/** Find a summary line by id (headline, top bullets or any section). */
export function findSummaryBullet(sum: SourceSummary, id: string | null | undefined): SummaryBullet | null {
  if (!id) return null;
  return [sum.headline, ...sum.topBullets, ...sum.sections.flatMap((x) => x.items)].find((b) => b.id === id) ?? null;
}
