import type { CommentThread } from "./comments-store";
import type { DocLibraryItem } from "./doc-library-store";

import parisEiffelImg from "../sample-assets/paris-eiffel-seine.jpg?inline";
import parisMaraisImg from "../sample-assets/paris-marais-cafe.jpg?inline";
import parisGuidePdf from "../sample-assets/paris-itinerary-guide.pdf?inline";
import parisSeineMp4 from "../sample-assets/paris-seine-clip.mp4?inline";

export const PARIS_FOLDER = "여행 블로그";
export const PARIS_ASSETS_FOLDER = `${PARIS_FOLDER}/자료`;
export const PARIS_OUTLINE_PATH = `${PARIS_FOLDER}/파리 여행 개요.outline`;
export const PARIS_BLOG_PATH = `${PARIS_FOLDER}/프랑스 파리 여행.md`;

export const PARIS_EIFFEL_IMG_PATH = `${PARIS_ASSETS_FOLDER}/에펠탑_센강_노을.jpg`;
export const PARIS_MARAIS_IMG_PATH = `${PARIS_ASSETS_FOLDER}/마레지구_카페_크루아상.jpg`;
export const PARIS_GUIDE_PDF_PATH = `${PARIS_ASSETS_FOLDER}/파리_4박5일_미술관_동선_가이드.pdf`;
export const PARIS_SEINE_VIDEO_PATH = `${PARIS_ASSETS_FOLDER}/센강_에펠탑_야경_클립.mp4`;

export const PARIS_BINARY_ASSETS: Array<[string, string]> = [
  [PARIS_EIFFEL_IMG_PATH, parisEiffelImg],
  [PARIS_MARAIS_IMG_PATH, parisMaraisImg],
  [PARIS_GUIDE_PDF_PATH, parisGuidePdf],
  [PARIS_SEINE_VIDEO_PATH, parisSeineMp4],
];

const BASE = Date.UTC(2026, 11, 23, 6, 30, 0);

/**
 * Full dummy `.outline` scaffold (`@vibe/outliner/dto` v1.0.0) for a 4N5D Paris travel blog.
 */
