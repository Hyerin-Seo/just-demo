import { Vault } from "@just-demo/vault";

import referencePdf from "./sample-assets/reference-paper.pdf?inline";
import chimeWav from "./sample-assets/chime.wav?inline";
import { DEMO_ARTICLE_CONTENT, DEMO_ARTICLE_PATH } from "./jenni/useInlineGhost";
import { OBSIDIAN_DOCS_FILES } from "./jenni/obsidian-docs-sample";
import {
  VIBE_DOCS_OUTLINE_CONTENT,
  VIBE_DOCS_OUTLINE_PATH,
  VIBE_DOCS_REPORT_CONTENT,
  VIBE_DOCS_REPORT_PATH,
} from "./jenni/vibe-docs-report";

const DAY = 86_400_000;
const BASE = Date.UTC(2026, 11, 1, 9, 0, 0);

const diagram = `<svg xmlns="http://www.w3.org/2000/svg" width="560" height="200" viewBox="0 0 560 200">
<rect width="560" height="200" rx="12" fill="#f6f6f6"/>
<g font-family="sans-serif" font-size="14" text-anchor="middle">
<rect x="20" y="70" width="140" height="60" rx="8" fill="#ffffff" stroke="#8a5cf5" stroke-width="2"/><text x="90" y="105">Vault</text>
<rect x="210" y="70" width="140" height="60" rx="8" fill="#ffffff" stroke="#8a5cf5" stroke-width="2"/><text x="280" y="105">Editor</text>
<rect x="400" y="70" width="140" height="60" rx="8" fill="#8a5cf5"/><text x="470" y="105" fill="#fff">AI Assistant</text>
<path d="M160 100 H210 M350 100 H400" stroke="#5c5c5c" stroke-width="2"/></g></svg>`;

/** A valid Gaeddong Outliner file (`@vibe/outliner/dto` project format, version 1.0.0). */
const outline = JSON.stringify(
  {
    version: "1.0.0",
    id: "outline-toc",
    title: "목차",
    defaultView: "bullets",
    createdAt: BASE,
    updatedAt: BASE,
    rootNodes: [
      {
        id: "n-intro",
        text: "1. 들어가며",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          { id: "n-why", text: "왜 AI 문서 어시스턴트인가 — [[기획서]] 참고", children: [], createdAt: BASE, updatedAt: BASE },
          { id: "n-ref", text: "참고 자료 #outline", children: [], createdAt: BASE, updatedAt: BASE, file: { target: "3. 자료/레퍼런스 논문.pdf" } },
        ],
      },
      {
        id: "n-body",
        text: "2. 본론",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          { id: "n-todo1", text: "편집기 패리티 점검", nodeType: "todo", isCompleted: true, children: [], createdAt: BASE, updatedAt: BASE },
          { id: "n-todo2", text: "임베드 · 드래그앤드롭", nodeType: "todo", children: [], createdAt: BASE, updatedAt: BASE },
          { id: "n-todo3", text: "아웃라이너 붙이기", nodeType: "todo", children: [], createdAt: BASE, updatedAt: BASE },
        ],
      },
      { id: "n-end", text: "3. 맺으며", children: [], createdAt: BASE, updatedAt: BASE },
    ],
  },
  null,
  2,
);

