import type { CommentThread } from "./comments-store";
import type { DocLibraryItem } from "./doc-library-store";
import type { DocNotesState } from "./doc-notes-store";
import type { CitationItem } from "./types";

export const VIBE_DOCS_FOLDER = "VibeDocStudio Docs";
export const VIBE_DOCS_OUTLINE_PATH = `${VIBE_DOCS_FOLDER}/00. 2027.02.03 출시 구현 현황 아웃라인.outline`;
export const VIBE_DOCS_REPORT_PATH = `${VIBE_DOCS_FOLDER}/01. VibeDocStudio 기능 설명서 & 구현 현황 보고서.md`;

const BASE = Date.UTC(2026, 11, 22, 15, 0, 0);

/**
 * Master `.outline` scaffold (valid `@vibe/outliner/dto` v1.0.0)
 * summarizing implemented vs. remaining features for the 2027.02.03 launch.
 */
export const VIBE_DOCS_OUTLINE_CONTENT = JSON.stringify(
  {
    version: "1.0.0",
    id: "vibe-docs-launch-outline-2027",
    title: "2027.02.03 출시 구현 현황 아웃라인",
    defaultView: "bullets",
    createdAt: BASE,
    updatedAt: BASE,
    rootNodes: [
      {
        id: "vd-1",
        text: "1. 제품 정체성 & 설계 3원칙",
        note: "사수(사용자, 확정형) – 신입(에이전트, 제안형) 컨펌 게이트와 3대 레퍼런스(Obsidian · VS Code/Cursor · Jenni AI) 역할 분담 정리",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "vd-1-1",
            text: "한 줄 정의: .outline 뼈대 → .md 완성 과정에서 Diff·출처·매니저로 통제하는 마크다운 문서 IDE",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-1-2",
            text: "사수–신입 3대 원칙: ① 덮어쓰기 금지(Diff/제안) ② 허락한 SOURCE만 읽기 ③ 모든 문장 CITATION 강제",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-1-3",
            text: "레퍼런스 역할 분담: Obsidian(볼트/편집기 90% 이식) · Cursor/VS Code(컨텍스트/Diff) · Jenni/Figma/Type.ai(디렉팅·코멘트·노트)",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
      {
        id: "vd-2",
        text: "2. 한눈에 보는 구현 현황 대시보드 (진척도 요약)",
        note: "현재 목업(just-demo) 기준 영역별 구현 완료율 및 패키지 6종 + Jenni/Figma/Type.ai UI 레이어 현황",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "vd-2-1",
            text: "기반 워크스페이스 (Vault · Explorer · Tab/Split · Live Preview · Outliner) — 구현 완료 (~95%)",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-2-2",
            text: "AI 글쓰기 & 3대 매니저 협업 UI (Ghost Text · AI Edit · Comments · Library · Notes · PDF 캡처) — 목업 구현 완료 (~85%)",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-2-3",
            text: "GitBook형 전/후 Diff 뷰어 · 미니맵 변동 마커 · .outline 노드별 [생성] & 소스 바인딩 — 부분/미구현 (~30%)",
            nodeType: "todo",
            isCompleted: false,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-2-4",
            text: "2-Kernel · Contracts · Runtime(FastAPI/ADK/ACP) · 실제 LLM/MCP 연동 — 미구현 (별도 엔진 트랙)",
            nodeType: "todo",
            isCompleted: false,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
      {
        id: "vd-3",
        text: "3. 구현 완료 기능 상세 (실제 동작 & 설명서)",
        note: "지금 바로 이 앱에서 클릭하고 테스트할 수 있는 구현 완료 기능 총정리",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "vd-3-1",
            text: "3.1 작업 공간 코어: Vault(IndexedDB 대용량 저장 · 멀티 볼트) · File Explorer · 이진 분할 Tab Layout · 내장 Web Viewer",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-3-2",
            text: "3.2 에디터 & 스캐폴드: Live Preview/Source/Reading · 양방향 Markdown↔Outliner Scaffold 동기화 · Section Zoom · Workflowy Mirror · 블록 핸들(+/⋮⋮/✨) & / 메뉴",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-3-3",
            text: "3.3 AI 글쓰기 & 인라인 UX: AI 이어쓰기(Ghost Text, Alt+\\) · 드래그 AI 편집(See Edits 인라인 Diff & 실행 취소) · 하단 플로팅 AI 바 · 우측 AI 채팅 & 5종 검토",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-3-4",
            text: "3.4 3대 매니저 & 출처/노트/PDF: Figma형 Comments 스레드(리서치·레퍼런스·리소스 매니저, @멘션, 채택 ON/OFF, 근거 카드) · 문서별 Library & 인용 팝오버 · Type.ai형 Notes 양방향 연동 · PDF 영역 캡처",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
      {
        id: "vd-4",
        text: "4. 미구현 · 부분 구현 갭 분석 (출시 전 잔여 과제)",
        note: "2단계 바이브코딩 로드맵(S1~S5), 마스터 체크리스트(18영역 277항목), OOUX 7객체, 2-Kernel PoC 대비 미구현 항목",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "vd-4-1",
            text: "4.1 로드맵 S1~S4 잔여: Split/Inline Hunk Diff 뷰어 · 문서 미니맵 & 스크롤바 빨강/초록 마커 · 비개발자 시안(Branch)/스냅샷 · .outline 노드별 [생성] 버튼 & 소스 바인딩",
            nodeType: "todo",
            isCompleted: false,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-4-2",
            text: "4.2 OOUX · AX 18영역 미구현: 실행 전 되묻기(Clarification) · 계획 승인 게이트 · 검사 강도 조절 · baseHash 충돌 감지 · SlotFillState(잠금/확인됨) · ConsensusCard 합의 고정",
            nodeType: "todo",
            isCompleted: false,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-4-3",
            text: "4.3 백엔드 & 엔진 트랙: Workbench/Agent 2-Kernel · Contracts TCK · FastAPI + Google ADK/ACP 드라이버 · 실제 LLM 스트리밍 & 웹/학술 검색 · POC-03 웹 크롤러",
            nodeType: "todo",
            isCompleted: false,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-4-4",
            text: "4.4 대량 작업 & 마무리 안전망: TOOLKIT 템플릿 팩 · Base 표 일괄 적용(Batch) · 내보내기(DOCX/PDF/LaTeX) 전 미확인 인용·검토 대기 경고 게이트",
            nodeType: "todo",
            isCompleted: false,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
      {
        id: "vd-5",
        text: "5. 이 페이지에서 바로 눌러보는 기능 체험 가이드",
        note: "좌측 패널 · 중앙 에디터 · 우측 패널 기능을 한 페이지에서 3분 만에 직접 눌러보는 인터랙티브 시나리오",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "vd-5-1",
            text: "좌측 패널 체험: Interactive Graph 클릭 · Outline 드래그로 섹션 이동 · Library 호버 하이라이트 · Notes 수정 및 AI 채팅 자동 업데이트",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-5-2",
            text: "중앙 에디터 체험: 인용 칩 클릭 · 외부 링크로 Web Viewer 분할 열기 · 문장 드래그 → AI 편집(See Edits) · 블록 핸들(+/⋮⋮/✨) & / 메뉴",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "vd-5-3",
            text: "우측 패널 체험: Comments 스레드에서 @리서치/레퍼런스/리소스 매니저 호출 · 채택 ON/OFF 토글 · 근거 카드 원문 열기 · AI 채팅/검토 탭 전환",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
      {
        id: "vd-6",
        text: "6. ✨ AI 이어쓰기 체험 존",
        note: "빈 줄에 커서를 두고 Alt+\\ 또는 상단 [AI 이어쓰기] 버튼을 눌러 Ghost Text 수락(Tab/→) 및 제안 다듬기를 바로 체험",
        createdAt: BASE,
        updatedAt: BASE,
        children: [],
      },
      {
        id: "vd-7",
        text: "7. 다음 스프린트 우선순위 & 출시 로드맵",
        note: "2027.02.03 출시까지 기능 동결 → 엔진 접합 → S5 디자인 폴리싱 순서",
        createdAt: BASE,
        updatedAt: BASE,
        children: [],
      },
    ],
  },
  null,
  2,
);

/**
 * Project-spec citations registered into `DUMMY_CITATIONS` so clicking any
 * `(CTA 매트릭스, 2026)` style citation in this Docs report opens the rich Citation Popover.
 */
export const VIBE_DOCS_CITATIONS: Record<string, CitationItem> = {
  "cta-matrix-2026": {
    id: "cta-matrix-2026",
    inlineLabel: "(CTA 매트릭스, 2026)",
    narrativeLabel: "OOUX CTA 매트릭스 (2026)",
    title: "CTA 매트릭스 — 사수(기획자)·신입(에이전트) 역할 및 객체 7개 컨펌 게이트 설계",
    authors: "민규 서, Rin",
    venue: "2027.02.03 출시 기준 문서 · OOUX",
    year: 2026,
    type: "볼트 자료",
    impactFactor: "핵심 원칙 v1",
    openAccess: true,
    saved: true,
    abstract:
      "DOC, BLOCK, AGENT TASK, CITATION, ANNOTATION, SOURCE, TOOLKIT 7개 객체와 PROJECT 합의를 중심으로 사수(확정형)와 신입(제안형)의 권한 경계 및 컨펌 게이트를 정의합니다.",
  },
  "master-checklist-2026": {
    id: "master-checklist-2026",
    inlineLabel: "(마스터 체크리스트, 2026)",
    narrativeLabel: "화면·AX 역설계 마스터 체크리스트 (2026)",
    title: "화면 & 인터랙션(12영역 201항목) · AX(6영역 76항목) 역설계 마스터 체크리스트",
    authors: "VibeDocStudio 기획팀",
    venue: "2027.02.03 출시 · ai 작업물",
    year: 2026,
    type: "보고서",
    impactFactor: "18영역 · 277항목",
    openAccess: true,
    saved: true,
    abstract:
      "최초 진입·앱 쉘·소스 바인딩·블록 에디터·인라인 AI·우측 컴포저·인용·검토·내보내기부터 AX 실행 전/중/후 및 6종 Diff 패턴(P1~P6)까지 전수 정리한 기준표입니다.",
  },
  "vibe-roadmap-2026": {
    id: "vibe-roadmap-2026",
    inlineLabel: "(2단계 바이브코딩 로드맵, 2026)",
    narrativeLabel: "인터랙션 데모 2단계 바이브코딩 로드맵 (2026)",
    title: "인터랙션 데모 2단계 바이브코딩 로드맵 (S1 Diff → S2 Outline 생성 → S3 디렉팅 → S4 출처/코멘트 → S5 디자인)",
    authors: "Rin",
    venue: "2027.02.03 출시 · 인터랙션 데모",
    year: 2026,
    type: "볼트 자료",
    impactFactor: "S1~S5 단계별",
    openAccess: true,
    saved: true,
    abstract:
      "기능 손맛(S1~S4)을 먼저 완성하고 사후 체크리스트로 잠근 뒤, 맨 마지막 S5에서 사용자 직접 디렉팅으로 디자인과 레이아웃을 일괄 폴리싱하는 개발 로드맵입니다.",
  },
  "jenni-reverse-2026": {
    id: "jenni-reverse-2026",
    inlineLabel: "(제니 AI 역설계, 2026)",
    narrativeLabel: "제니 AI 역설계 — 인터랙션 정리 (2026)",
    title: "Jenni AI 편집기 인터랙션 역설계 및 Shape of AI 4갈래 재해석",
    authors: "클로드, Rin",
    venue: "2027.02.03 출시 · 레퍼런스 분석",
    year: 2026,
    type: "보고서",
    impactFactor: "Shape of AI 4갈래",
    openAccess: true,
    abstract:
      "Jenni AI의 자동 완성 고스트 텍스트, 선택 메뉴, AI 편집(See edits), 블록 핸들, 인용 팝오버, 우측 AI 채팅·검토를 Wayfinders/Tuners/Governors/Trust Indicators로 해부했습니다.",
  },
  "poc-2kernel-2026": {
    id: "poc-2kernel-2026",
    inlineLabel: "(1사이클 PoC, 2026)",
    narrativeLabel: "핵심 모듈 1사이클 PoC (2026)",
    title: "선행 난제 검증 — UX–Contract–Kernel–Runtime–Agent 수직 1사이클 PoC & POC-03 웹 크롤러 판정",
    authors: "민규 서",
    venue: "2027.02.03 출시 · 엔진/아키텍처",
    year: 2026,
    type: "보고서",
    impactFactor: "2-Kernel · ADK/ACP",
    openAccess: true,
    abstract:
      "Workbench Kernel과 Agent Kernel의 경계, Base/Vault Contracts, Electron IPC ↔ FastAPI(Google ADK/ACP SDK) 드라이버 교체 및 유료 웹 크롤링 법적 경계 검증 문서입니다.",
  },
  "citation-ux-ref-2026": {
    id: "citation-ux-ref-2026",
    inlineLabel: "(AI 출처 UX 레퍼런스, 2026)",
    narrativeLabel: "AI 출처 표시 & 사용성(UX) 레퍼런스 모음 (2026)",
    title: "AI 출처 표시, 인라인 근거 검증, Brightwave · Perplexity · GitBook · Figma 코멘트 UX 레퍼런스",
    authors: "Rin",
    venue: "2027.02.03 출시 · UX 리서치",
    year: 2026,
    type: "볼트 자료",
    impactFactor: "출처·신뢰 UI",
    openAccess: true,
    abstract:
      "AI 생성 문장의 할루시네이션을 통제하기 위한 인라인 인용 칩, 호버 근거 프리뷰, PDF 원문 점프, Figma/GitBook형 댓글 스레드 레퍼런스를 집대성했습니다.",
  },
};

/**
 * The comprehensive single-page Docs & Implementation Status Report,
 * scaffolded 1:1 from `00. 2027.02.03 출시 구현 현황 아웃라인.outline`.
 */
export const VIBE_DOCS_REPORT_CONTENT = `---
tags:
  - docs
  - 출시-2027-02-03
  - 구현-현황
  - 기능-설명서
aliases:
  - VibeDocStudio Docs
  - 구현 현황 보고서
status: in-progress
owner: "[[Rin]]"
due: 2027-02-03
scaffold: "[[00. 2027.02.03 출시 구현 현황 아웃라인.outline]]"
---
> [!summary] 이 페이지 하나로 끝내는 VibeDocStudio 구현 현황 & 기능 설명서
> 이 문서는 \`2027.02.03 출시\` 프로젝트 기준 문서들과 현재 목업(\`just-demo\`) 코드를 대조해 **구현 완료된 기능**과 **아직 미구현인 잔여 과제**를 한 페이지에 집약한 공식 Docs 보고서입니다.
> 원본 스캐폴드 아웃라인: [[00. 2027.02.03 출시 구현 현황 아웃라인.outline]] · 관련 내부 문서: [[기획서]] · [[요구사항]] · [[Obsidian Developer Docs]]

> [!tip]- 이 페이지 자체를 '살아있는 기능 쇼케이스'로 쓰는 법 (클릭해서 펼치기)
> - **좌측 패널**: \`Outline\`(Interactive Graph + 양방향 Scaffold) · \`Library\`(이 보고서의 기준 문서 9건 + AI 컨텍스트 선택) · \`Notes\`(Overview·핵심 용어·집필 기준)가 모두 이 페이지에 맞춰 세팅되어 있습니다.
> - **본문**: 파란 인용 칩 \`(CTA 매트릭스, 2026)\` 클릭 → 인용 카드, 외부 링크 클릭 → 내장 Web Viewer 분할 탭, 노란 하이라이트 문장 클릭 → 우측 3대 매니저 스레드 연동!
> - **우측 패널**: \`Comments\`(리서치·레퍼런스·리소스 매니저 스레드 4건 + \`채택\` ON/OFF) · \`AI 채팅\` · \`검토\`를 바로 전환해 테스트할 수 있습니다.
> - **AI 이어쓰기**: 문서 하단 \`6. ✨ AI 이어쓰기 체험 존\` 빈 줄에 커서를 두고 \`Alt+\\\` 또는 상단 \`✨ AI 이어쓰기\` 버튼을 눌러보세요.

## 1. 제품 정체성 & 설계 3원칙

VibeDocStudio는 AI와 함께 짠 뼈대(\`.outline\`)가 AI 리서치·내 자료(Vault)와 엮여 납득될 만한 문서(\`.md\`)가 되어가는 과정에서, Diff·출처·3대 매니저로 통제되어 \`최종_진짜최종\` 버전 지옥이 필요 없는 마크다운 문서 IDE입니다. (2단계 바이브코딩 로드맵, 2026)

### 사수(사용자) – 신입(에이전트) 컨펌 게이트 3대 원칙

우리 시스템의 모든 화면과 인터랙션은 **OOUX 핵심 객체 7개**(\`DOC\` · \`BLOCK\` · \`AGENT TASK\` · \`CITATION\` · \`ANNOTATION\` · \`SOURCE\` · \`TOOLKIT\`)와 **\`PROJECT 합의\`** 위에서 동작하며, 사수(확정형 동사)와 신입(제안형 동사)이 만나는 모든 지점이 컨펌 게이트가 됩니다 (CTA 매트릭스, 2026).

1. **덮어쓰기 금지 (Staged / Diff 원칙)**: AI는 본문을 무단 덮어쓰기하지 않고, 제안·고스트 텍스트·코멘트 채택·Diff 형태로 제출해 사용자가 확정합니다.
2. **허락한 소스만 읽기 (SOURCE 스코핑)**: 좌측 \`Library\`에서 체크하거나 \`@\`로 첨부한 자료만 AI 컨텍스트로 전달됩니다.
3. **모든 문장 출처 강제 (CITATION 검증)**: AI가 작성한 주장에는 인라인 인용 칩과 원문 근거 카드가 붙으며, 클릭 한 번으로 원문 PDF/노트로 점프합니다 (AI 출처 UX 레퍼런스, 2026).

### 3대 레퍼런스 역할 분담

| 레퍼런스 | 이식 방식 | VibeDocStudio에서 맡는 역할 | 현재 반영도 |
| --- | --- | --- | --- |
| **Obsidian** | **90% 그대로 이식** | Vault · File Explorer · 멀티 탭/이진 분할 · Live Preview 마크다운 엔진 · 임베드 · Interactive Graph · Web Viewer | **✅ 95% 완료** |
| **VS Code / Cursor** | **핵심 제어축 이식** | \`@\` 파일/폴더 컨텍스트 칩 · 인라인 Diff(See edits) · 전/후 Hunk Diff · 문서 미니맵 & 변동 마커 | **🟡 55% 진행** |
| **Jenni AI · Figma · Type.ai** | **원리 차용 → 재창조** | AI 이어쓰기(Ghost Text) · 블록 핸들(\`+ ⋮⋮ ✨\`) · 3대 매니저 Comments 스레드 · 문서별 Library & 양방향 Notes | **✅ 88% 완료** |

\`\`\`mermaid
flowchart LR
  A["1. .outline 스캐폴드\n(뼈대·노드 구조)"] -->|양방향 실시간 동기화| B["2. .md 라이브 에디터\n(Ghost Text · AI Edit · 인용)"]
  C["Vault 자료 & PDF\n(Library 체크 · 영역 캡처)"] -->|허락된 SOURCE만 공급| B
  D["Document Notes\n(Overview · 집필 기준)"] <-->|AI 양방향 업데이트| B
  B <-->|문장 하이라이트 & @멘션| E["3대 매니저 Comments\n(리서치 · 레퍼런스 · 리소스)"]
  E -->|채택 ON/OFF · 근거 카드| B
  B -->|잔여 과제: S1~S4| F["Hunk Diff · 2-Kernel · Export 게이트"]
\`\`\`

![[구조도.svg]]

## 2. 한눈에 보는 구현 현황 대시보드 (진척도 요약)

현재 \`just-demo\` 목업에는 **코어 패키지 6종**(\`vault\`, \`file-explorer\`, \`tab-layout\`, \`editor\`, \`outliner\`, \`ui\`)과 **AI 협업 UX 레이어 20여 개 컴포넌트**가 실제로 동작하고 있습니다. 전체 출시 범위(\`2027.02.03\`) 대비 영역별 진척도는 아래와 같습니다 (마스터 체크리스트, 2026).

| 대분류 영역 | 진척도 | 상태 | 구현 완료된 핵심 기능 | 아직 남은 핵심 과제 |
| --- | --- | --- | --- | --- |
| **A. 워크스페이스 쉘 & 볼트** | **95%** | ✅ 완료 | Vault(IndexedDB), 멀티 볼트 스위처, File Explorer(90%+), 이진 분할 Tab Layout, 빠른 전환(\`Ctrl+O\`), 명령 팔레트(\`Ctrl+P\`), 내장 Web Viewer | 로컬 OS 실제 폴더 동기화(Electron FS), 대용량 파일 증분 인덱싱 |
| **B. 에디터 & 아웃라인 스캐폴드** | **90%** | ✅ 완료 | Live Preview/Source/Reading, 마크다운↔Outliner 양방향 Scaffold 동기화, Section Zoom 브레드크럼, Workflowy Mirror, 블록 핸들(\`+ ⋮⋮ ✨\`), \`/\` 메뉴 | \`.outline\` 노드별 \`[생성]\` 버튼, 노드별 Vault 소스 바인딩, \`SlotFillState\` 잠금 |
| **C. 인라인 AI & 우측 컴포저** | **85%** | ✅ 목업 완료 | AI 이어쓰기(Ghost Text, \`Alt+\\\`), 드래그 선택 바 & AI 편집(See edits 인라인 Diff), 하단 플로팅 AI 바, 우측 AI 채팅(\`@\`, PDF 캡처), 5종 검토 | 실제 LLM 스트리밍 연결, 실행 전 되묻기(Clarification), 계획 승인 게이트 |
| **D. 3대 매니저 코멘트 & 출처/노트** | **90%** | ✅ 목업 완료 | 리서치·레퍼런스·리소스 매니저 스레드, \`@매니저\` 호출, \`채택\` ON/OFF, 근거 카드(원문 열기/라이브러리 추가/인용), 문서별 Library & 인용 팝오버, 양방향 Notes | 근거 \`ok/stale/missing\` 자동 검증, 반복 피드백 → \`PROJECT 합의\` 승격 |
| **E. 비개발자 Diff & 버전 관리** | **35%** | 🟡 부분 구현 | AI 편집 내 \`See edits\` 인라인 Diff(빨강 취소선/초록 추가) 및 실행 취소/다시 적용 | GitBook형 Hunk Diff 탭, 문서 미니맵 & 스크롤바 빨강/초록 마커, 시안(A안/B안) 분기 |
| **F. 2-Kernel · Agent 백엔드 · 내보내기** | **15%** | ⬜ 미구현 | \`1사이클 PoC\` 설계 및 계약 스펙 문서화 완료 (1사이클 PoC, 2026) | Workbench/Agent 2-Kernel, FastAPI(ADK/ACP), MCP 도구, DOCX/PDF 내보내기 최종 게이트 |

> [!important] 지금 이 화면에서 확인할 수 있는 것 vs 백엔드 연결이 필요한 것
> **UI/인터랙션 손맛 레벨**에서는 좌측 탐색기 → 스캐폴드/라이브러리/노트 → 중앙 라이브 에디터/인라인 AI/PDF 캡처/웹 뷰어 → 우측 3대 매니저 코멘트/AI 채팅/검토까지 **약 85~90%가 실제 클릭·편집·저장이 가능한 상태**입니다. 반면 **실제 LLM 호출, GitBook형 Hunk Diff 뷰어, 2-Kernel 런타임**은 다음 단계 핵심 과제입니다.

## 3. 구현 완료 기능 상세 (실제 동작 & 설명서)

지금까지 구현을 완료해 \`just-demo\`에서 바로 써볼 수 있는 기능들을 4개 레이어로 정리했습니다. 각 항목 옆 체크박스는 실제 구현 완료 상태를 뜻합니다.

### 3.1 작업 공간 코어 (Vault · Explorer · Tab Layout · Web Viewer)

- [x] **로컬 볼트 & IndexedDB 영구 저장**: 브라우저 \`IndexedDB\`(\`vault-idb.ts\`)에 수백 MB 급 PDF·이미지·마크다운·아웃라인 스냅샷을 자동 저장하고, 좌측 하단 **볼트 스위처**로 새 볼트 생성·폴더 가져오기·이름 변경·전환을 지원합니다.
- [x] **옵시디언급 File Explorer (90%+)**: 폴더 접기/펼치기, 세로 들여쓰기 가이드선, \`F2\` 인라인 리네임(링크·아웃라인 첨부 자동 추종), \`Alt+클릭\` 다중 선택, 드래그 앤 드롭 폴더 이동(자기 하위 드롭 차단), 정렬·모두 접기·자동 펼침(Auto-reveal)을 지원합니다.
- [x] **이진 분할 Tab Layout & 도킹**: 탭을 끌어 상·하·좌·우·중앙 반투명 드롭존에 놓아 무한 분할할 수 있고, 탭 고정(Pin), 닫은 탭 복원(\`Alt+Shift+T\`), 탭별 독립 뒤로/앞으로 히스토리를 제공합니다.
- [x] **내장 Web Viewer 분할 탭**: 문서 안의 외부 URL(예: [Jenni AI 공식 문서](https://docs.jenni.ai/), [VS Code AI 개요](https://code.visualstudio.com/docs/agents/overview))을 클릭하면 브라우저를 벗어나지 않고 우측 분할 탭의 **Web Viewer**로 즉시 열립니다 (\`Shift+클릭\` 시 새 브라우저 탭).
- [x] **Interactive Graph (로컬/글로벌)**: 좌측 \`Outline\` 탭 상단에 현재 문서와 \`[[위키링크]]\`로 연결된 이웃 노드를 인터랙티브 그래프로 시각화하며, 확대 모달과 노드 클릭 이동을 지원합니다.

### 3.2 에디터 & 아웃라인 스캐폴드 (Live Preview · 양방향 동기화 · Mirror)

- [x] **CodeMirror 6 Live Preview / Source / Reading 모드**: 프론트매터, 콜아웃(접기 포함), 체크박스, 표, 코드 하이라이트, LaTeX 수식, Mermaid 다이어그램, 각주, \`==형광펜==\`, \`![[임베드]]\`(노트·헤딩·블록·PDF·SVG·오디오·\`.outline\`)를 모두 렌더링합니다 (상세 견본: [[고급 문법]] · [[임베드]]).
- [x] **Markdown ↔ Outliner 양방향 Scaffold 동기화**: 좌측 \`Outline\` 패널이 현재 문서의 헤딩(\`##\`, \`###\`)을 \`@vibe/outliner\` 트리로 실시간 반영합니다. 불릿을 **드래그하거나 \`Tab\`/\`Shift+Tab\`**하면 본문의 섹션 본문 전체가 통째로 이동하고 헤딩 레벨이 자동 조정됩니다.
- [x] **Section Zoom & 브레드크럼**: 좌측 스캐폴드에서 특정 섹션으로 줌인하면 에디터가 해당 섹션만 집중 표시하고, 상단에 \`전체 문서 보기\` 브레드크럼이 나타납니다.
- [x] **Workflowy 스타일 Mirror 동기화**: \`.outline\` 파일과 스캐폴드 간 미러 노드를 등록해 한쪽에서 수정하면 다른 쪽도 실시간 동기화됩니다.
- [x] **제니 AI 식 블록 핸들(\`+ · ⋮⋮ · ✨\`) & \`/\` 슬래시 메뉴**: 문단에 마우스를 올리면 좌측에 새 블록 추가(\`+\`), 블록 메뉴(\`⋮⋮\`: 변환·인용·강조·AI 채팅·AI 편집·검토·복제·삭제), 즉시 AI 편집(\`✨\`) 핸들이 나타나고, \`/\` 입력 시 서식·인용·AI 블록 메뉴가 뜹니다 (제니 AI 역설계, 2026).

### 3.3 AI 글쓰기 & 인라인 인터랙션 (Ghost Text · AI Edit · Chat · Review)

- [x] **AI 이어쓰기 (Inline Ghost Text)**: 커서 위치의 상위 헤딩 문맥을 읽어 반투명 회색 고스트 텍스트와 파란 인용을 제안합니다. \`Tab\` 또는 \`→\`로 수락, \`Esc\`로 취소, \`Alt+\\\` 또는 상단 \`✨ AI 이어쓰기\` 버튼으로 언제든 호출하며, **제안 다듬기** 프리셋(주제에 집중·표현 단순화·인용 검증 등)을 제공합니다.
- [x] **텍스트 드래그 플로팅 바 & AI 편집 (\`See edits\` Inline Diff)**: 본문 문장을 드래그하면 \`인용 찾기 · AI 채팅 · AI 편집 · 댓글 · 검토\` 바가 뜹니다. **AI 편집**을 실행하면 본문에 변경안이 반영되면서 하단 카드에 **\`See edits\`(빨강 취소선 / 초록 추가)**, **무엇이 변경되었고 이유는**, **완료 / 실행 취소 / 다시 적용** 흐름이 동작합니다.
- [x] **하단 플로팅 AI 질문 바 (\`FloatingAiChatBar\`)**: 우측 AI 채팅 패널이 닫혀 있을 때 에디터 하단에 깔끔한 질문 바가 떠서, 클릭 시 문서/PDF 맞춤형 추천 질문을 보여주고 즉시 우측 AI 채팅으로 연결합니다.
- [x] **우측 AI 채팅 & 5종 검토(Review)**: \`@파일/폴더\` 인라인 컨텍스트 칩, PDF 영역 캡처 이미지 멀티모달 첨부, 웹/라이브러리 토글, 사고 시간(\"N초 동안 생각함\"), 출처 묶음 카드, 후속 질문 칩, 대화 히스토리, 그리고 **주장 신뢰도·동료 심사·출처 품질·문체 톤·교정** 5종 검토 스캔을 구현했습니다.

### 3.4 3대 매니저 코멘트 · 문서별 Library · 양방향 Notes · PDF 캡처

- [x] **Figma/GitBook 스타일 3대 매니저 Comments 시스템**: 본문 문장이나 블록에 인라인 하이라이트 + 우측 거터 아바타 배지(\`R\` 리서치 · \`F\` 레퍼런스 · \`S\` 리소스)가 표시됩니다. 스레드 안에서 \`@리서치 매니저\`, \`@레퍼런스 매니저\`, \`@리소스 매니저\`를 멘션하면 실제 작업 단계 애니메이션 후 답변과 **근거 카드(라이브러리에 추가 · 인용 · 세부 정보 · 원문 열기)**를 반환합니다.
- [x] **후보 문장 \`채택\` ON/OFF & 포커스 모달(\`↗\`)**: 스레드 내 매니저가 제안한 후보 문장(\`draftText\`)에 \`채택\` 버튼을 누르면 해당 스레드에서 단 하나의 문장만 본문 반영 상태로 토글되며, 섹션 메모·컨텍스트 소스 첨부·해결(Resolve)·확대 모달을 지원합니다.
- [x] **문서별 Library & 본문 인용 하이라이트**: 좌측 \`Library\` 탭에서 문서에 귀속된 논문·기준 문서·PDF·아웃라인을 관리하고, 체크박스로 AI 열람 범위(\`SOURCE\`)를 ON/OFF 합니다. 항목에 마우스를 올리면 본문에서 해당 인용이 쓰인 모든 위치가 실시간 하이라이트되고, \`+ 본문에 삽입\`으로 즉시 인용을 꽂습니다.
- [x] **인라인 인용 팝오버 & 하단 References**: 본문의 \`(저자, 연도)\` 파란 칩을 클릭하면 유형·영향력·초록·\`저장\`·\`서술형 전환\`·\`보기\` 카드가 열리고, 문서 하단 \`References\` 섹션이 자동 집계됩니다.
- [x] **Type.ai 스타일 좌측 \`Notes\` 탭 (양방향 AI 동기화)**: 문서의 \`Overview\`, \`핵심 개념·용어\`, \`집필 기준·제약\`, \`임시 메모·아이디어\`를 구조화해 관리합니다. 카드를 AI 채팅에 칩으로 보낼 수 있을 뿐 아니라, **AI 채팅에서 \"노트/기준/어조 업데이트해줘\"라고 말하면 좌측 Notes 카드가 자동으로 갱신**되고 \`AI\` 배지가 찍힙니다.
- [x] **PDF 뷰어 & 영역 캡처 → AI 채팅 첨부**: 볼트 내 PDF(\`3. 자료/레퍼런스 논문.pdf\` 등)를 분할 탭으로 열고 원하는 영역을 드래그 캡처하면 이미지 + 추출 텍스트가 우측 AI 채팅 입력창에 바로 첨부됩니다.

\`\`\`mermaid
sequenceDiagram
  autonumber
  actor 사수 as 사용자 (사수 · 확정형)
  participant 본문 as .md 에디터 / Scaffold
  participant 매니저 as 3대 매니저 (리서치·레퍼런스·리소스)
  participant 소스 as Library / Notes / PDF

  사수->>소스: SOURCE 체크 ON · Notes 집필 기준 설정
  사수->>본문: 문장 드래그 → 댓글 / @레퍼런스 매니저 호출
  매니저->>소스: 허락된 자료 & PDF 원문 교차 검증
  매니저->>사수: 근거 카드(PDF 점프) + 후보 문장(draftText) 제출
  사수->>본문: [채택] 클릭 → 본문 확정 반영 & Resolve
\`\`\`

## 4. 미구현 · 부분 구현 갭 분석 (2027.02.03 출시 잔여 과제)

아래 항목들은 기준 문서(\`2단계 바이브코딩 로드맵\`, \`마스터 체크리스트 277항목\`, \`CTA 매트릭스\`, \`1사이클 PoC\`)에 명시되어 있으나 **현재 목업에는 아직 구현되지 않았거나 더미/부분 구현 상태**인 핵심 과제들입니다.

### 4.1 2단계 바이브코딩 로드맵 (S1~S4) 잔여 항목

- [ ] **S1-2/3/4 진짜 GitBook형 Hunk Diff 탭 & 미니맵/변동 마커**: 채팅 \`[Review]\` 클릭 시 가운데 탭에서 열리는 Split↔Inline Hunk Diff 뷰어(Hunk별 \`✓ Accept | ✕ Reject\`, 하단 \`1/N ∧ ∨\` 점프 바)와 에디터 우측 **문서 미니맵 + 스크롤바 빨강/초록 변동 마커**가 아직 현재 \`just-demo\` 브랜치에 통합되지 않았습니다 (2단계 바이브코딩 로드맵, 2026).
- [ ] **비개발자용 시안(Branch) · 스냅샷(Commit) 관리**: Git 용어를 숨기고 \`원본(확정본) / 시안 A / 시안 B\` 드롭다운 전환 및 시점 비교·복원 UI가 미구현 상태입니다.
- [ ] **S2 \`.outline\` 노드별 \`[생성]\` 버튼 & 본문 섹션 포커스**: 스캐폴드 노드 옆 \`[생성]\` 클릭 시 연결된 \`.md\` 섹션이 Diff로 채워지며 나머지 섹션이 흐려지는(Focus Dimming) 흐름이 미구현입니다.
- [ ] **S3 \`.outline\` 노드 단위 Vault 소스 바인딩**: 문서 전체 Library ON/OFF는 구현되었으나, \"1장은 \`리서치/\`만, 2장은 \`내메모.md\`만\"처럼 **노드(섹션)별 소스 칩 바인딩 및 드래그 클리핑**은 아직 미구현입니다.

### 4.2 OOUX 7객체 & AX(Agent Experience) 18영역 미구현 항목

- [ ] **AX 실행 전 되묻기(Clarification) & 계획 승인 게이트(Plan Approval)**: 모호한 지시 시 AI가 바로 쓰지 않고 객관식 카드로 되묻고, 멀티스텝 작업 전 진행 절차 체크리스트를 승인받는 상태 머신(\`요청됨 → 되묻는 중 → 계획 검토 → 수행 중 → 검토 대기\`)이 미구현입니다 (마스터 체크리스트, 2026).
- [ ] **\`PROJECT 합의\` 고정 카드(\`ConsensusCard\`) & 반복 피드백 승격**: 되묻기 결과나 반복된 빨간펜 피드백을 프로젝트 합의로 확정·고정하고, 위반 시 AI가 스스로 경고하는 게이트가 미구현입니다 (CTA 매트릭스, 2026).
- [ ] **\`SlotFillState\` 블록 상태 & 잠금(Lock)**: 블록별 \`empty · staged · ai-draft · filled · verified · locked\` 시각 배지와 잠긴 블록 AI 수정 차단 게이트가 미구현입니다.
- [ ] **\`baseHash\` 충돌 감지 & 근거 상태(\`ok · stale · missing\`)**: AI 변경안 대기 중 사용자가 본문을 고쳤을 때의 충돌 안내, 원문 변경 시 인용을 \`원문 바뀜(stale)\`으로 자동 강등하는 엔진 로직이 미구현입니다.
- [ ] **검사 강도 조절 (전수 / 샘플링 / 일괄 승인)**: 사수의 신뢰도 누적에 따라 컨펌 게이트 강도를 조절하는 설정 UI가 미구현입니다.

### 4.3 2-Kernel · Contracts · Runtime · Agent 백엔드 트랙

- [ ] **Workbench Kernel ↔ Agent Kernel 2-Kernel 분리**: 현재 목업은 브라우저 메모리/더미 응답으로 동작하며, UI와 LLM을 격리하고 Tool Tier 0~3·\`writeScope\`를 기계 집행하는 2-Kernel 런타임 접합이 필요합니다 (1사이클 PoC, 2026).
- [ ] **Contracts Mini-TCK & 실제 로컬 FS(Electron)**: \`MemoryFS ⇄ LocalNodeFS\` 교체 및 Electron Main IPC 배관이 미구현입니다.
- [ ] **독립 FastAPI + Google ADK / ACP SDK 드라이버**: 실제 LLM 스트리밍, 학술 DB/웹 검색 API, MCP 공용 도구 호출, 취소 토큰(\`CancellationToken\`) 연동이 미구현입니다.
- [ ] **POC-03 복합·유료 웹 크롤러 경계 & 대체 클리핑**: 브라우저 세션 기반 수동 클리핑 및 약관 준수 파이프라인 구현이 남아 있습니다.

### 4.4 대량 작업(TOOLKIT/Base) & 마무리·내보내기 안전망

- [ ] **\`TOOLKIT\` 템플릿 팩 & Cross-Object 변환**: 리서치 메모 → 아웃라인 → 초안 문서 → 발표본 변환 및 커스텀 템플릿 저장 갤러리가 미구현입니다.
- [ ] **Base(표) 기반 일괄 AI 실행(Batch)**: 1~2셀 기준을 50~100개 문서/블록에 일괄 적용하고 샘플링 검토하는 워크플로우가 미구현입니다.
- [ ] **내보내기(Export) 최종 체크 게이트**: DOCX · PDF · HTML · LaTeX · BibTeX 내보내기 직전 **\"미확인 인용 N건, 검토 대기 초안 N건\"**을 경고하는 사수 전용 확정 게이트가 미구현입니다.

> [!warning] 가장 시급한 3대 병목 (출시 전 반드시 닫아야 할 갭)
> 1. **더미 AI → 실제 LLM/Agent 1사이클 관통**: 현재 완성된 UI 껍데기에 실제 스트리밍·근거 검색·매니저 응답을 꽂는 백엔드 접합
> 2. **GitBook형 Hunk Diff + 미니맵/변동 마커 통합**: \"버전 지옥 없는 문서 IDE\" 정체성의 핵심 킬포
> 3. **\`.outline\` 노드별 \`[생성]\` + 소스 바인딩**: 아웃라인이 단순 목차를 넘어 AI 디렉팅 리모컨이 되는 순간

## 5. 이 페이지에서 바로 눌러보는 기능 체험 가이드

이 보고서 자체가 **모든 구현 기능을 테스트하는 인터랙티브 설명서**입니다. 아래 체크리스트 순서대로 지금 화면에서 직접 눌러보세요.

### 5.1 좌측 사이드바 체험 (Outline · Library · Notes)

1. **Interactive Graph**: 좌측 \`Outline\` 탭 맨 위 그래프에서 연결된 노드(\`기획서\`, \`요구사항\`, \`고급 문법\` 등)를 클릭하거나 우측 상단 확대 아이콘을 눌러보세요.
2. **양방향 Scaffold**: \`Outline\` 트리에서 아무 섹션이나 클릭해 스크롤 점프하고, 더블클릭으로 제목을 고치거나 드래그해 순서를 바꿔보세요 — 본문 마크다운이 실시간으로 따라 움직입니다.
3. **문서별 Library**: 좌측 \`Library\` 탭으로 전환해 항목에 마우스를 올리면 본문의 해당 인용이 노랗게 빛나고, 체크박스로 AI 컨텍스트 포함 여부를 토글할 수 있습니다.
4. **양방향 Document Notes**: 좌측 \`Notes\` 탭에서 \`Overview\`나 카드를 수정한 뒤, 우측 AI 채팅에 \`"집필 기준 노트에 내보내기 게이트 우선순위 추가해줘"\`라고 입력해 보세요 — **Notes 카드가 AI에 의해 자동 갱신**됩니다.

### 5.2 본문 에디터 체험 (인용 · AI 편집 · Web Viewer · 블록 핸들)

1. **인용 팝오버**: 본문 속 파란색 (CTA 매트릭스, 2026) 또는 (마스터 체크리스트, 2026) 칩을 클릭해 초록·서술형 전환·라이브러리 저장 카드를 확인하세요.
2. **내장 Web Viewer**: [Jenni AI 공식 문서](https://docs.jenni.ai/) 링크를 클릭하면 우측 분할 탭에 웹 뷰어가 바로 열립니다.
3. **드래그 AI 편집 (See edits)**: 아무 문장이나 마우스로 드래그 → 플로팅 바에서 \`AI 편집\` 클릭 → 빠른 작업 실행 → \`See edits\`로 빨강/초록 인라인 Diff와 실행 취소를 확인하세요.
4. **블록 핸들 & \`/\` 메뉴**: 문단 왼쪽 여백에 마우스를 올려 \`+ · ⋮⋮ · ✨\` 핸들을 눌러보거나, 빈 줄에 \`/\`를 입력해 보세요.

### 5.3 우측 패널 체험 (3대 매니저 Comments · AI 채팅 · 검토)

1. **3대 매니저 스레드**: 본문 노란 하이라이트 문장이나 우측 거터의 \`R\` \`F\` \`S\` 배지를 클릭하면 우측 \`Comments\` 패널에 해당 스레드가 열립니다.
2. **\`@매니저\` 실시간 호출 & \`채택\` 토글**: 스레드 하단 입력창에 \`@리서치 매니저\` 또는 \`@레퍼런스 매니저\`를 태그해 질문을 보내고, 매니저가 제안한 후보 문장의 \`채택\` 버튼을 ON/OFF 해보세요. 근거 카드의 \`원문 열기\`를 누르면 참고 PDF가 분할 탭으로 열립니다.
3. **AI 채팅 & 5종 검토**: 우측 상단 \`AI 채팅으로\` 버튼을 눌러 채팅·5종 검토(\`주장 신뢰도\` 등)를 실행하거나, 우측 패널을 닫고 하단 플로팅 AI 질문 바를 체험해 보세요.

## 6. ✨ AI 이어쓰기 체험 존

아래 빈 줄에 커서를 클릭한 뒤 **\`Alt+\\\`** 키를 누르거나 에디터 좌측 상단의 **\`✨ AI 이어쓰기\`** 버튼을 누르면, 이 보고서 문맥에 맞춘 회색 고스트 텍스트와 인용이 즉시 나타납니다. **\`Tab\` 또는 \`→\` 키**로 수락해 보세요!



## 7. 다음 스프린트 우선순위 & 출시 로드맵

| 단계 | 목표 기간 | 핵심 완료 기준 (DoD) | 상태 |
| --- | --- | --- | --- |
| **Phase 1 (완료)** | 2026.12 중순 | Obsidian 90% 편집기·볼트·탭·아웃라이너 + Jenni/Figma/Type.ai 협업 UI 목업 완성 | ✅ 완료 |
| **Phase 2 (진행 중)** | 2026.12 말 | **S1~S4 통합**: GitBook형 Hunk Diff 뷰어 + 미니맵/변동 마커 + \`.outline\` 노드별 \`[생성]\` & 소스 바인딩 | 🔄 다음 최우선 |
| **Phase 3 (엔진 접합)** | 2027.01 초~중순 | **2-Kernel + FastAPI(ADK/ACP) + 실제 LLM/MCP** 1사이클 관통 및 3대 매니저 실연동 | ⬜ 예정 |
| **Phase 4 (안전망 & S5)** | 2027.01 하순~02.03 | 내보내기 최종 체크 게이트 · \`SlotFillState\` 잠금 · **S5 사용자 직접 디렉팅 디자인 일괄 폴리싱** → 정식 출시 | ⬜ 예정 |

---

[^1]: 이 보고서의 모든 상태 판정은 \`2026-12-22\` 기준 \`just-demo\` 리포지토리 실제 소스코드(\`packages/*\`, \`apps/mockup/src/*\`)와 \`🤑2027.02.03 출시\` 프로젝트 기준 문서를 교차 대조해 작성되었습니다.
`;

/**
 * Per-document Library seed for the Docs report.
 */
export function createVibeDocsLibrarySeed(): DocLibraryItem[] {
  const fromCit = (id: string, selectedForAi: boolean): DocLibraryItem => {
    const c = VIBE_DOCS_CITATIONS[id];
    return {
      id: `lib-${id}`,
      kind: "citation",
      title: c.narrativeLabel,
      insertText: c.inlineLabel,
      meta: `${c.venue} · ${c.year}`,
      excerpt: `${c.title} — ${c.abstract}`,
      citationId: c.id,
      selectedForAi,
    };
  };

  return [
    fromCit("cta-matrix-2026", true),
    fromCit("master-checklist-2026", true),
    fromCit("vibe-roadmap-2026", true),
    fromCit("jenni-reverse-2026", true),
    fromCit("poc-2kernel-2026", false),
    fromCit("citation-ux-ref-2026", false),
    {
      id: "lib-vdocs-outline",
      kind: "outline",
      title: "00. 2027.02.03 출시 구현 현황 아웃라인.outline",
      insertText: "[[00. 2027.02.03 출시 구현 현황 아웃라인.outline]]",
      meta: "스캐폴드 아웃라인 · VibeDocStudio Docs",
      excerpt: "구현 완료 vs 미구현 항목을 7개 대분류로 구조화한 마스터 아웃라인 파일입니다.",
      path: VIBE_DOCS_OUTLINE_PATH,
      selectedForAi: true,
    },
    {
      id: "lib-vdocs-pdf",
      kind: "pdf",
      title: "레퍼런스 논문.pdf",
      insertText: "[[레퍼런스 논문.pdf]]",
      meta: "볼트 PDF · 3. 자료 (영역 캡처 테스트용)",
      excerpt: "PDF 뷰어 분할 열기 및 영역 드래그 캡처 → AI 채팅 첨부 기능을 테스트할 수 있는 샘플 PDF입니다.",
      path: "3. 자료/레퍼런스 논문.pdf",
      selectedForAi: true,
    },
    {
      id: "lib-vdocs-web-jenni",
      kind: "web",
      title: "Jenni AI Official Docs",
      insertText: "[Jenni AI 공식 문서](https://docs.jenni.ai/)",
      meta: "웹 레퍼런스 · Web Viewer 분할 열기",
      excerpt: "Writing / AI Tools / Research 3개 영역 인터랙션 벤치마크 기준 문서입니다.",
      url: "https://docs.jenni.ai/",
      selectedForAi: false,
    },
  ];
}

/**
 * Per-document Type.ai-style Notes seed for the Docs report.
 */
export function createVibeDocsNotesSeed(): DocNotesState {
  return {
    overview:
      "2027.02.03 출시 목표 VibeDocStudio의 구현 완료 기능과 미구현 잔여 과제를 한 페이지에 집약한 공식 Docs & 인터랙티브 기능 설명서입니다.",
    groups: [
      {
        id: "grp-concepts",
        label: "핵심 개념 · 용어",
        items: [
          {
            id: "vnote-gate",
            title: "사수–신입 컨펌 게이트",
            body: "사용자(사수)는 확정형 동사, AI(신입)는 제안형 동사만 수행. 덮어쓰기 금지·허락한 SOURCE만 읽기·출처 강제 3원칙 적용.",
          },
          {
            id: "vnote-managers",
            title: "3대 AI 매니저 역할",
            body: "리서치 매니저(R: 근거·선행 조사), 레퍼런스 매니저(F: 문장 다듬기·인용 규격), 리소스 매니저(S: 볼트 자료 대조·정합성).",
          },
          {
            id: "vnote-scaffold",
            title: "양방향 Scaffold 동기화",
            body: "좌측 Outline(@vibe/outliner)과 중앙 Markdown 헤딩·본문이 실시간 양방향 동기화되어 드래그/들여쓰기로 문서를 재조립.",
          },
        ],
      },
      {
        id: "grp-rules",
        label: "집필 기준 · 제약",
        items: [
          {
            id: "vnote-ssot",
            title: "1페이지 단일 진실 원천(SSOT)",
            body: "이 페이지 하나만 보면 구현 완료(✅) / 부분 구현(🟡) / 미구현(⬜)을 즉시 판별하고 기능을 직접 눌러볼 수 있어야 함.",
          },
          {
            id: "vnote-nongit",
            title: "비개발자 용어 번역 원칙",
            body: "Git 용어 노출 금지: Main→원본(확정본), Branch→시안(A/B안), Diff→바뀐 부분 비교, Merge→원본에 반영(채택).",
          },
        ],
      },
      {
        id: "grp-memos",
        label: "임시 메모 · 다음 스프린트",
        items: [
          {
            id: "vnote-next",
            title: "최우선 구현 갭 3가지",
            body: "1) GitBook형 Hunk Diff + 미니맵 변동 마커 통합 2) .outline 노드별 [생성] & 소스 바인딩 3) 2-Kernel + ADK/ACP 실제 LLM 연동.",
          },
        ],
      },
    ],
  };
}

/**
 * 4 rich 3-Manager comment threads anchored directly to lines/quotes in the Docs report.
 */
export function createVibeDocsSeedThreads(): CommentThread[] {
  const now = Date.now();
  const min = 60 * 1000;

  return [
    {
      id: "cmt-vdocs-1",
      pinNumber: 1,
      pagePath: VIBE_DOCS_REPORT_PATH,
      targetKind: "selection",
      lineFrom: 27,
      lineTo: 27,
      quote: "VibeDocStudio는 AI와 함께 짠 뼈대(.outline)가 AI 리서치·내 자료(Vault)와 엮여 납득될 만한 문서(.md)가 되어가는 과정에서",
      memo: `- 제품 한 줄 정의를 도입부 첫 문장에 고정
- 사수–신입 컨펌 게이트 3원칙과의 연결 명료화
- 3대 레퍼런스(Obsidian·Cursor·Jenni) 역할 경계 구분`,
      contextSources: [
        "OOUX CTA 매트릭스 (2026)",
        "인터랙션 데모 2단계 바이브코딩 로드맵 (2026)",
        "00. 2027.02.03 출시 구현 현황 아웃라인.outline",
      ],
      resolved: false,
      replies: [
        {
          id: "rep-vdocs-1a",
          author: "리서치 매니저",
          authorRole: "research",
          createdAt: now - 22 * min,
          body: "인터랙션 데모 아이데이션(2026-12-17)과 OOUX CTA 매트릭스를 교차 확인해 '뼈대(.outline) → 문서(.md) → Diff/출처 통제' 핵심 정체성을 검증했습니다.",
          evidence: [
            {
              label: "CTA 매트릭스 — 사수·신입 역할 및 컨펌 게이트",
              excerpt: "신입(에이전트)은 제안형 동사만 수행하고, 사수(사용자)가 확정하는 3대 원칙(덮어쓰기 금지·허락 소스만 읽기·출처 강제)을 정의.",
              sourceType: "research",
              kindLabel: "설계 명세 · OOUX",
              author: "민규 서 · Rin",
              year: "2026",
              citationText: "(CTA 매트릭스, 2026)",
              vaultPath: "3. 자료/레퍼런스 논문.pdf",
            },
          ],
          reactions: [],
        },
        {
          id: "rep-vdocs-1b",
          author: "리소스 매니저",
          authorRole: "resource",
          createdAt: now - 16 * min,
          body: "볼트 내 [[기획서]]와 [[00. 2027.02.03 출시 구현 현황 아웃라인.outline]]의 용어가 충돌하지 않도록 맞춰 두었습니다.",
          draftText: "VibeDocStudio는 아웃라인과 마크다운을 함께 편집하며 AI의 도움을 받는 문서 도구입니다.",
          adopted: false,
          evidence: [
            {
              label: "00. 2027.02.03 출시 구현 현황 아웃라인.outline",
              excerpt: "1장 제품 정체성 & 설계 3원칙 노드에 기록된 한 줄 정의 및 3대 레퍼런스 역할 분담과 100% 일치 확인.",
              sourceType: "resource",
              kindLabel: "볼트 아웃라인",
              author: "리소스 매니저 정리",
              year: "2026",
              citationText: "(2단계 바이브코딩 로드맵, 2026)",
              vaultPath: VIBE_DOCS_OUTLINE_PATH,
            },
          ],
          reactions: [],
        },
        {
          id: "rep-vdocs-1c",
          author: "You",
          authorRole: "user",
          createdAt: now - 11 * min,
          body: "@레퍼런스 매니저 초안이 너무 평범해. '최종_진짜최종 버전 지옥이 필요 없는 마크다운 문서 IDE'라는 킬포가 살아나게 다듬어줘",
          attachedSources: ["인터랙션 데모 2단계 바이브코딩 로드맵 (2026)", "OOUX CTA 매트릭스 (2026)"],
          reactions: [],
        },
        {
          id: "rep-vdocs-1d",
          author: "레퍼런스 매니저",
          authorRole: "reference",
          createdAt: now - 9 * min,
          body: "2단계 로드맵의 킬포 문구와 3대 통제축(Diff·출처·3대 매니저)을 결합해 공식 Docs 도입 문장으로 다듬었습니다.",
          draftText: "VibeDocStudio는 AI와 함께 짠 뼈대(.outline)가 AI 리서치·내 자료(Vault)와 엮여 납득될 만한 문서(.md)가 되어가는 과정에서, Diff·출처·3대 매니저로 통제되어 '최종_진짜최종' 버전 지옥이 필요 없는 마크다운 문서 IDE입니다.",
          adopted: true,
          evidence: [
            {
              label: "인터랙션 데모 2단계 바이브코딩 로드맵 (S1~S5)",
              excerpt: "v1 제품 정체성 & 킬포 한 줄 정의 및 비개발자용 Diff·Branch 번역 원칙 원문 반영.",
              sourceType: "reference",
              kindLabel: "로드맵 기준 문서",
              author: "Rin",
              year: "2026",
              citationText: "(2단계 바이브코딩 로드맵, 2026)",
              vaultPath: "3. 자료/레퍼런스 논문.pdf",
            },
          ],
          reactions: [],
        },
      ],
    },
    {
      id: "cmt-vdocs-2",
      pinNumber: 2,
      pagePath: VIBE_DOCS_REPORT_PATH,
      targetKind: "selection",
      lineFrom: 71,
      lineTo: 71,
      quote: "좌측 탐색기 → 스캐폴드/라이브러리/노트 → 중앙 라이브 에디터/인라인 AI/PDF 캡처/웹 뷰어 → 우측 3대 매니저 코멘트/AI 채팅/검토까지",
      resolved: false,
      replies: [
        {
          id: "rep-vdocs-2a",
          author: "리소스 매니저",
          authorRole: "resource",
          createdAt: now - 14 * min,
          body: "실제 `just-demo` 소스코드(`packages/*` 6종 + `apps/mockup/src/jenni/*` 20개 모듈)를 전수 대조해 구현 완료 체크박스를 산정했습니다.",
          reactions: [],
        },
        {
          id: "rep-vdocs-2b",
          author: "리서치 매니저",
          authorRole: "research",
          createdAt: now - 8 * min,
          body: "마스터 체크리스트 18개 영역(277개 항목) 중 UI/UX 12개 영역은 대부분 목업 구현 완료되었고, AX(실행 전 되묻기·계획 승인·충돌 감지) 영역이 핵심 잔여 과제입니다.",
          evidence: [
            {
              label: "화면 & 인터랙션 · AX 역설계 마스터 체크리스트",
              excerpt: "Part I(UI/UX 12영역 201항목) 대비 Part II(AX 6영역 76항목) 중 P1~P6 Diff 패턴 및 실행 전 게이트 항목 대조 완료.",
              sourceType: "research",
              kindLabel: "마스터 체크리스트",
              author: "VibeDocStudio 기획팀",
              year: "2026",
              citationText: "(마스터 체크리스트, 2026)",
              vaultPath: "3. 자료/레퍼런스 논문.pdf",
            },
          ],
          reactions: [],
        },
      ],
    },
    {
      id: "cmt-vdocs-3",
      pinNumber: 3,
      pagePath: VIBE_DOCS_REPORT_PATH,
      targetKind: "selection",
      lineFrom: 156,
      lineTo: 156,
      quote: "가장 시급한 3대 병목 (출시 전 반드시 닫아야 할 갭)",
      memo: `- S1~S4 로드맵 미통합 항목 정리
- 2-Kernel / FastAPI(ADK·ACP) 백엔드 트랙 구분
- 출시 전 반드시 닫아야 할 Top 3 병목 우선순위 고정`,
      resolved: false,
      replies: [
        {
          id: "rep-vdocs-3a",
          author: "리서치 매니저",
          authorRole: "research",
          createdAt: now - 6 * min,
          body: "1사이클 PoC 문서 기준으로 보면, UI 폴리싱(S5)보다 ① 실제 LLM/Agent 1사이클 관통 ② Hunk Diff+미니맵 통합 ③ .outline 노드별 [생성]이 선행되어야 출시 리스크가 줄어듭니다.",
          evidence: [
            {
              label: "핵심 모듈 1사이클 PoC (UX–Contract–Kernel–Runtime–Agent)",
              excerpt: "Workbench Kernel ↔ Agent Kernel 경계 검증 및 ADK/ACP 드라이버 교체 가능성 확인이 엔진 트랙 최우선 과제.",
              sourceType: "research",
              kindLabel: "기술 PoC 명세",
              author: "민규 서",
              year: "2026",
              citationText: "(1사이클 PoC, 2026)",
              vaultPath: "3. 자료/레퍼런스 논문.pdf",
            },
          ],
          reactions: [],
        },
        {
          id: "rep-vdocs-3b",
          author: "레퍼런스 매니저",
          authorRole: "reference",
          createdAt: now - 3 * min,
          body: "경고 콜아웃에 3대 병목을 번호 매겨 강조해 두었습니다. 원하시면 여기서 `@리서치 매니저`를 불러 각 병목의 상세 공수 추정까지 바로 이어갈 수 있습니다.",
          draftText: "출시 전 최우선 3대 병목: ① 실제 LLM/2-Kernel 1사이클 관통 ② GitBook형 Hunk Diff & 미니맵 통합 ③ .outline 노드별 [생성] 및 소스 바인딩",
          adopted: true,
          reactions: [],
        },
      ],
    },
    {
      id: "cmt-vdocs-4",
      pinNumber: 4,
      pagePath: VIBE_DOCS_REPORT_PATH,
      targetKind: "block",
      lineFrom: 185,
      lineTo: 185,
      quote: "## 6. ✨ AI 이어쓰기 체험 존",
      resolved: false,
      replies: [
        {
          id: "rep-vdocs-4a",
          author: "리소스 매니저",
          authorRole: "resource",
          createdAt: now - 2 * min,
          body: "이 섹션 아래 빈 줄에 커서를 두고 `Alt+\\` 또는 상단 `✨ AI 이어쓰기` 버튼을 누르면 보고서 전용 Ghost Text가 즉시 제안됩니다. `Tab`이나 `→`로 수락해 보세요!",
          reactions: [],
        },
      ],
    },
  ];
}
