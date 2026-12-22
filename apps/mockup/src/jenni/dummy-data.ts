import type { ChatHistoryEntry, ChatMessage, CitationItem, ReviewCategory } from "./types";
import { VIBE_DOCS_CITATIONS } from "./vibe-docs-report";

export const DUMMY_CITATIONS: Record<string, CitationItem> = {
  ...VIBE_DOCS_CITATIONS,
  "cooper-2025": {
    id: "cooper-2025",
    inlineLabel: "(Cooper, 2025, p 4)",
    narrativeLabel: "Cooper (2025)",
    title: "Visual Literacy and Historical Thinking in Contemporary Art Education",
    authors: "Cooper, E. M.",
    venue: "Journal of Art & Cultural History",
    year: 2025,
    page: "p 4",
    type: "논문",
    impactFactor: "IF 3.8",
    openAccess: true,
    abstract:
      "교육 현장에서 미술 작품을 단순 감상 대상이 아닌 1차 역사 사료로 활용하는 교수 설계 모델과 학생들의 시각적 문해력 향상 지표를 실증적으로 분석한 연구입니다.",
  },
  "stamos-2024": {
    id: "stamos-2024",
    inlineLabel: "(Stamos, 2024)",
    narrativeLabel: "Stamos (2024)",
    title: "Reading Renaissance Flanders: Twelve-Year-Olds Interpreting Social Order in Painting",
    authors: "Stamos, A., & Vermeer, L.",
    venue: "History Education Review",
    year: 2024,
    type: "논문",
    impactFactor: "IF 2.9",
    openAccess: true,
    abstract:
      "플랑드르 르네상스 회화를 매개로 12세 학습자들의 시각-역사 리터러시 발달 과정을 추적하고, 시대별 도상 해석의 교육적 효과를 검증합니다.",
  },
  "insausti-2023": {
    id: "insausti-2023",
    inlineLabel: "(Insausti & Arquero, 2023, p 2)",
    narrativeLabel: "Insausti & Arquero (2023)",
    title: "Collaborative Curating of Modern History Through 29 Iconic Artworks",
    authors: "Insausti, M., & Arquero, R.",
    venue: "International Journal of Museum Studies",
    year: 2023,
    page: "p 2",
    type: "논문",
    impactFactor: "IF 4.1",
    openAccess: false,
    abstract:
      "학생들이 협동으로 29점의 대표 미술 작품을 선별·배열하여 근현대사의 흐름을 요약하는 패널을 제작한 수업 사례와 질적 평가 결과를 다룹니다.",
  },
  "haward-2018": {
    id: "haward-2018",
    inlineLabel: "(Haward, 2018)",
    narrativeLabel: "Haward (2018)",
    title: "Visual Historical Sources in Gallery and Classroom Practice",
    authors: "Haward, J.",
    venue: "Cultural Heritage & Pedagogy",
    year: 2018,
    type: "논문",
    impactFactor: "IF 2.4",
    openAccess: true,
    abstract:
      "교사와 갤러리·박물관 교육자 심층 인터뷰를 통해 학습자가 시각 역사 사료(visual historical sources)를 어떻게 경험하고 해석하는지 분석합니다.",
  },
  "gaimster-2012": {
    id: "gaimster-2012",
    inlineLabel: "(Gaimster, 2012)",
    narrativeLabel: "Gaimster (2012)",
    title: "Material Culture in European Painting and Printmaking, 1400–1800",
    authors: "Gaimster, D.",
    venue: "Historical Archaeology & Art",
    year: 2012,
    type: "단행본",
    impactFactor: "인용 142회",
    openAccess: false,
    abstract:
      "1400~1800년 서양 회화·판화에 묘사된 역사적 생활 물질문화를 체계적으로 분류하고, 역사 분석과 고고학적 대조를 위한 방법론과 해석 원칙을 제안합니다.",
  },
  "gorin-2025": {
    id: "gorin-2025",
    inlineLabel: "(Gorin 외, 2025, p 3)",
    narrativeLabel: "Gorin, Heblich & Zylberberg (2025)",
    title: "Painting as a Mirror of Social Change: Visual Evidence from 19th-Century France",
    authors: "Gorin, C., Heblich, S., & Zylberberg, Y.",
    venue: "Journal of Economic & Cultural History",
    year: 2025,
    page: "p 3",
    type: "논문",
    impactFactor: "IF 5.2",
    openAccess: true,
    abstract:
      "그림이 사회적 현실의 시각적 기록일 뿐 아니라 그에 대한 동시대의 해석을 담을 수 있다는 점을 Renoir, Millet, Delacroix, Picasso 등의 작품을 예로 들어 설명합니다.",
  },
  "baejh-2015": {
    id: "baejh-2015",
    inlineLabel: "(배재한, 2015)",
    narrativeLabel: "배재한 (2015)",
    title: "서양 미술 양식의 변천과 사회 구조의 상호작용 연구",
    authors: "배재한",
    venue: "한국미술사학보",
    year: 2015,
    type: "논문",
    impactFactor: "KCI 등재",
    openAccess: true,
    saved: true,
    abstract:
      "시대별로 제작된 서양 미술 작품을 문화사 분석의 핵심 자료로 설정하여, 미술 양식의 변화가 서양 사회의 형성과 변동을 어떻게 반영하는지 탐구합니다.",
  },
  "liu-chen-2025": {
    id: "liu-chen-2025",
    inlineLabel: "(Liu & Chen, 2025, p 4)",
    narrativeLabel: "Liu & Chen (2025)",
    title: "Stylistic Transitions in Western Art and Institutional Patronage",
    authors: "Liu, H., & Chen, W.",
    venue: "Global Art History Quarterly",
    year: 2025,
    page: "p 4",
    type: "논문",
    impactFactor: "IF 3.4",
    openAccess: true,
    abstract:
      "고대부터 인상주의에 이르는 서양 미술사의 양식적 전환을 당대의 종교관, 정치 질서, 사회적 가치 체계와 연결해 분석합니다.",
  },
};

