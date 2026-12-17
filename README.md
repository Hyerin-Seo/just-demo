# just-demo

AI 문서 어시스턴트 목업. 참고 서비스는 [Jenni AI](https://docs.jenni.ai/) 입니다.
AI가 실제로 돌아가는 것보다 **화면에서 어떻게 움직이는지** 를 보여 주는 게 목적입니다.

**1단계(지금)** 는 편집 환경입니다. 마크다운 편집기의 원조인 **옵시디언** 의 기능을 90% 넘게 따라 만들었습니다 (채점 96%).
볼트 · 파일 탐색기 · 탭 · 편집기에 더해 **볼트 전환 · 관리**, **바탕화면에서 끌어 넣기**, **임베드**, **PDF 보기**, 그리고 [VibePatchNote](https://github.com/knee2420/VibePatchNote) 의 **아웃라이너** 를 붙였습니다.
편집기에는 **제니 AI 식 블록 핸들**(`+` · `⋮⋮` · ✨ — 블록과 목록 노드를 끌어 옮기기, 변환 · 강조 · 복제 · 삭제, `/` 메뉴)이 있습니다.
채점표는 [docs/parity/checklist.md](docs/parity/checklist.md), 이어서 조작해 본 기록은 [docs/parity/scenarios.md](docs/parity/scenarios.md) 에 있습니다.

## 실행

Node 24 이상과 pnpm 10 이 필요합니다.

```
pnpm install
pnpm dev          # 목업 → http://localhost:5190
pnpm test         # 자동 테스트
pnpm typecheck    # 타입 검사
pnpm build        # 배포용 빌드 (apps/mockup/dist)
```

처음 열면 견본 볼트 `Just Demo` 가 들어 있습니다. 고친 내용은 브라우저에 저장되고, 설정(왼쪽 아래 톱니) → **Reset demo vault** 로 처음 상태로 돌아갑니다.
왼쪽 아래 볼트 이름을 누르면 볼트 목록과 **Manage vaults...** 가 나옵니다. 새 볼트를 만들거나 컴퓨터의 폴더를 볼트로 가져올 수 있고, 볼트마다 파일 · 탭 · 설정을 따로 저장합니다.
임베드 · PDF · 아웃라인은 견본 볼트의 `임베드` 노트와 `3. 자료/아웃라인/목차` 에서 바로 볼 수 있습니다.

## 구조

화면과 상관없는 규칙(모델)과 React 화면을 나눠, 다음 단계(AI 기능)에서 패키지를 그대로 가져다 쓸 수 있게 했습니다.

| 폴더 | 하는 일 |
| --- | --- |
| `packages/vault` | 볼트(파일 시스템). 파일 · 폴더 만들기 · 옮기기 · 지우기(휴지통), 이름 바꾸면 링크 고치기, 링크 찾기, 백링크, 태그, 검색 |
| `packages/file-explorer` | 파일 탐색기. 트리 · 정렬 · 여러 개 선택 · 키보드 · 끌어 옮기기 · 오른쪽 클릭 메뉴 · 그 자리 이름 바꾸기 |
| `packages/tab-layout` | 탭 · 화면 나누기. 나눈 칸 트리, 탭 끌어 옮기기 · 가장자리에 놓아 나누기, 탭마다 뒤로 · 앞으로, 고정 · 연결 |
| `packages/editor` | 편집기. CodeMirror 6 위의 라이브 프리뷰 · 소스 모드 · 읽기 보기, 자동 완성, 접기, 수식 · Mermaid · 각주 · 콜아웃, 미리보기 창, 임베드(`![[노트#제목]]` · `#^블록` · 그림 · 소리 · 영상 · PDF · 캔버스 · ` ```query `), PDF 보기, 첨부 가져오기, 웹 글 → 마크다운, 블록 핸들 · `/` 메뉴 (`blocks.ts` · `block-handle.tsx`) |
| `packages/outliner` | 아웃라이너 엔진. VibePatchNote `add-WSYIWYM-engine` 브랜치의 패키지를 그대로 가져옴 (자체 테스트 81개) |
| `packages/ui` | 공통 화면 조각. 메뉴 · 확인 창 · 알림 · 고르기 창, 옵시디언과 같은 CSS 변수 |
| `apps/mockup` | 위 패키지를 묶은 목업 앱. 리본 · 사이드바(파일 · 검색 · 태그 · 개요 · 백링크) · 명령 팔레트 · 빠른 전환 · 설정 · 볼트 전환(`app/vaults.ts`, `app/vault-switcher.tsx`), 아웃라이너 플러그인 이식(`src/outline/`) |

모양(색 · 크기 · 간격)은 옵시디언 1.15 앱 안의 CSS 값을 그대로 옮겼습니다. 원본 변수 목록은 `docs/parity/obsidian-1.15-tokens.raw.txt` 입니다.

## 주요 단축키

| 키 | 하는 일 |
| --- | --- |
| Ctrl+O | 빠른 전환 (없는 이름이면 새로 만들기, Ctrl+Enter 새 탭) |
| Ctrl+P | 명령 팔레트 |
| Ctrl+E | 읽기 보기 ↔ 편집 |
| Ctrl+Shift+F | 검색 |
| Alt+N · Alt+T · Alt+W | 새 노트 · 새 탭 · 탭 닫기 (브라우저가 Ctrl 쪽을 먼저 가져가서 Alt로 대신) |
| Ctrl+클릭 | 링크 · 파일을 새 탭으로 |
| Alt+클릭 | 탐색기에서 하나씩 골라 담기 |