export const PARIS_OUTLINE_CONTENT = JSON.stringify(
  {
    version: "1.0.0",
    id: "paris-travel-blog-outline-2026",
    title: "파리 여행 개요",
    defaultView: "bullets",
    createdAt: BASE,
    updatedAt: BASE,
    rootNodes: [
      {
        id: "paris-1",
        text: "1. 프롤로그 — 왜 지금 파리인가 (4박 5일 컨셉 & 핵심 동선)",
        note: "첫 파리 여행자 기준으로 '미술관 2곳 + 동네 산책 3곳 + 노을 2번' 리듬으로 짠 블로그 도입부",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "paris-1-1",
            text: "여행 컨셉: 랜드마크 도장 깨기 대신, 오전엔 미술관·오후엔 동네 카페·해 질 녘엔 센강으로 이어지는 여유로운 4박 5일 #파리여행 #프롤로그",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-1-2",
            text: "대표 히어로 컷: 골든아워 알렉상드르 3세 다리에서 바라본 에펠탑과 센강 윤슬",
            file: { target: PARIS_EIFFEL_IMG_PATH },
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-1-3",
            text: "전체 4박 5일 동선·예산 요약표는 [[파리_4박5일_미술관_동선_가이드.pdf]] 기준으로 상단 요약 박스에 배치",
            file: { target: PARIS_GUIDE_PDF_PATH },
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
      {
        id: "paris-2",
        text: "2. Day 1 — 센강 좌안·우안 첫인상 & 에펠탑 골든아워",
        note: "파리 도착 첫날, 시차 적응 겸 걷기 좋은 에펠탑~센강 핵심 산책 코스",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "paris-2-1",
            text: "오전: 트로카데로 광장 → 예나 다리 → 샹 드 마르스 공원 도보 루트 (오전 9시 이전 방문해야 인파·역광 회피)",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-2-2",
            text: "오후~노을: 바토무슈 센강 유람선 탑승 후 매시 정각 5분간 반짝이는 에펠탑 화이트 스파클 감상",
            file: { target: PARIS_SEINE_VIDEO_PATH },
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-2-3",
            text: "저녁: 뤼 클레르(Rue Cler) 시장 골목에서 바게트·치즈·내추럴 와인으로 첫날 마무리",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
      {
        id: "paris-3",
        text: "3. Day 2 — 루브르 & 오르세, 하루에 끝내는 파리 미술관 동선",
        note: "휴관일·야간 개장·입구 선택만으로 대기 시간을 90분 이상 줄이는 실전 미술관 팁",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "paris-3-1",
            text: "루브르 박물관 공략: 화요일 휴관 주의, 피라미드 대신 카루젤 지하 입구 이용 → 드농관(모나리자·사모트라케의 니케) 우선 동선 (Paris je t'aime, 2026)",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-3-2",
            text: "점심 & 휴식: 튈르리 정원 산책 후 안젤리나(Angelina) 쇼콜라 쇼로 당 충전",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-3-3",
            text: "오르세 미술관: 월요일 휴관 · 목요일 21:45 야간 개장 추천, 5층 인상파 갤러리(모네·르누아르·고흐)와 대형 시계창 포토 스팟",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
      {
        id: "paris-4",
        text: "4. Day 3 — 마레지구 모닝 카페 & 몽마르트르 노을",
        note: "파리지앵의 일상 감성이 가장 진하게 묻어나는 골목 산책과 노을 포인트",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "paris-4-1",
            text: "오전: 보주 광장(Place des Vosges) 산책 후 마레지구 노천 테이블에서 갓 구운 크루아상과 카페 크렘",
            file: { target: PARIS_MARAIS_IMG_PATH },
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-4-2",
            text: "오후: 프랑 부르주아 거리 편집숍 투어 → 시테섬 노트르담 대성당 외관 & 셰익스피어 앤 컴퍼니 서점",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-4-3",
            text: "노을: 사크레쾨르 대성당 계단에서 내려다보는 파리 시내 파노라마 & 테르트르 광장 화가 거리",
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
      {
        id: "paris-5",
        text: "5. 실전 여행 팁 & 4박 5일 경비 체크리스트",
        note: "블로그 말미에 독자가 바로 저장해 쓸 수 있는 예약·교통·예산 요약 섹션",
        createdAt: BASE,
        updatedAt: BASE,
        children: [
          {
            id: "paris-5-1",
            text: "파리 뮤지엄 패스(48h/96h) 구매 후에도 루브르 시간대별 온라인 사전 예약 필수 (수·금 21:45 야간 개장 활용)",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-5-2",
            text: "교통: 나비고 이지(Navigo Easy) 카드 + 지상 구간에서 에펠탑이 보이는 지하철 6호선(Bir-Hakeim~Passy) 추천",
            nodeType: "todo",
            isCompleted: true,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-5-3",
            text: "1인 지상 경비 예상: 약 €1,255 (마레/생제르맹 부티크 호텔 4박 €760 · 식비 €340 · 뮤지엄패스/유람선/교통 €155)",
            nodeType: "todo",
            isCompleted: false,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
          {
            id: "paris-5-4",
            text: "발행 전 최종 검수: 본문 사진 출처·구글맵 핀 링크·루브르/오르세 최신 입장료(€22~€32) 재확인",
            nodeType: "todo",
            isCompleted: false,
            children: [],
            createdAt: BASE,
            updatedAt: BASE,
          },
        ],
      },
    ],
  },
  null,
  2,
);

export const PARIS_BLOG_STARTER_CONTENT = `# 프랑스 파리 4박 5일 여행기

`;

export function createParisLibrarySeed(forDocPath: string): DocLibraryItem[] {
  const items: DocLibraryItem[] = [
    {
      id: "paris-lib-img-eiffel",
      kind: "image",
      title: "에펠탑_센강_노을.jpg",
      insertText: "![[에펠탑_센강_노을.jpg]]",
      meta: "볼트 이미지 · 여행 블로그/자료",
      excerpt: "골든아워 노을빛 아래 센강과 에펠탑이 함께 담긴 블로그 대표 히어로 컷입니다.",
      path: PARIS_EIFFEL_IMG_PATH,
      selectedForAi: true,
    },
    {
      id: "paris-lib-img-marais",
      kind: "image",
      title: "마레지구_카페_크루아상.jpg",
      insertText: "![[마레지구_카페_크루아상.jpg]]",
      meta: "볼트 이미지 · 여행 블로그/자료",
      excerpt: "마레지구 아침 햇살 속 노천 테이블의 크루아상과 카페 크렘 감성 사진입니다.",
      path: PARIS_MARAIS_IMG_PATH,
      selectedForAi: true,
    },
    {
      id: "paris-lib-pdf-guide",
      kind: "pdf",
      title: "파리_4박5일_미술관_동선_가이드.pdf",
      insertText: "[[파리_4박5일_미술관_동선_가이드.pdf]]",
      meta: "볼트 PDF · 2쪽 · 여행 블로그/자료",
      excerpt: "Day 1~3 핵심 동선, 루브르·오르세 휴관일 및 야간 개장, 나비고 교통·1인 지상비(€1,255) 요약 가이드입니다.",
      path: PARIS_GUIDE_PDF_PATH,
      selectedForAi: true,
    },
    {
      id: "paris-lib-video-seine",
      kind: "video",
      title: "센강_에펠탑_야경_클립.mp4",
      insertText: "![[센강_에펠탑_야경_클립.mp4]]",
      meta: "볼트 동영상 · MP4 · 여행 블로그/자료",
      excerpt: "바토무슈 유람선과 센강 야경 분위기를 본문에 임베드하거나 참고할 수 있는 현장 영상 클립입니다.",
      path: PARIS_SEINE_VIDEO_PATH,
      selectedForAi: true,
    },
    {
      id: "paris-lib-web-parisjetaime",
      kind: "web",
      title: "Paris je t'aime — 파리 관광청 공식 여행 가이드",
      insertText: "[Paris je t'aime 공식 가이드](https://parisjetaime.com/eng/)",
      meta: "외부 웹 링크 · parisjetaime.com",
      excerpt: "파리 공식 관광청의 미술관 무료 야간 개장(매월 첫째 금요일), 티켓 예약 및 교통 안내 페이지입니다.",
      url: "https://parisjetaime.com/eng/",
      selectedForAi: true,
    },
    {
      id: "paris-lib-web-louvre",
      kind: "web",
      title: "Musée du Louvre — 공식 관람 시간 & 티켓 예매",
      insertText: "[루브르 박물관 공식 안내](https://www.louvre.fr/en/visit)",
      meta: "외부 웹 링크 · louvre.fr",
      excerpt: "루브르 박물관 공식 운영 시간(화요일 휴관, 수·금 21:45 야간 개장), 카루젤 입구 및 오디오 가이드 정보입니다.",
      url: "https://www.louvre.fr/en/visit",
      selectedForAi: false,
    },
  ];

  if (forDocPath === PARIS_BLOG_PATH) {
    items.unshift({
      id: "paris-lib-outline",
      kind: "outline",
      title: "파리 여행 개요.outline",
      insertText: "[[파리 여행 개요.outline]]",
      meta: "볼트 아웃라인 · 여행 블로그",
      excerpt: "프롤로그 → Day 1(센강/에펠탑) → Day 2(루브르/오르세) → Day 3(마레/몽마르트르) → 경비 체크리스트 뼈대입니다.",
      path: PARIS_OUTLINE_PATH,
      selectedForAi: true,
    });
  }

  return [...items, ...createParisHighlightSeed()];
}

export function createParisHighlightSeed(): DocLibraryItem[] {
  return [
    {
      id: "paris-hl-user-pdf",
      kind: "highlight",
      origin: "user",
      title: "피라미드 대신 카루젤 지하 입구 이용 시 대기 90분 단축",
      insertText:
        "> 피라미드 정문 대신 카루젤(Carrousel du Louvre) 지하 입구를 이용하면 성수기에도 대기 시간을 90분 이상 줄일 수 있다. (파리_4박5일_미술관_동선_가이드.pdf, p.2)",
      meta: "내 밑줄 · 파리_4박5일_미술관_동선_가이드.pdf · p.2",
      sourceRef: "파리_4박5일_미술관_동선_가이드.pdf · p.2",
      excerpt:
        "루브르 박물관은 화요일 휴관이며 수·금 21:45 야간 개장을 운영한다. 피라미드 정문 대신 카루젤 지하 입구를 이용하면 대기 시간을 90분 이상 줄이고 드농관(모나리자·사모트라케의 니케)으로 바로 진입할 수 있다.",
      path: PARIS_GUIDE_PDF_PATH,
      page: 2,
      selectedForAi: true,
    },
    {
      id: "paris-hl-ai-rhythm",
      kind: "highlight",
      origin: "ai",
      title: "미술관 2곳 + 동네 산책 3곳 + 노을 2번 4박 5일 리듬",
      insertText:
        "> 첫 파리 여행자에게는 '오전 미술관 · 오후 동네 카페 · 해 질 녘 센강' 리듬으로 짠 4박 5일 동선이 피로도와 몰입도 균형이 가장 좋다.",
      meta: "AI 발췌 · AI 채팅 대화",
      sourceRef: "AI 채팅 대화",
      excerpt:
        "랜드마크 도장 깨기 대신 '미술관 2곳(루브르·오르세) + 동네 산책 3곳(생제르맹·마레·몽마르트르) + 노을 2번(알렉상드르 3세 다리·사크레쾨르)' 리듬으로 구성하면 블로그 스토리라인이 자연스럽게 이어집니다.",
      selectedForAi: true,
    },
    {
      id: "paris-hl-comment-louvre",
      kind: "highlight",
      origin: "comment",
      title: "루브르 야간 개장은 수·금 21:45, 오르세는 목요일 21:45",
      insertText:
        "> 루브르 박물관 야간 개장은 수요일·금요일 21:45까지, 오르세 미술관은 목요일 21:45까지 운영된다. (Paris je t'aime, 2026)",
      meta: "코멘트 근거 · 팩트체크 매니저",
      sourceRef: "louvre.fr · 팩트체크 매니저",
      excerpt:
        "루브르 공식 안내 기준으로 화요일 휴관, 수·금 21:45 야간 개장이며, 오르세 미술관은 월요일 휴관·목요일 21:45 야간 개장입니다. 뮤지엄 패스 소지자도 시간대별 사전 예약이 필수입니다.",
      url: "https://www.louvre.fr/en/visit",
      selectedForAi: false,
    },
  ];
}

export function createParisSeedThreads(): CommentThread[] {
  const now = Date.now();
  const min = 60_000;
  return [
    {
      id: "cmt-paris-1",
      pagePath: PARIS_OUTLINE_PATH,
      targetKind: "node",
      nodeId: "paris-2-2",
      quote: "오후~노을: 바토무슈 센강 유람선 탑승 후 매시 정각 5분간 반짝이는 에펠탑 화이트 스파클 감상",
      resolved: false,
      replies: [
        {
          id: "rep-paris-1a",
          author: "나",
          authorRole: "user",
          createdAt: now - 38 * min,
          body: "@리소스 매니저 여기 바토무슈 영상 클립이랑 에펠탑 골든아워 사진 같이 묶어서 감성 톤으로 풀어줘!",
          reactions: [],
        },
        {
          id: "rep-paris-1b",
          author: "리소스 매니저",
          authorRole: "resource",
          createdAt: now - 36 * min,
          body: "볼트 자료 폴더의 야경 클립과 에펠탑 노을 사진을 연결해 두었습니다. 본문 초안 작성 시 2단 미디어 카드로 배치하면 몰입감이 좋습니다.",
          draftText: "해가 완전히 넘어가기 직전 바토무슈 갑판에 올라서면, 매시 정각 5분간 에펠탑 전체가 은빛으로 반짝이는 화이트 스파클을 센강 한가운데서 마주할 수 있습니다.",
          reactions: ["👍"],
          evidence: [
            {
              sourceType: "resource",
              label: "센강_에펠탑_야경_클립.mp4",
              kindLabel: "볼트 동영상",
              excerpt: "바토무슈 유람선·센강 야경 현장 클립 — 클릭해 오른쪽 탭에서 바로 재생할 수 있습니다.",
              vaultPath: PARIS_SEINE_VIDEO_PATH,
            },
            {
              sourceType: "resource",
              label: "에펠탑_센강_노을.jpg",
              kindLabel: "볼트 이미지",
              excerpt: "알렉상드르 3세 다리 방면 골든아워 에펠탑·센강 대표 히어로 컷입니다.",
              vaultPath: PARIS_EIFFEL_IMG_PATH,
            },
          ],
        },
      ],
    },
    {
      id: "cmt-paris-2",
      pagePath: PARIS_OUTLINE_PATH,
      targetKind: "node",
      nodeId: "paris-3-1",
      quote: "루브르 박물관 공략: 화요일 휴관 주의, 피라미드 대신 카루젤 지하 입구 이용 → 드농관 우선 동선",
      resolved: false,
      replies: [
        {
          id: "rep-paris-2a",
          author: "레퍼런스 매니저",
          authorRole: "reference",
          createdAt: now - 22 * min,
          body: "파리 관광청(Paris je t'aime) 및 루브르 공식 안내 기준 최신 정보 확인 완료! 비유럽(non-EU) 성인 입장료(€32)와 수·금 야간 개장(21:45), 매월 첫째 금요일 18:00 무료 입장 팁을 함께 넣으면 독자 만족도가 높습니다.",
          draftText: "루브르 박물관은 매주 화요일 휴관이며, 피라미드 정문 대신 카루젤(Carrousel du Louvre) 지하 입구를 이용하면 대기 시간을 크게 줄일 수 있습니다 (Paris je t'aime, 2026).",
          reactions: [],
          evidence: [
            {
              sourceType: "reference",
              label: "Paris je t'aime — 파리 관광청 공식 여행 가이드",
              kindLabel: "외부 웹 링크",
              author: "Paris je t'aime",
              year: "2026",
              citationText: "(Paris je t'aime, 2026)",
              excerpt: "루브르 사전 시간 예약 필수, 카루젤 지하 입구 빠른 통과 및 첫째 금요일 무료 야간 개장 정보.",
            },
            {
              sourceType: "resource",
              label: "파리_4박5일_미술관_동선_가이드.pdf (p.2)",
              kindLabel: "볼트 PDF",
              excerpt: "Louvre closed Tuesdays; late night Wed & Fri until 21:45 · Musee d'Orsay closed Mondays.",
              vaultPath: PARIS_GUIDE_PDF_PATH,
            },
          ],
        },
      ],
    },
    {
      id: "cmt-paris-3",
      pagePath: PARIS_OUTLINE_PATH,
      targetKind: "node",
      nodeId: "paris-4-1",
      quote: "오전: 보주 광장(Place des Vosges) 산책 후 마레지구 노천 테이블에서 갓 구운 크루아상과 카페 크렘",
      resolved: false,
      replies: [
        {
          id: "rep-paris-3a",
          author: "나",
          authorRole: "user",
          createdAt: now - 11 * min,
          body: "이 파트에 마레지구 크루아상 사진 크게 넣고, 아침 9시 오픈하는 로컬 블랑주리 추천도 한 줄 추가할까?",
          reactions: [],
        },
        {
          id: "rep-paris-3b",
          author: "리서치 매니저",
          authorRole: "research",
          createdAt: now - 9 * min,
          body: "좋습니다! 보주 광장 도보 5분 거리 노천 카페 루트와 함께 '아침 크루아상 + 카페 크렘 약 €7~9' 실전 가격대까지 넣으면 블로그 체류 시간이 확 올라갑니다.",
          reactions: ["✨"],
          evidence: [
            {
              sourceType: "resource",
              label: "마레지구_카페_크루아상.jpg",
              kindLabel: "볼트 이미지",
              excerpt: "마레지구 아침 노천 테이블 크루아상·카페 크렘 감성 컷입니다.",
              vaultPath: PARIS_MARAIS_IMG_PATH,
            },
          ],
        },
      ],
    },
    {
      id: "cmt-paris-4",
      pagePath: PARIS_OUTLINE_PATH,
      targetKind: "node",
      nodeId: "paris-5-3",
      quote: "1인 지상 경비 예상: 약 €1,255 (마레/생제르맹 부티크 호텔 4박 €760 · 식비 €340 · 뮤지엄패스/유람선/교통 €155)",
      resolved: false,
      replies: [
        {
          id: "rep-paris-4a",
          author: "리서치 매니저",
          authorRole: "research",
          createdAt: now - 4 * min,
          body: "PDF 가이드 2쪽 예산표 기준으로 항목을 맞췄습니다. 본문으로 옮길 때 마크다운 표(항목 / 유로 / 원화 환산)로 자동 변환할 수 있어요.",
          reactions: [],
          evidence: [
            {
              sourceType: "resource",
              label: "파리_4박5일_미술관_동선_가이드.pdf (p.2)",
              kindLabel: "볼트 PDF",
              excerpt: "Boutique Hotel €760 + Meals €340 + Museum Pass/Cruise/Metro €155 = ~€1,255 (excl. flight).",
              vaultPath: PARIS_GUIDE_PDF_PATH,
            },
          ],
        },
      ],
    },
  ];
}