export const INITIAL_CHAT_MESSAGES: ChatMessage[] = [
  {
    id: "msg-welcome-1",
    role: "assistant",
    thinkingSeconds: 4,
    createdAt: "방금 전",
    sections: [
      {
        heading: "3. 교실·현장에서의 실천 사례 (방법론의 선례)",
        bullets: [
          {
            text: "교육 현장에서 미술을 교육적 자원으로 활용하는 것의 이점을 다룬 연구",
            citationId: "cooper-2025",
          },
          {
            text: "플랑드르 르네상스 회화를 매개로 12세 학생들의 시각-역사 리터러시를 살핀 사례 연구",
            citationId: "stamos-2024",
          },
          {
            text: "학생들이 협동으로 29점의 작품으로 현대사를 요약하는 패널을 만든 수업 사례",
            citationId: "insausti-2023",
          },
          {
            text: "학생들이 시각 역사 사료(visual historical sources)를 어떻게 경험하는지, 교사와 갤러리·박물관 교육자 인터뷰를 통해 분석한 연구",
            citationId: "haward-2018",
          },
        ],
      },
      {
        heading: "4. 시대별 작품 분석에 바로 붙일 수 있는 최근 연구",
        bullets: [
          {
            lead: "Gaimster (2012)",
            text: "— 1400–1800년 서양 회화·판화에 묘사된 역사적 생활 물질문화를 체계적으로 분석했고 역사 분석과 고고학적 대조를 위한 방법론과 해석칙을 제안합니다.",
            citationId: "gaimster-2012",
          },
          {
            lead: "Gorin, Heblich & Zylberberg (2025)",
            text: '— 그림이 사회적 현실의 시각적 기록일 뿐 아니라 그에 대한 동시대의 해석을 담을 수 있다는 점을 Renoir, Millet, Delacroix, Picasso 등의 작품을 예로 들어 설명합니다. 서론에서 "왜 그림을 역사 분석의 대상으로 삼는가"를 정당화하는 문장으로 쓰기 좋습니다.',
            citationId: "gorin-2025",
          },
        ],
      },
      {
        heading: "논문에 어떻게 연결하면 좋을까",
        paragraphs: [
          "지금 목차(서론–문헌 검토–연구 방법론–결과–논의–결론)를 보면, Burke와 Haskell은 서론의 연구 필요성과 문헌 검토의 이론 틀에, Baxandall의 '시대의 눈'은 연구 방법론에서 \"작품을 시대의 지각 체계와 함께 읽는다\"는 분석 원칙으로, Hooper-Greenhill과 Pearce는 논의에서 \"관람자/독자가 의미를 구성한다\"는 해석의 한계를 짚는 데 각각 배치할 수 있습니다. 실천 사례 3편은 방법론의 선례로, Gaimster·Gorin은 결과 해석의 비교 근거로 쓰시면 좋습니다.",
          "원하시면 이 중 원전(원문)의 목차나 핵심 개념을 더 자세히 풀어드리거나, 특정 장(예: 연구 방법론)의 문헌 검토 문단으로 바로 써 드릴 수도 있습니다.",
        ],
      },
    ],
    sources: {
      count: 18,
      styleLabel: "APA (7th ed.)",
      items: Object.values(DUMMY_CITATIONS),
    },
    followUps: [
      "Extract Burke's method for the methodology section",
      "Find recent Korean studies on art and history",
      "Draft the literature review section",
    ],
    feedback: null,
  },
];

