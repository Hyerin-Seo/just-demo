import type { PdfHighlightMark } from "./doc-library-store";
import {
  PARIS_EIFFEL_IMG_PATH,
  PARIS_GUIDE_PDF_PATH,
  PARIS_MARAIS_IMG_PATH,
  PARIS_OUTLINE_PATH,
  PARIS_SEINE_VIDEO_PATH,
} from "./paris-travel-seed";
import { OUTLINE_TEST_PATH } from "./citation-test-seed";

export const READWISE_TEST_MD_PATH = "Readwise 하이라이트 테스트.md";
export const FABRIC_TEST_MD_PATH = "Fabric 셀프-오거나이징 테스트.md";

export const FABRIC_TEST_MD_CONTENT = `# Fabric 셀프-오거나이징 AI 테스트 페이지

> [!tip] 수동 태그 0개 · 던지면 AI가 알아서 정리·연결·합성하는 흐름 체험 가이드
> 1. **좌측 사이드바 5번째 탭(형광펜 아이콘 · \`Fabric 수집함\`)** 을 열어보세요!
> 2. **1초 퀵 캡처**: 상단 입력창에 태그 없이 메모·링크를 치고 Enter를 누르거나 **🎤 마이크(음성 받아쓰기)** 를 눌러보세요 → AI가 \`여행 · 동선\`, \`시각 레퍼런스\`, \`제품 · 리서치\` 등 스페이스로 **자동 분류**합니다.
> 3. **자연어 스마트 검색 & 비주얼 그리드**: 검색창에 \`파리 야간\`, \`사진\`, \`영상\`, \`음성\`을 눌러보거나, 우측 상단 **그리드 아이콘**으로 Mymind/Cosmos 스타일 비주얼 카드 뷰를 확인하세요.
> 4. **관련 자료 자동 연결 (Sublime × Anara)**: 아무 카드의 **\`관련 연결\`** 버튼을 누르면 AI가 볼트 내 관련 문서·하이라이트를 자동으로 찾아주며, 클릭 시 우측 분할 탭으로 바로 열립니다.
> 5. **다중 선택 → 글쓰기 합성 (Kortex × Jenni)**: 카드 왼쪽 체크박스를 2~3개 체크한 뒤 하단 바에서 **\`초안 삽입\`** · **\`아웃라인\`** · **\`AI 분석\`** 을 눌러보세요!
> 6. **AI 채팅 \`@\` 소환**: 우측 AI 채팅 입력창에 \`@\`를 입력하면 저장된 Fabric 하이라이트·클립이 바로 떠서 인라인 칩으로 소환됩니다.

---

## 1. 이 문서(.md)에서 태그 없이 하이라이트 테스트

아래 문장을 **드래그 → \`하이라이트\`** 눌러보세요! 수동 태그 입력 없이 **\`자동 분류: 스페이스 · 관련 자료 N건 연결됨\`** 배지와 초슬림 팝오버(**메모 \`N\` · 연결 \`R\` · AI 요약 · ★**)가 바로 뜹니다.

- Fabric의 핵심 철학은 **무구조 수집(Capture without structure)** 입니다. 사람이 폴더와 태그를 관리하는 대신, 백그라운드 AI가 맥락을 읽어 자동으로 스페이스를 묶고 관련 자료를 연결합니다.
- 루브르 박물관 수·금 야간 개장과 센강 크루즈 일몰 타임랩스를 함께 엮으면 파리 Day 1 핵심 스토리보드가 완성됩니다.

---

## 2. 멀티모달 자료 임베드 (PDF · 이미지 · 영상 · 아웃라인)

각 링크를 \`Ctrl+클릭\`해 분할 탭으로 열고, 상단 **\`자동 하이라이트\`** · **\`노트북\`** · **8방향 영역 리사이즈** · **\`H\` 영상 프레임 캡처**를 바로 테스트해 보세요.

### PDF ([[${PARIS_GUIDE_PDF_PATH}]])
![[${PARIS_GUIDE_PDF_PATH}]]

### 이미지 ([[${PARIS_EIFFEL_IMG_PATH}]] · [[${PARIS_MARAIS_IMG_PATH}]])
![[${PARIS_EIFFEL_IMG_PATH}]]

### 동영상 ([[${PARIS_SEINE_VIDEO_PATH}]])
![[${PARIS_SEINE_VIDEO_PATH}]]

### 아웃라인 ([[${OUTLINE_TEST_PATH}]])
![[${OUTLINE_TEST_PATH}]]
`;

