import type { OutlineNode } from "@vibe/outliner/core";
import type { CommentThread } from "./comments-store";
import type { DocLibraryItem } from "./doc-library-store";
import {
  PARIS_EIFFEL_IMG_PATH,
  PARIS_GUIDE_PDF_PATH,
  PARIS_MARAIS_IMG_PATH,
  PARIS_OUTLINE_PATH,
  PARIS_SEINE_VIDEO_PATH,
} from "./paris-travel-seed";
import { VIBE_DOCS_OUTLINE_PATH, VIBE_DOCS_REPORT_PATH } from "./vibe-docs-report";

export const CITATION_TEST_MD_PATH = "노트북LM 각주 테스트.md";
export const OUTLINE_TEST_PATH = "3. 자료/아웃라인 테스트.outline";

export function createOutlineTestDemoNode(now = Date.now()): OutlineNode {
  return {
    id: "ol-cit-test-root",
    text: "노트북LM 각주 · 댓글 테스트 섹션",
    children: [
      {
        id: "ol-cit-test-1",
        text: "단일 각주 테스트 — .md 문서 [1] · .pdf 가이드 [3] · .jpg 이미지 [4] · 외부 웹 [6]",
        children: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "ol-cit-test-2",
        text: "PDF 발췌 각주 + 매니저 댓글 테스트: 루브르 수·금 야간 개장을 활용하면 대기 줄이 절반 이하로 줄어듭니다 [7]",
        children: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "ol-cit-test-3",
        text: "복수 출처 각주 (2~5개): 기획 메모·아웃라인·이미지를 함께 교차 검증했습니다 [1, 2, 4]",
        children: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "ol-cit-test-4",
        text: "대량 출처 인라인 페이지네이션 (1 2 3 4 5 ›): 라이브러리 전체 12종 소스와 36개 케이스를 한 줄에서 넘겨볼 수 있습니다 [1..12] [1..36]",
        children: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "ol-cit-test-5",
        text: "기존 괄호형 인용 호환: 아웃라인 불릿에서도 괄호 인용이 동그라미 각주로 깔끔하게 표시됩니다 (레퍼런스 논문, p.1)",
        children: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function createOutlineTestSeedThreads(): CommentThread[] {
  const now = Date.now();
  const min = 60 * 1000;
  return [
    {
      id: "cmt-outline-test-1",
      pinNumber: 1,
      pagePath: OUTLINE_TEST_PATH,
      targetKind: "node",
      nodeId: "ol-cit-test-2",
      quote: "PDF 발췌 각주 + 매니저 댓글 테스트: 루브르 수·금 야간 개장을 활용하면 대기 줄이 절반 이하로 줄어듭니다 [7]",
      resolved: false,
      replies: [
        {
          id: "rep-ol-test-1",
          author: "You",
          authorRole: "user",
          body: "@리서치 매니저 야간 개장 시간대 말고 오르세 미술관 목요일 야간 개장 정보도 같이 근거로 붙여줘",
          createdAt: now - 14 * min,
          reactions: [],
        },
        {
          id: "rep-ol-test-2",
          author: "리서치 매니저",
          authorRole: "research",
          body: "파리_4박5일_미술관_동선_가이드.pdf p.1 기준으로 오르세 목요일 야간 개장(21:45 마감) 근거를 확인했습니다. 원하는 문장을 드래그해서 Quote로 추가 질문할 수 있습니다.",
          evidence: [
            {
              label: "루브르·오르세 야간 개장 동선 가이드",
              excerpt:
                "루브르(수·금 21:45)와 오르세(목 21:45) 야간 개장을 묶으면 낮 시간대 대비 대기 시간을 50% 이상 줄일 수 있습니다.",
              sourceType: "research",
              kindLabel: "PDF 발췌 · p.1",
              author: "파리_4박5일_미술관_동선_가이드.pdf",
              year: "2026",
              vaultPath: PARIS_GUIDE_PDF_PATH,
            },
          ],
          createdAt: now - 13 * min,
          reactions: [],
        },
      ],
    },
    {
      id: "cmt-outline-test-2",
      pinNumber: 2,
      pagePath: OUTLINE_TEST_PATH,
      targetKind: "node",
      nodeId: "ol-cit-test-4",
      quote: "대량 출처 인라인 페이지네이션 (1 2 3 4 5 ›): 라이브러리 전체 12종 소스와 36개 케이스를 한 줄에서 넘겨볼 수 있습니다 [1..12] [1..36]",
      resolved: false,
      replies: [
        {
          id: "rep-ol-test-3",
          author: "You",
          authorRole: "user",
          body: "@레퍼런스 매니저 아웃라인에서도 호버 프리뷰랑 클릭 시 분할 탭 열기 잘 되는지 체크해줘",
          createdAt: now - 5 * min,
          reactions: [],
        },
        {
          id: "rep-ol-test-4",
          author: "레퍼런스 매니저",
          authorRole: "reference",
          body: "확인 완료했습니다! 각주에 마우스를 올리면 문맥 미리보기가 뜨고, 클릭하면 오른쪽 분할 탭에서 해당 원본이 바로 열립니다.",
          createdAt: now - 4 * min,
          reactions: [],
        },
      ],
    },
  ];
}

export function createCitationTestLibrarySeed(): DocLibraryItem[] {
  return [
    {
      id: "cit-test-1-md",
      kind: "note",
      title: "제니 AI 기능 메모.md",
      insertText: "[[제니 AI 기능 메모]]",
      meta: "볼트 MD · 3. 자료/제니 AI 기능 메모.md",
      excerpt:
        "자동 완성(Ghost Text → Tab 수락), 섹션 프롬프트 메모, PDF 참고 자료 인용 및 AI 코멘트 기능의 핵심 기획 정리 노트입니다.",
      path: "3. 자료/제니 AI 기능 메모.md",
      selectedForAi: true,
    },
    {
      id: "cit-test-2-outline",
      kind: "outline",
      title: "00. 2027.02.03 출시 구현 현황 아웃라인.outline",
      insertText: "[[00. 2027.02.03 출시 구현 현황 아웃라인.outline]]",
      meta: "볼트 OUTLINE · VibeDocStudio Docs",
      excerpt:
        "1. 제품 정체성 & 설계 3원칙: 사수(사용자, 확정형) - 신입(에이전트, 제안형) 컨펌 게이트와 .outline → .md 전환 워크플로우.",
      path: VIBE_DOCS_OUTLINE_PATH,
      selectedForAi: true,
    },
    {
      id: "cit-test-3-pdf",
      kind: "pdf",
      title: "파리_4박5일_미술관_동선_가이드.pdf",
      insertText: "[[파리_4박5일_미술관_동선_가이드.pdf]]",
      meta: "볼트 PDF · 파리 여행/assets",
      excerpt:
        "루브르(수·금 야간 개장)와 오르세(목 야간 개장)를 축으로 센강 좌안·우안을 묶어 이동 시간을 40% 줄이는 4박 5일 실전 동선 가이드입니다.",
      path: PARIS_GUIDE_PDF_PATH,
      page: 1,
      sourceRef: "파리_4박5일_미술관_동선_가이드.pdf · p.1",
      selectedForAi: true,
    },
    {
      id: "cit-test-4-img",
      kind: "image",
      title: "에펠탑_센강_노을.jpg",
      insertText: "![[에펠탑_센강_노을.jpg]]",
      meta: "볼트 JPG · 파리 여행/assets",
      excerpt:
        "비르아켐 다리와 트로카데로 광장 사이에서 일몰 직후 황금빛으로 물든 에펠탑과 센강 전경을 촬영한 현장 레퍼런스 이미지입니다.",
      path: PARIS_EIFFEL_IMG_PATH,
      selectedForAi: true,
    },
    {
      id: "cit-test-5-video",
      kind: "video",
      title: "센강_에펠탑_야경_클립.mp4",
      insertText: "![[센강_에펠탑_야경_클립.mp4]]",
      meta: "볼트 MP4 · 파리 여행/assets",
      excerpt:
        "매시 정각 5분간 반짝이는 에펠탑 화이트 스파클(White Sparkle) 야경과 바토무슈 유람선 야간 운행 구간을 담은 현장 영상 클립입니다.",
      path: PARIS_SEINE_VIDEO_PATH,
      selectedForAi: true,
    },
    {
      id: "cit-test-6-web",
      kind: "web",
      title: "마크다운(Markdown) — 위키백과",
      insertText: "[마크다운 — 위키백과](https://ko.wikipedia.org/wiki/%EB%A7%88%ED%81%AC%EB%8B%A4%EC%9A%B4)",
      meta: "외부 웹 링크 · ko.wikipedia.org",
      excerpt:
        "마크다운(Markdown)은 일반 텍스트 기반의 경량 마크업 언어로, 읽고 쓰기 쉬우며 HTML 등 다양한 문서 형식으로 변환할 수 있습니다.",
      url: "https://ko.wikipedia.org/wiki/%EB%A7%88%ED%81%AC%EB%8B%A4%EC%9A%B4",
      sourceRef: "https://ko.wikipedia.org/wiki/마크다운",
      selectedForAi: true,
    },
    {
      id: "cit-test-7-hl-pdf1",
      kind: "highlight",
      origin: "user",
      title: "루브르·오르세 야간 개장 동선 핵심 발췌",
      insertText: "> 루브르 수·금 야간 개장을 활용하면 대기 시간을 50% 이상 단축할 수 있다.",
      meta: "PDF 발췌 · p.1",
      excerpt:
        "루브르 박물관은 수요일과 금요일 밤 9시 45분까지 야간 개장을 운영하며, 오후 6시 이후 입장 시 낮 시간대 대비 대기 줄이 절반 이하로 줄어듭니다.",
      path: PARIS_GUIDE_PDF_PATH,
      page: 1,
      sourceRef: "파리_4박5일_미술관_동선_가이드.pdf · p.1",
      selectedForAi: true,
    },
    {
      id: "cit-test-8-hl-pdf2",
      kind: "highlight",
      origin: "ai",
      title: "레퍼런스 논문 핵심 방법론 발췌",
      insertText: "> 시각 자료와 텍스트 사료를 교차 대조해 시대적 맥락을 검증한다.",
      meta: "PDF 발췌 · 레퍼런스 논문.pdf · p.1",
      excerpt:
        "본 연구는 시각 자료의 도상학적 특징을 당대 문헌 기록과 교차 대조함으로써, 단일 텍스트 분석으로는 포착하기 어려운 문화적 맥락을 검증하는 방법론을 제시합니다.",
      path: "3. 자료/레퍼런스 논문.pdf",
      page: 1,
      sourceRef: "레퍼런스 논문.pdf · p.1",
      selectedForAi: true,
    },
    {
      id: "cit-test-9-hl-img",
      kind: "highlight",
      origin: "user",
      title: "마레지구 카페 크루아상 영역 캡처",
      insertText: "![[마레지구_카페_크루아상.jpg]]",
      meta: "이미지 발췌 · 마레지구_카페_크루아상.jpg",
      excerpt:
        "마레지구 골목 베이커리에서 오전 8시 30분 첫 배치로 구워낸 버터 크루아상과 에스프레소 플레이팅 구도 캡처입니다.",
      path: PARIS_MARAIS_IMG_PATH,
      sourceRef: "마레지구_카페_크루아상.jpg",
      selectedForAi: true,
    },
    {
      id: "cit-test-10-hl-outline",
      kind: "highlight",
      origin: "user",
      title: "파리 여행 개요 불릿 발췌",
      insertText: "> Day 1: 생제르맹 도착 → 센강 산책 → 에펠탑 야경",
      meta: "아웃라인 발췌 · 파리 여행 개요.outline",
      excerpt:
        "- Day 1: 샤를드골 공항 → 생제르맹 호텔 체크인 → 센강 노을 산책\n- Day 2: 오르세 미술관 오전 입장 → 마레지구 카페 투어",
      path: PARIS_OUTLINE_PATH,
      sourceRef: "파리 여행 개요.outline",
      selectedForAi: true,
    },
    {
      id: "cit-test-11-md2",
      kind: "note",
      title: "01. VibeDocStudio 기능 설명서 & 구현 현황 보고서.md",
      insertText: "[[01. VibeDocStudio 기능 설명서 & 구현 현황 보고서]]",
      meta: "볼트 MD · VibeDocStudio Docs",
      excerpt:
        "덮어쓰기 금지(Diff/제안), 허락한 Source만 읽기(RAG Scoping), 모든 문장 Citation 강제(검증)라는 3대 원칙과 현재 구현 완료율을 정리한 보고서입니다.",
      path: VIBE_DOCS_REPORT_PATH,
      selectedForAi: true,
    },
    {
      id: "cit-test-12-web2",
      kind: "web",
      title: "Jenni AI Documentation",
      insertText: "[Jenni AI Docs](https://docs.jenni.ai/)",
      meta: "외부 웹 링크 · docs.jenni.ai",
      excerpt:
        "AI 자동완성(Autocomplete), 라이브러리 PDF 업로드 및 채팅 인용, 인라인 출처 검증 기능을 설명하는 공식 문서입니다.",
      url: "https://docs.jenni.ai/",
      sourceRef: "https://docs.jenni.ai/",
      selectedForAi: true,
    },
  ];
}

export const CITATION_TEST_MD_CONTENT = `# 노트북LM 각주 · 출처 테스트 페이지

이 페이지는 **볼트 내 모든 확장자(\`.md\`, \`.outline\`, \`.pdf\`, \`.jpg\`, \`.mp4\`, 외부 웹 링크, 하이라이트 발췌)**를 NotebookLM 스타일 동그라미 각주와 페이지네이션으로 한 번에 테스트하기 위한 전용 샌드박스입니다.

각 번호 칩을 클릭하면 **출처 미리보기 팝오버**가 뜨고, 우측 하단 **\`소스 보기\`**를 누르면 오른쪽 분할 탭에 원본이 바로 열립니다.

---

## 1. 확장자별 단일 각주 테스트 (1개 출처)

- **Markdown (\`.md\`) 인용**: 자동 완성(Ghost Text)과 섹션 프롬프트 메모를 결합하면 초안 작성 속도와 근거 밀도를 동시에 높일 수 있습니다 [1].
- **Outliner (\`.outline\`) 인용**: 사용자는 사수(확정형), 에이전트는 신입(제안형)으로 역할을 나누어 \`.outline\`에서 \`.md\`로 단계적 승격을 진행합니다 [2].
- **PDF (\`.pdf\`) 인용**: 루브르와 오르세의 야간 개장 요일을 기준으로 동선을 짜면 이동 시간을 크게 절약할 수 있습니다 [3].
- **이미지 (\`.jpg\`) 인용**: 일몰 직후 비르아켐 다리 방향에서 바라본 에펠탑과 센강의 황금빛 실루엣이 가장 선명합니다 [4].
- **동영상 (\`.mp4\`) 인용**: 매시 정각 5분간 진행되는 화이트 스파클 야경은 유람선 갑판에서 촬영할 때 입체감이 살아납니다 [5].
- **외부 웹 링크 (\`https://\`) 인용**: NotebookLM은 사용자가 허용한 소스만을 기반으로 응답하고 모든 문장에 검증 가능한 인라인 각주를 붙입니다 [6].

---

## 2. 하이라이트 · 발췌 각주 테스트

- **PDF 페이지 발췌 (p.1)**: 수·금요일 오후 6시 이후 루브르에 입장하면 낮 시간대보다 대기 줄이 절반 이하로 줄어듭니다 [7].
- **PDF 논문 발췌 (AI 발췌)**: 시각 자료의 도상학적 특징과 당대 문헌 기록을 교차 대조하면 단일 텍스트 분석의 한계를 보완할 수 있습니다 [8].
- **이미지 영역 캡처 발췌**: 마레지구 베이커리의 첫 배치 크루아상과 에스프레소 구도를 오전 일정의 시각 자료로 연결합니다 [9].
- **아웃라인 불릿 발췌**: 첫날 도착 직후에는 무리한 미술관 일정 대신 센강 산책과 야경 감상으로 시차를 적응합니다 [10].

---

## 3. 복수 출처 각주 테스트 (2~5개 동그라미 나열)

- **2개 출처 (\`.md\` + \`.pdf\`)**: 기획 메모와 실전 동선 가이드를 결합해 초안의 설득력을 검증했습니다 [1, 3].
- **3개 출처 (\`.md\` + \`.outline\` + \`.jpg\`)**: 문서 구조와 시각 레퍼런스를 함께 묶어 섹션 개요를 구성했습니다 [1, 2, 4].
- **5개 출처 (한 페이지 최대 5개 표시)**: \`.md\`, \`.outline\`, \`.pdf\`, \`.jpg\`, \`.mp4\` 5가지 확장자를 모두 교차 참조해 멀티모달 근거를 확보했습니다 [1..5].

---

## 4. 대량 출처 인라인 페이지네이션 테스트 (\`1 2 3 4 5 ›\`)

- **12개 출처 (\`[1..12]\`)**: 이 문서의 라이브러리에 등록된 12개 전체 소스(원본 6종 + 발췌 4종 + 추가 문서/웹 2종)를 종합 검증한 결과입니다 [1..12].
- **36개 출처 (\`[1..36]\` — NotebookLM 36개 케이스 비교)**: 새롭게 제공해주신 소스 자료들을 모두 확인한 결과, 핵심 키워드는 총 36회 등장하며 \`1 2 3 4 5 ›\` 버튼으로 5개씩 넘겨보며 원하는 각주를 바로 확인할 수 있습니다 [1..36].

---

## 5. 기존 괄호형 인용 호환 테스트

- **PDF 페이지 괄호형**: 기존에 작성된 괄호 인용도 클릭 시 원문으로 바로 풀리지 않고 동그라미 각주로 깔끔하게 표시됩니다 (레퍼런스 논문, p.1).
- **학술 괄호형**: 이전 문서에서 가져온 논문 인용 표기도 동일하게 노트북LM 팝오버로 열립니다 (Gorin 외, 2025, p 3).
`;