export const DUMMY_CHAT_HISTORY: ChatHistoryEntry[] = [
  {
    id: "hist-1",
    title: "서양 미술사 문헌 검토 및 방법론 선례 탐색",
    updatedAt: "방금 전",
    preview: "교실·현장에서의 실천 사례 및 최근 연구 18건 정리",
  },
  {
    id: "hist-2",
    title: "서론 핵심 논지 다듬기 & 국내 참고문헌 매칭",
    updatedAt: "어제",
    preview: "(배재한, 2015) 인용 배치 및 연구 범위 한정 문장 수정",
  },
  {
    id: "hist-3",
    title: "아웃라인(.outline) 기반 장별 초안 구성",
    updatedAt: "2일 전",
    preview: "서론–문헌 검토–연구 방법론 3단계 목차 초안",
  },
];

export const INITIAL_REVIEW_CATEGORIES: ReviewCategory[] = [
  {
    id: "credibility",
    title: "주장 신뢰도",
    description: "과장된 표현이나 근거가 부족한 단정적 진술을 점검합니다.",
    status: "idle",
  },
  {
    id: "peer-review",
    title: "동료 심사",
    description: "논리 흐름, 반론 가능성, 방법론의 타당성을 심사자 관점에서 검토합니다.",
    status: "idle",
  },
  {
    id: "source-quality",
    title: "출처 품질",
    description: "인용된 자료의 최신성, 권위도, 본문 주장과의 정합성을 확인합니다.",
    status: "idle",
  },
  {
    id: "tone",
    title: "문체 톤",
    description: "문서 전반의 학술적/전문적 어조와 일관성을 점검합니다.",
    status: "idle",
  },
  {
    id: "proofread",
    title: "교정",
    description: "맞춤법, 띄어쓰기, 어색한 문장 구조를 찾아 다듬습니다.",
    status: "idle",
  },
];

export const REFINE_PRESETS = [
  {
    group: "작성",
    items: ["주제에 집중", "이 문단 완성", "근거 문장 이어쓰기"],
  },
  {
    group: "다듬기",
    items: ["참신함 높이기", "표현 단순화", "더 간결하게"],
  },
  {
    group: "인용",
    items: ["인용 없이 다시 쓰기", "근거 자료 검증", "내 라이브러리에서 인용"],
  },
];

export const AI_EDIT_QUICK_ACTIONS = [
  {
    group: "글쓰기 강화",
    items: ["유창성 향상", "바꿔 쓰기", "단순화", "논증 강화", "반론 추가"],
  },
  {
    group: "변환",
    items: ["글머리 목록", "번호 목록", "산문으로 풀기", "표로 정리", "영어로 번역"],
  },
  {
    group: "학술 스타일",
    items: ["격식 높이기", "기술적 정밀도 강화", "주장 신뢰도 완화"],
  },
];

export const DEFAULT_GHOST_SUGGESTION = {
  visible: true,
  authorLabel: "AI 제안",
  text: "서양 미술사는 흔히 고대, 중세, 르네상스, 바로크, 로코코, 신고전주의, 낭만주의, 인상주의 등으로 시대를 구분하며, 각 시기의 양식적 특징은 당대의 종교관, 정치 질서, 사회적 가치 체계와 밀접하게 연결되어 있다",
  citationLabel: "(Liu & Chen, 2025, p 4).",
};