export const READWISE_TEST_MD_CONTENT = `# Readwise 하이라이트 테스트 페이지

이 페이지는 **Readwise 공식 하이라이트 스펙**(\`docs.readwise.io/highlights/docs\`)의 모든 기능을 **한 페이지에서 바로 확인·체험**할 수 있도록 만든 샌드박스입니다.

> [!tip] 10초 만에 전체 기능 확인하기
> 1. **좌측 사이드바 5번째 탭(형광펜 아이콘)** 을 눌러보세요 → 아래 PDF · 이미지 · 영상 · 아웃라인 · 웹 · 문서에 미리 심어둔 **Readwise 하이라이트 전체**가 한눈에 보입니다!
> 2. 상단 필터에서 **색상 / 즐겨찾기(★) / 태그(\`#핵심\`, \`.h1\`, \`.c1\`) / 병합 보기**를 눌러보고, 우측 상단 **다운로드(마크다운 복사)** 버튼으로 Obsidian 마크다운 내보내기를 확인하세요.
> 3. 아래 **임베드 및 링크**를 클릭(\`Ctrl+클릭\`으로 분할 탭 열기)해서 각 파일의 우측 **\`노트북 (Shift+1)\`** 과 **\`자동 하이라이트 (Shift+H)\`**, **\`N\`(메모) / \`T\`(태그) / \`H\`(하이라이트)** 단축키를 바로 써보세요!

---

## 1. 이 문서(.md)에서 바로 하이라이트 테스트

아래 문장 아무 곳이나 **드래그한 뒤 \`발췌\`** 를 눌러보세요! **Readwise 하이라이트 팝오버**가 바로 뜨면서 4색 변경, **\`N\` 메모(\`.h1\`, \`.c1\`, \`#태그\` 자동 인식)**, **\`T\` 태그**, **\`F\` 즐겨찾기**, **Ghostreader AI**를 바로 실행할 수 있습니다.

- Readwise의 핵심은 읽는 흐름을 끊지 않고 **드래그 즉시 하이라이트(Auto-Highlight)** 하고, 메모에 \`.h1\`(제목)이나 \`.c1\`/\`.c2\`(문장 병합) 같은 **액션 태그**를 적어 자동으로 구조화하는 것입니다.
- 서로 떨어진 두 문장에 각각 \`.c1\`, \`.c2\` 태그를 붙이면 노트북과 마크다운 내보내기에서 \`…\`(말줄임표)로 자연스럽게 이어진 하나의 인용문으로 합쳐집니다.

---

## 2. PDF 하이라이트 & 노트북 테스트 (\`.h1\`, \`.c1+.c2\`, \`Shift+H\`, \`Shift+1\`)

- 분할 탭으로 열기: [[${PARIS_GUIDE_PDF_PATH}]] (이미 **\`.h1\` 목차 + \`.c1+.c2\` 병합 + Ghostreader 요약 + 즐겨찾기** 하이라이트 4건이 저장되어 있습니다!)
- PDF를 연 뒤 상단 툴바에서 **\`자동 하이라이트\`(\`Shift+H\`)** 와 **\`노트북\`(\`Shift+1\`)** 을 눌러보세요.

![[${PARIS_GUIDE_PDF_PATH}]]

---

## 3. 이미지 영역 하이라이트 & 8방향 크기 재조정 테스트

- 분할 탭으로 열기: [[${PARIS_EIFFEL_IMG_PATH}]] · [[${PARIS_MARAIS_IMG_PATH}]]
- 이미지를 열면 **이미 저장된 영역 하이라이트 박스**가 표시되며, 모서리 핸들로 크기를 재조정하거나 클릭해 **메모(\`N\`) · 태그(\`T\`) · 코멘트 · Ghostreader AI**를 바로 쓸 수 있습니다.

![[${PARIS_EIFFEL_IMG_PATH}]]

![[${PARIS_MARAIS_IMG_PATH}]]

---

## 4. 동영상 타임스탬프 하이라이트 (\`H\` 키 & 클릭 시점 이동)

- 분할 탭으로 열기: [[${PARIS_SEINE_VIDEO_PATH}]]
- 재생 중 **\`H\` 키** 또는 **\`프레임 하이라이트 (H)\`** 버튼을 누르면 현재 프레임과 타임스탬프가 영구 저장됩니다. 우측 **\`노트북\`** 에서 미리 저장된 \`00:02\`, \`00:06\` 하이라이트를 클릭하면 해당 시점으로 즉시 점프합니다.

![[${PARIS_SEINE_VIDEO_PATH}]]

---

## 5. 아웃라인(.outline) 임베드 & 발췌 하이라이트 테스트

- 분할 탭으로 열기: [[${OUTLINE_TEST_PATH}]] · [[${PARIS_OUTLINE_PATH}]]
- 아래 임베드된 아웃라인 또는 분할 탭에서 불릿 텍스트를 드래그 → **\`발췌\`** 를 누르면 글로벌 Readwise 하이라이트 목록에 자동 동기화됩니다.

![[${OUTLINE_TEST_PATH}]]

---

## 6. 웹 뷰어 하이라이트 테스트

- 웹 링크 클릭 시 우측 웹 뷰어에서 열리며, 상단 형광펜 아이콘으로 **발췌 + 메모/액션태그** 저장 및 우측 **\`노트북\`** 확인이 가능합니다:
  - [Readwise 공식 하이라이트 문서](https://docs.readwise.io/highlights/docs)
`;