const files: Array<[string, string, number?]> = [
  [VIBE_DOCS_OUTLINE_PATH, VIBE_DOCS_OUTLINE_CONTENT, BASE + 24 * DAY],
  [VIBE_DOCS_REPORT_PATH, VIBE_DOCS_REPORT_CONTENT, BASE + 25 * DAY],
  ...OBSIDIAN_DOCS_FILES.map(([p, c], i): [string, string, number] => [p, c, BASE + (16 + i) * DAY]),
  [DEMO_ARTICLE_PATH, DEMO_ARTICLE_CONTENT, BASE + 15 * DAY],
  [
    "Welcome.md",
    `---
tags:
  - demo
aliases:
  - Start here
status: draft
---
# Just Demo 볼트에 오신 것을 환영합니다

이 볼트는 **AI 문서 어시스턴트** 목업의 1단계, 즉 *옵시디언급 편집 환경*을 보여 줍니다.
왼쪽 파일 탐색기, 위의 탭, 이 편집기가 모두 옵시디언과 같은 방식으로 움직입니다.

## 바로 해 볼 것

- [ ] 왼쪽에서 [[기획서]]를 **Ctrl+클릭**해 새 탭으로 열기
- [ ] 탭을 끌어 오른쪽 가장자리에 놓아 화면 나누기
- [ ] 파일 이름을 **F2**로 바꾸고, 링크가 따라 바뀌는지 [[링크 테스트]]에서 확인
- [x] 볼트 열기

> [!tip] 단축키
> **Ctrl+O** 빠른 전환 · **Ctrl+P** 명령 팔레트 · **Ctrl+E** 읽기/편집 전환

## 문법 견본

==형광펜==, ~~취소선~~, \`인라인 코드\`, %%이 주석은 읽기 보기에서 숨겨집니다%%, #태그/하위태그
외부 링크: [Obsidian](https://obsidian.md) · 없는 노트로 가는 링크: [[아직 없는 노트]]
수식·다이어그램·각주·접히는 콜아웃은 [[고급 문법]], 이미지·PDF·소리·아웃라인 임베드는 [[임베드]]에 있습니다.
바탕화면의 파일을 탐색기 폴더나 편집 화면으로 끌어다 놓으면 볼트로 복사됩니다.

| 패키지 | 하는 일 |
| --- | --- |
| vault | 파일 · 폴더 · 링크 보존 이름 변경 |
| file-explorer | 트리 · 선택 · 드래그 |
| tab-layout | 탭 · 분할 · 도킹 |
| editor | 라이브 프리뷰 · 읽기 보기 |

\`\`\`ts
// 옵시디언처럼 코드 블록도 강조됩니다
export function greet(name: string) {
  return \`Hello, \${name}\`;
}
\`\`\`

---

![[구조도.svg]]
`,
    0,
  ],
  [
    "1. 프로젝트/AI 문서 어시스턴트/기획서.md",
    `---
tags:
  - 기획
owner: "[[Rin]]"
due: 2027-02-03
---
# AI 문서 어시스턴트 기획서

## 목표
제니 AI처럼 **쓰는 흐름을 끊지 않는** 문서 어시스턴트를 만든다. 1단계는 편집 환경이다. 참고: [[제니 AI 기능 메모]]

## 범위
1. 볼트 · 파일 탐색기 · 탭 레이아웃 · 편집기 (옵시디언 90%)
2. AI 자동 완성 · 섹션 프롬프트 · 참고 자료
3. 내보내기

## 요구사항
자세한 내용은 [[요구사항#편집기]] 참고.

> [!warning] 목업입니다
> AI 응답은 실제가 아니어도 됩니다. 화면 상호작용이 핵심입니다.

## 일정
- [x] 기준선 계측 (옵시디언 1.15 CSS)
- [ ] 패키지 4종 구현
  - [x] vault
  - [x] file-explorer
  - [ ] AI 패널
- [ ] 같은 데이터로 나란히 비교
`,
    1,
  ],
  [
    "1. 프로젝트/AI 문서 어시스턴트/요구사항.md",
    `# 요구사항

## 볼트
- 폴더 기반, 파일이 1급 시민
- 이름을 바꾸면 링크가 따라 바뀐다

## 파일 탐색기
- 옵시디언 트리 UX 그대로: 접기, 정렬, 다중 선택(Alt+클릭), 드래그 이동

## 탭 레이아웃
- 여러 파일을 동시에 열고 나란히 보기
- 탭을 끌어서 상하좌우로 도킹

## 편집기
- 라이브 프리뷰 / 소스 모드 / 읽기 보기
- \`[[\` 입력 시 노트 자동 완성
- 체크박스, 콜아웃, 표, 임베드

Back to [[기획서]].
`,
    2,
  ],
  [
    "1. 프로젝트/AI 문서 어시스턴트/회의록/2026-12-17 킥오프.md",
    `# 2026-12-17 킥오프

참석: Rin, 민규
관련: [[기획서]] · [[요구사항]]

## 결정
- 1단계는 옵시디언 기능을 90% 이상 따라 만든다
- "90%"는 **기능 체크리스트 점수**로 판단한다

## 할 일
- [ ] 체크리스트 채점표 만들기 #todo
- [ ] 샘플 볼트 준비 #todo
`,
    3,
  ],
  [
    "2. 관리 영역/글쓰기 원칙.md",
    `# 글쓰기 원칙

1. 독자가 "그래서?"라고 묻지 않게 쓴다
2. 한 문단에 한 생각
3. 숫자는 출처와 함께

> 좋은 글은 고쳐 쓴 글이다.

#원칙
`,
    5,
  ],
  [
    "3. 자료/제니 AI 기능 메모.md",
    `---
source: https://docs.jenni.ai/
tags:
  - 레퍼런스
---
# 제니 AI 기능 메모

- 자동 완성: 문단 끝에서 회색 고스트 텍스트 제안, → 키로 수락
- 섹션 프롬프트: 제목(H2)마다 메모를 달고 생성
- 참고 자료: PDF를 올리고 인용

[[기획서]]에서 2단계 범위로 정리함.
`,
    6,
  ],
  [
    "3. 자료/옵시디언 단축키.md",
    `# 옵시디언 단축키

| 동작 | 단축키 |
| --- | --- |
| 빠른 전환 | Ctrl+O |
| 명령 팔레트 | Ctrl+P |
| 읽기/편집 전환 | Ctrl+E |
| 굵게 | Ctrl+B |
| 체크박스 토글 | Ctrl+Enter |
| 탭 닫기 | Ctrl+W (브라우저에서는 Alt+W) |
| 닫은 탭 다시 열기 | Ctrl+Shift+T (브라우저에서는 Alt+Shift+T) |

탐색기: 방향키로 이동, F2 이름 바꾸기, Delete 삭제, Alt+클릭 다중 선택.
`,
    7,
  ],
  ["3. 자료/이미지/구조도.svg", diagram, 4],
  ["3. 자료/아웃라인/목차.outline", outline, 8],
  ["3. 자료/보드.canvas", JSON.stringify({ nodes: [{ id: "a", type: "text", text: "Vault", x: 0, y: 0, width: 200, height: 60 }], edges: [] }, null, 2), 9],
  ["3. 자료/레퍼런스 논문.pdf", referencePdf, 9],
  ["3. 자료/소리/알림음.wav", chimeWav, 9],
  [
    "임베드.md",
    `# 임베드

옵시디언의 \`![[ ]]\` 임베드를 모았습니다. 편집 화면에서는 블록 오른쪽 위 \`</>\` 를 누르면 원문이 열립니다.

## 노트와 제목, 블록
![[요구사항#파일 탐색기]]

블록 하나만 가져오기: ![[임베드#^quote-block]]

> 임베드는 원본이 바뀌면 같이 바뀝니다. ^quote-block

- 목록도 블록으로 가져올 수 있습니다
- 목록 아래 줄에 아이디를 붙입니다

^list-block

![[임베드#^list-block]]

## 이미지 (크기 지정)
![[구조도.svg|240]]

## PDF (2쪽, 높이 400)
![[레퍼런스 논문.pdf#page=2&height=400]]

## 소리
![[알림음.wav]]

## 캔버스
![[보드.canvas]]

## 아웃라인
![[목차.outline]]

\`\`\`vibe-outline
file: 목차.outline
view: board
height: 360px
\`\`\`

## 검색 결과
\`\`\`query
요구사항
\`\`\`

## 없는 파일
![[아직 없는 노트]]

## 바로 가는 링크
- PDF 3쪽 열기: [[레퍼런스 논문.pdf#page=3]]
- PDF에서 고른 글: [[레퍼런스 논문.pdf#page=2&selection=3,0,4,10|레퍼런스 논문, page 2]]
- 아웃라인 불릿으로 줌인: [[목차.outline#n-body|목차 › 2. 본론]]
- 블록으로 이동: [[임베드#^quote-block]]
`,
    10,
  ],
  [
    "4. 보관/아주 긴 파일 이름으로 말줄임 처리를 확인하는 오래된 메모 2025 버전.md",
    "# 오래된 메모\n\n긴 이름이 탐색기와 탭에서 말줄임(…)으로 잘리는지 확인합니다.\n",
    20,
  ],
  [
    "고급 문법.md",
    `# 고급 문법

## 수식
인라인 수식 $E = mc^2$ 과 블록 수식:

$$
\\int_0^1 x^2 \\, dx = \\frac{1}{3}
$$

## 다이어그램

\`\`\`mermaid
flowchart LR
  A[볼트] --> B[편집기]
  B --> C{AI 어시스턴트}
  C -->|제안| B
\`\`\`

## 각주
옵시디언은 각주를 지원합니다[^1]. 이름을 붙인 각주도 됩니다[^note].

[^1]: 읽기 보기에서 문서 끝에 모여 보입니다.
[^note]: 이름은 번호로 바뀌어 표시됩니다.

## 접히는 콜아웃

> [!example]- 펼쳐 보기
> 제목 옆 화살표나 접기 표시를 누르면 열립니다.
> 접힌 상태로 시작합니다.

> [!question]+ 열린 채로 시작
> \`+\` 는 펼친 상태로 시작합니다.
`,
    9,
  ],
  [
    "링크 테스트.md",
    `# 링크 테스트

이 노트의 링크는 대상 파일 이름이 바뀌면 자동으로 고쳐집니다.

- 위키링크: [[기획서]]
- 제목 링크: [[요구사항#파일 탐색기]]
- 별칭: [[글쓰기 원칙|원칙 보기]]
- 마크다운 링크: [요구사항](1.%20프로젝트/AI%20문서%20어시스턴트/요구사항.md)

![[요구사항]]
`,
    10,
  ],
  ["Rin.md", "# Rin\n\n기획 담당. [[기획서]]의 owner.\n", 11],
  ["Daily/2026-12-16.md", "# 2026-12-16\n\n- 옵시디언 CSS 토큰 추출\n- [[기획서]] 초안\n", 12],
  ["Daily/2026-12-17.md", "# 2026-12-17\n\n- [[2026-12-17 킥오프]]\n- 패키지 구현 시작\n", 13],
];

export function buildSampleVault(): Vault {
  let clock = BASE;
  let seeding = true;
  // Seed with staggered dates (so time-based sorting has something to show), then use the real clock.
  const v = new Vault({ name: "Just Demo", clock: () => (seeding ? clock : Date.now()) });
  for (const [path, content, day = 0] of files) {
    clock = BASE + day * DAY;
    v.create(path, content);
  }
  v.createFolder("2. 관리 영역/빈 폴더");
  seeding = false;
  return v;
}