const BASE_TIME = 1798690000000;

/** Pre-seeded Readwise highlights across ALL 6 formats (PDF, Image, Video, Outline, Web, MD). */
export const READWISE_SEED_HIGHLIGHTS: PdfHighlightMark[] = [
  // 1. PDF — .h1 Heading Action Tag (auto-creates TOC in Notebook!)
  {
    id: "rw-seed-pdf-h1",
    pdfPath: PARIS_GUIDE_PDF_PATH,
    page: 1,
    rects: [{ leftPct: 8, topPct: 12, widthPct: 68, heightPct: 4.5 }],
    color: "yellow",
    mediaKind: "pdf",
    title: "1. 파리 야간 미술관 동선 핵심",
    excerpt: "1. 파리 미술관 야간 개장 및 대기 시간 최소화 전략",
    tags: [".h1"],
    createdAt: BASE_TIME + 1000,
  },
  // 2. PDF — .c1 Concatenation part 1
  {
    id: "rw-seed-pdf-c1",
    pdfPath: PARIS_GUIDE_PDF_PATH,
    page: 1,
    rects: [{ leftPct: 8, topPct: 22, widthPct: 82, heightPct: 5 }],
    color: "yellow",
    mediaKind: "pdf",
    title: "루브르 수·금 야간 개장 (.c1)",
    excerpt: "루브르 박물관은 수요일과 금요일 오후 6시 이후 야간 개장을 운영한다.",
    note: "서론 핵심 근거 첫 문장",
    tags: [".c1", "핵심", "인용"],
    favorited: true,
    createdAt: BASE_TIME + 2000,
  },
  // 3. PDF — .c2 Concatenation part 2 (automatically merges with .c1 using ` … `!)
  {
    id: "rw-seed-pdf-c2",
    pdfPath: PARIS_GUIDE_PDF_PATH,
    page: 1,
    rects: [{ leftPct: 8, topPct: 33, widthPct: 79, heightPct: 5 }],
    color: "yellow",
    mediaKind: "pdf",
    title: "야간 입장 대기 시간 절반 (.c2)",
    excerpt: "이 시간대에 입장하면 낮 시간대 대비 대기 줄이 절반 이하로 줄어들어 쾌적하게 관람할 수 있다.",
    note: "앞 문장(.c1)과 자동 병합되어 하나의 인용문으로 합쳐짐",
    tags: [".c2", "동선"],
    createdAt: BASE_TIME + 3000,
  },
  // 4. PDF — Blue highlight with Ghostreader Q&A (.qa)
  {
    id: "rw-seed-pdf-qa",
    pdfPath: PARIS_GUIDE_PDF_PATH,
    page: 1,
    rects: [{ leftPct: 8, topPct: 46, widthPct: 75, heightPct: 5.5 }],
    color: "blue",
    mediaKind: "pdf",
    title: "오르세 목요일 야간 전략",
    excerpt: "오르세 미술관은 목요일 저녁 9시 45분까지 개방하며, 5층 인상주의 갤러리를 먼저 관람하는 역순 동선이 효율적이다.",
    note: "블로그 Day 2 일정에 바로 인용",
    tags: ["인용", ".qa"],
    ghostreaderNote:
      "[Ghostreader Q&A]\nQ: 오르세 미술관 관람 시 가장 효율적인 동선은?\nA: 목요일 야간 개장 시간대에 5층 인상주의 갤러리부터 역순으로 내려오는 동선입니다.",
    createdAt: BASE_TIME + 4000,
  },
  // 5. Image — Resizable area highlight box on Eiffel Tower night photo
  {
    id: "rw-seed-img-eiffel",
    pdfPath: PARIS_EIFFEL_IMG_PATH,
    page: 1,
    rects: [{ leftPct: 24, topPct: 18, widthPct: 46, heightPct: 52 }],
    color: "pink",
    mediaKind: "image",
    title: "에펠탑 화이트 스파클링 구도 영역",
    excerpt: "일몰 직후 비르아켐 다리에서 포착한 에펠탑 야경 구도 — 메인 커버 이미지 후보",
    note: "모서리 핸들을 드래그해 영역 크기를 재조정해 보세요!",
    tags: ["시각자료", "핵심"],
    favorited: true,
    createdAt: BASE_TIME + 5000,
  },
  // 6. Image — Second area highlight on Marais bakery photo
  {
    id: "rw-seed-img-marais",
    pdfPath: PARIS_MARAIS_IMG_PATH,
    page: 1,
    rects: [{ leftPct: 18, topPct: 28, widthPct: 58, heightPct: 48 }],
    color: "green",
    mediaKind: "image",
    title: "마레지구 베이커리 크루아상 영역",
    excerpt: "오전 8시 첫 배치 크루아상과 에스프레소 플레이팅 디테일",
    note: "Day 1 오전 카페 섹션 삽화용",
    tags: ["시각자료", "사례"],
    createdAt: BASE_TIME + 6000,
  },
  // 7. Video — Timestamp highlight 00:02
  {
    id: "rw-seed-vid-1",
    pdfPath: PARIS_SEINE_VIDEO_PATH,
    page: 1,
    rects: [],
    color: "green",
    mediaKind: "video",
    timestampSec: 2,
    timestampLabel: "00:02",
    title: "센강 크루즈 일몰 시작 (00:02)",
    excerpt: "00:02 구간 — 노을빛이 센강 수면에 반사되기 시작하는 도입부 장면",
    note: "노트북에서 이 카드를 클릭하면 영상이 00:02로 바로 이동합니다.",
    tags: ["영상장면", "핵심"],
    createdAt: BASE_TIME + 7000,
  },
  // 8. Video — Timestamp highlight 00:06
  {
    id: "rw-seed-vid-2",
    pdfPath: PARIS_SEINE_VIDEO_PATH,
    page: 1,
    rects: [],
    color: "blue",
    mediaKind: "video",
    timestampSec: 6,
    timestampLabel: "00:06",
    title: "정각 에펠탑 점등 하이라이트 (00:06)",
    excerpt: "00:06 구간 — 매시 정각 5분간 반짝이는 화이트 스파클링 피크 타임",
    note: "영상 재생 중 H 키를 누르면 새 시점이 즉시 추가됩니다.",
    tags: ["영상장면", "인용"],
    favorited: true,
    createdAt: BASE_TIME + 8000,
  },
  // 9. Outline — Highlight from .outline
  {
    id: "rw-seed-outline-1",
    pdfPath: OUTLINE_TEST_PATH,
    page: 1,
    rects: [],
    color: "yellow",
    mediaKind: "doc",
    title: "아웃라인 불릿 핵심 발췌",
    excerpt: "루브르 수·금 야간 개장을 활용하면 대기 줄이 절반 이하로 줄어듭니다",
    note: "아웃라인 뼈대에서 바로 발췌한 근거 문장",
    tags: ["아웃라인", "핵심"],
    createdAt: BASE_TIME + 9000,
  },
  // 10. Web — Highlight from Readwise Docs URL
  {
    id: "rw-seed-web-1",
    pdfPath: "https://docs.readwise.io/highlights/docs",
    page: 1,
    rects: [],
    color: "pink",
    mediaKind: "web",
    url: "https://docs.readwise.io/highlights/docs",
    title: "Readwise Inline Tagging 공식 스펙",
    excerpt: "Action tags starting with a period (.h1, .h2, .c1, .c2) automatically structure headings and concatenate non-adjacent highlights.",
    note: "웹 뷰어 발췌 + 인라인 태그 테스트 예시",
    tags: ["Readwise", "스펙"],
    ghostreaderNote:
      "[Ghostreader 요약] 마침표(.)로 시작하는 액션 태그(.h1, .c1 등)를 메모에 적으면 목차 생성과 분리 문장 병합이 자동으로 수행됩니다.",
    createdAt: BASE_TIME + 10000,
  },
  // 11. Fabric Voice-to-Text Quick Capture sample
  {
    id: "rw-seed-voice-1",
    pdfPath: "음성 메모 (Fabric)",
    page: 1,
    rects: [],
    color: "green",
    mediaKind: "voice",
    title: "음성 받아쓰기 · 파리 야간 동선 아이디어",
    excerpt: "파리 첫날은 루브르 야간 개장으로 대기 줄을 줄이고, 끝나자마자 센강 크루즈로 넘어가면 에펠탑 정각 점등을 딱 맞출 수 있겠다.",
    aiSpace: "여행 · 동선",
    createdAt: BASE_TIME + 11000,
  },
  // 12. Fabric Quick Note sample
  {
    id: "rw-seed-note-1",
    pdfPath: "빠른 메모 (Fabric)",
    page: 1,
    rects: [],
    color: "blue",
    mediaKind: "note",
    title: "Fabric No-Tag 제품 컨셉 메모",
    excerpt: "AI 시대에 사용자가 수동으로 태그를 달 필요가 없다. 던져놓으면 AI가 스페이스로 자동 묶어주고, 글 쓸 때 @로 바로 소환되는 게 핵심.",
    aiSpace: "제품 · 리서치",
    favorited: true,
    createdAt: BASE_TIME + 12000,
  },
];

export const READWISE_SEED_DOC_NOTES: Record<string, string> = {
  [PARIS_GUIDE_PDF_PATH]:
    "파리 현지 가이드 PDF 전체 요약: 수/금 루브르, 목 오르세 야간 개장을 축으로 일정을 짜면 대기 시간을 50% 이상 줄일 수 있음.",
  [READWISE_TEST_MD_PATH]:
    "Readwise 테스트 페이지 전체 노트 (Shift+N으로 열기) — PDF, 이미지, 영상, 아웃라인, 웹 하이라이트가 모두 통합 동작합니다.",
};
