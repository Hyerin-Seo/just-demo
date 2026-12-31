import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Share2, Shuffle, X } from "lucide-react";
import { cx, notice } from "@just-demo/ui";
import { useStore } from "../app/store";

export type MascotShape =
  | "cloud"
  | "star"
  | "diamond"
  | "pentagon"
  | "squircle"
  | "pill"
  | "circle"
  | "triangle"
  | "sun"
  | "hex"
  | "capsule"
  | "ghost";

export type MascotCheeks = "blush" | "rosy" | "peach" | "sparkle" | "freckles" | "none";

export interface MascotConfig {
  name: string;
  color: string;
  shape: MascotShape;
  cheeks: MascotCheeks;
  customizerOpen: boolean;
}

export const MASCOT_COLORS: Array<{ hex: string; label: string }> = [
  { hex: "#a78bfa", label: "보라돌이 라벤더" },
  { hex: "#f2b5b5", label: "올리 핑크" },
  { hex: "#93c5fd", label: "스카이 블루" },
  { hex: "#86efac", label: "민트 그린" },
  { hex: "#fde047", label: "버터 옐로우" },
  { hex: "#fdba74", label: "피치 오렌지" },
  { hex: "#f9a8d4", label: "로즈 핑크" },
  { hex: "#a5b4fc", label: "페리윙클" },
  { hex: "#99f6e4", label: "아쿠아" },
  { hex: "#fca5a5", label: "코랄" },
  { hex: "#d6d3d1", label: "웜 스톤" },
  { hex: "#334155", label: "차콜" },
];

export const MASCOT_SHAPES: Array<{ id: MascotShape; label: string }> = [
  { id: "cloud", label: "구름" },
  { id: "star", label: "별꽃" },
  { id: "diamond", label: "다이아" },
  { id: "pentagon", label: "오각형" },
  { id: "squircle", label: "스쿼클" },
  { id: "pill", label: "말랑 가로" },
  { id: "circle", label: "동글이" },
  { id: "triangle", label: "세모" },
  { id: "sun", label: "햇님" },
  { id: "hex", label: "육각형" },
  { id: "capsule", label: "캡슐" },
  { id: "ghost", label: "유령" },
];

export const MASCOT_CHEEKS: Array<{ id: MascotCheeks; label: string; color: string }> = [
  { id: "blush", label: "화이트 블러셔", color: "rgba(255,255,255,0.58)" },
  { id: "rosy", label: "딸기 볼터치", color: "rgba(244,114,182,0.48)" },
  { id: "peach", label: "복숭아 볼터치", color: "rgba(251,146,60,0.45)" },
  { id: "sparkle", label: "반짝이 볼", color: "rgba(255,255,255,0.85)" },
  { id: "freckles", label: "주근깨", color: "rgba(15,23,42,0.28)" },
  { id: "none", label: "없음", color: "transparent" },
];

const MASCOT_KEY = "just-demo:mascot:v1";

function loadMascot(): MascotConfig {
  try {
    const raw = localStorage.getItem(MASCOT_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<MascotConfig>;
      return {
        name: typeof p.name === "string" && p.name.trim() ? p.name : "보라돌이",
        color: typeof p.color === "string" ? p.color : "#a78bfa",
        shape: (p.shape as MascotShape) || "cloud",
        cheeks: (p.cheeks as MascotCheeks) || "blush",
        customizerOpen: false,
      };
    }
  } catch {
    /* ignore */
  }
  return {
    name: "보라돌이",
    color: "#a78bfa",
    shape: "cloud",
    cheeks: "blush",
    customizerOpen: false,
  };
}

function makeMiniStore<T extends object>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (patch: Partial<T>) => {
      value = { ...value, ...patch };
      subs.forEach((fn) => fn());
    },
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export const mascotStore = makeMiniStore<MascotConfig>(loadMascot());

export function updateMascot(patch: Partial<MascotConfig>) {
  mascotStore.set(patch);
  const next = mascotStore.get();
  try {
    localStorage.setItem(
      MASCOT_KEY,
      JSON.stringify({
        name: next.name,
        color: next.color,
        shape: next.shape,
        cheeks: next.cheeks,
      }),
    );
  } catch {
    /* ignore */
  }
}

export function openMascotCustomizer() {
  mascotStore.set({ customizerOpen: true });
}

export function closeMascotCustomizer() {
  mascotStore.set({ customizerOpen: false });
}

/* ------------------------------------------------------------------ */
/* Cooking-Metaphor AI Recipes Store (Fabric Recipes)                 */
/* ------------------------------------------------------------------ */

export interface AiRecipe {
  id: string;
  title: string;
  desc: string;
  prompt: string;
  custom?: boolean;
}

const RECIPES_KEY = "just-demo:ai-recipes:v1";

export const DEFAULT_AI_RECIPES: AiRecipe[] = [
  {
    id: "rcp-bake-draft",
    title: "하이라이트로 초안 굽기",
    desc: "수집한 하이라이트·메모를 재료로 자연스러운 초안 문단을 완성합니다.",
    prompt: "수집한 하이라이트와 메모들을 재료로 핵심 주장이 또렷한 초안 문단을 구워줘.",
  },
  {
    id: "rcp-outline-broth",
    title: "아웃라인 뼈대 육수 내기",
    desc: "흩어진 아이디어를 서론–본론–결론 구조의 아웃라인으로 정리합니다.",
    prompt: "현재 문서와 열린 탭의 핵심 내용을 바탕으로 설득력 있는 아웃라인 뼈대를 잡아줘.",
  },
  {
    id: "rcp-cite-spoon",
    title: "근거 자료 한 스푼 더하기",
    desc: "라이브러리·PDF 발췌에서 현재 문장을 뒷받침할 근거와 인용을 추가합니다.",
    prompt: "현재 문단의 주장을 뒷받침할 수 있는 근거와 인용을 라이브러리 자료에서 찾아 한 스푼 더해줘.",
  },
  {
    id: "rcp-season-tone",
    title: "문장 결 매끄럽게 버무리기",
    desc: "어색한 연결과 중복 표현을 덜어내고 읽기 좋은 톤으로 다듬습니다.",
    prompt: "지금 작성 중인 글의 군더더기를 덜어내고, 문단 간 연결이 매끄럽게 이어지도록 버무려줘.",
  },
  {
    id: "rcp-taste-critique",
    title: "반론·허점 간 보기 (검토)",
    desc: "독자나 심사위원 입장에서 논리적 비약이나 빠진 근거를 짚어줍니다.",
    prompt: "비판적인 독자 시선으로 이 글의 논리적 허점이나 추가 근거가 필요한 부분을 짚어줘.",
  },
];

function loadRecipes(): AiRecipe[] {
  try {
    const raw = localStorage.getItem(RECIPES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AiRecipe[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_AI_RECIPES;
}

export const recipesStore = makeMiniStore<{ items: AiRecipe[] }>({
  items: loadRecipes(),
});

export function addCustomRecipe(title: string, prompt: string) {
  const cleanTitle = title.trim();
  const cleanPrompt = prompt.trim();
  if (!cleanTitle || !cleanPrompt) return;
  const next: AiRecipe[] = [
    ...recipesStore.get().items,
    {
      id: `rcp-${Date.now()}`,
      title: cleanTitle,
      desc: cleanPrompt.slice(0, 56) + (cleanPrompt.length > 56 ? "…" : ""),
      prompt: cleanPrompt,
      custom: true,
    },
  ];
  recipesStore.set({ items: next });
  try {
    localStorage.setItem(RECIPES_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function removeCustomRecipe(id: string) {
  const next = recipesStore.get().items.filter((r) => r.id !== id);
  recipesStore.set({ items: next });
  try {
    localStorage.setItem(RECIPES_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Cute Plush Mascot SVG (12 Shapes × 12 Colors × 6 Cheeks)           */
/* ------------------------------------------------------------------ */

function renderShapeBody(shape: MascotShape, fill: string) {
  switch (shape) {
    case "cloud":
      return (
        <g fill={fill}>
          <circle cx="34" cy="36" r="18" />
          <circle cx="52" cy="28" r="19" />
          <circle cx="69" cy="38" r="17" />
          <circle cx="66" cy="59" r="18" />
          <circle cx="48" cy="68" r="18" />
          <circle cx="31" cy="57" r="17" />
          <circle cx="50" cy="48" r="21" />
        </g>
      );
    case "star":
      return (
        <path
          fill={fill}
          d="M50 10 C55 21 63 23 74 20 C72 31 76 39 87 45 C77 52 75 60 79 71 C68 70 61 75 56 86 C48 77 40 77 32 84 C32 73 26 66 15 64 C23 55 23 47 16 37 C27 36 33 30 36 19 C43 24 47 20 50 10 Z"
        />
      );
    case "diamond":
      return (
        <rect
          x="21"
          y="21"
          width="58"
          height="58"
          rx="14"
          transform="rotate(45 50 50)"
          fill={fill}
        />
      );
    case "pentagon":
      return (
        <path
          fill={fill}
          d="M50 13 L84 38 C87 40 88 44 87 48 L74 82 C73 85 70 87 66 87 L34 87 C30 87 27 85 26 82 L13 48 C12 44 13 40 16 38 Z"
        />
      );
    case "squircle":
      return <rect x="16" y="16" width="68" height="68" rx="22" fill={fill} />;
    case "pill":
      return <rect x="12" y="23" width="76" height="54" rx="27" fill={fill} />;
    case "circle":
      return <circle cx="50" cy="50" r="36" fill={fill} />;
    case "triangle":
      return (
        <path
          fill={fill}
          d="M44 17 C47 11 53 11 56 17 L85 73 C88 79 84 85 77 85 L23 85 C16 85 12 79 15 73 Z"
        />
      );
    case "sun":
      return (
        <g fill={fill}>
          <circle cx="50" cy="50" r="27" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <rect
              key={deg}
              x="46"
              y="9"
              width="8"
              height="11"
              rx="4"
              transform={`rotate(${deg} 50 50)`}
            />
          ))}
        </g>
      );
    case "hex":
      return (
        <path
          fill={fill}
          d="M50 12 L81 30 C84 32 85 35 85 38 L85 62 C85 65 84 68 81 70 L50 88 L19 70 C16 68 15 65 15 62 L15 38 C15 35 16 32 19 30 Z"
        />
      );
    case "capsule":
      return <rect x="24" y="12" width="52" height="76" rx="26" fill={fill} />;
    case "ghost":
      return (
        <path
          fill={fill}
          d="M21 50 C21 27 33 14 50 14 C67 14 79 27 79 50 L79 80 C79 85 73 87 69 83 L64 78 C61 75 57 75 54 78 L50 82 L46 78 C43 75 39 75 36 78 L31 83 C27 87 21 85 21 80 Z"
        />
      );
  }
}

export function MascotSvg({
  size = 24,
  shape,
  color,
  cheeks,
  faceOnly = true,
  className,
}: {
  size?: number;
  shape?: MascotShape;
  color?: string;
  cheeks?: MascotCheeks;
  faceOnly?: boolean;
  className?: string;
}) {
  const cfg = useStore(mascotStore);
  const s = shape ?? cfg.shape;
  const c = color ?? cfg.color;
  const ch = cheeks ?? cfg.cheeks;
  const isDarkBody = c.toLowerCase() === "#334155";
  const ink = isDarkBody ? "#f8fafc" : "#111827";
  const cheekColor = MASCOT_CHEEKS.find((x) => x.id === ch)?.color ?? "rgba(255,255,255,0.58)";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={cx("fb-mascot-svg", className)}
      aria-hidden="true"
    >
      {renderShapeBody(s, c)}
      {faceOnly && (
        <g>
          {/* Cute closed happy eyes (Ollie style) */}
          <path
            d="M32 45 C35 50 41 50 44 45"
            fill="none"
            stroke={ink}
            strokeWidth="4.6"
            strokeLinecap="round"
          />
          <path
            d="M56 45 C59 50 65 50 68 45"
            fill="none"
            stroke={ink}
            strokeWidth="4.6"
            strokeLinecap="round"
          />
          {/* Smile */}
          <path
            d="M44 54 C46.5 59.5 53.5 59.5 56 54"
            fill="none"
            stroke={ink}
            strokeWidth="4.6"
            strokeLinecap="round"
          />
          {/* Cheeks */}
          {ch === "freckles" ? (
            <g fill={cheekColor}>
              <circle cx="29" cy="54" r="1.6" />
              <circle cx="33" cy="56.5" r="1.6" />
              <circle cx="26.5" cy="57" r="1.4" />
              <circle cx="71" cy="54" r="1.6" />
              <circle cx="67" cy="56.5" r="1.6" />
              <circle cx="73.5" cy="57" r="1.4" />
            </g>
          ) : ch === "sparkle" ? (
            <g fill={cheekColor}>
              <path d="M30 49 L31.6 53.2 L35.8 54.8 L31.6 56.4 L30 60.6 L28.4 56.4 L24.2 54.8 L28.4 53.2 Z" />
              <path d="M70 49 L71.6 53.2 L75.8 54.8 L71.6 56.4 L70 60.6 L68.4 56.4 L64.2 54.8 L68.4 53.2 Z" />
            </g>
          ) : ch !== "none" ? (
            <g fill={cheekColor}>
              <circle cx="30" cy="54.5" r="5" />
              <circle cx="70" cy="54.5" r="5" />
            </g>
          ) : null}
        </g>
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Fabric-Style Minimalist Mascot Customizer Studio Modal             */
/* ------------------------------------------------------------------ */

export function MascotCustomizerModal() {
  const cfg = useStore(mascotStore);
  const [tab, setTab] = useState<"color" | "shape" | "cheeks">("shape");

  useEffect(() => {
    if (!cfg.customizerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || ((e.ctrlKey || e.metaKey) && e.key === "Enter")) {
        e.preventDefault();
        closeMascotCustomizer();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cfg.customizerOpen]);

  if (!cfg.customizerOpen) return null;

  const randomize = () => {
    const color = MASCOT_COLORS[Math.floor(Math.random() * MASCOT_COLORS.length)].hex;
    const shape = MASCOT_SHAPES[Math.floor(Math.random() * MASCOT_SHAPES.length)].id;
    const cheeks = MASCOT_CHEEKS[Math.floor(Math.random() * MASCOT_CHEEKS.length)].id;
    updateMascot({ color, shape, cheeks });
  };

  return createPortal(
    <div className="fb-studio-backdrop" role="dialog" aria-modal="true" aria-label="나만의 AI 캐릭터 커스텀">
      <div className="fb-studio-top">
        <span className="fb-studio-kicker">Meet your own AI...</span>
        <input
          type="text"
          className="fb-studio-name-input"
          value={cfg.name}
          maxLength={18}
          placeholder="보라돌이"
          onChange={(e) => updateMascot({ name: e.target.value })}
        />
      </div>

      {/* Center Mascot Stage */}
      <div className="fb-studio-stage">
        <div className="fb-studio-mascot-float">
          <MascotSvg size={210} />
        </div>
        <div className="fb-studio-stage-actions">
          <button type="button" className="fb-studio-pill-btn" onClick={randomize}>
            <Shuffle size={13} />
            <span>랜덤 조합</span>
          </button>
          <button
            type="button"
            className="fb-studio-pill-btn"
            onClick={() => {
              navigator.clipboard?.writeText(`내 AI 파트너: ${cfg.name} (${cfg.shape})`).catch(() => {});
              notice(`"${cfg.name}" 프로필을 클립보드에 복사했습니다.`);
            }}
          >
            <Share2 size={13} />
            <span>Share</span>
          </button>
        </div>
      </div>

      {/* Right Floating Picker Card (Color | Shape | Cheeks) */}
      <div className="fb-studio-picker">
        <div className="fb-studio-picker-tabs">
          <button
            type="button"
            className={cx("fb-studio-ptab", tab === "color" && "is-active")}
            onClick={() => setTab("color")}
          >
            Color
          </button>
          <button
            type="button"
            className={cx("fb-studio-ptab", tab === "shape" && "is-active")}
            onClick={() => setTab("shape")}
          >
            Shape
          </button>
          <button
            type="button"
            className={cx("fb-studio-ptab", tab === "cheeks" && "is-active")}
            onClick={() => setTab("cheeks")}
          >
            Cheeks
          </button>
        </div>

        {tab === "shape" && (
          <div className="fb-studio-grid">
            {MASCOT_SHAPES.map((sh) => (
              <button
                key={sh.id}
                type="button"
                className={cx("fb-studio-tile", cfg.shape === sh.id && "is-active")}
                title={sh.label}
                onClick={() => updateMascot({ shape: sh.id })}
              >
                <MascotSvg size={32} shape={sh.id} color="#9ca3af" faceOnly={false} />
              </button>
            ))}
          </div>
        )}

        {tab === "color" && (
          <div className="fb-studio-grid">
            {MASCOT_COLORS.map((co) => (
              <button
                key={co.hex}
                type="button"
                className={cx("fb-studio-tile", cfg.color.toLowerCase() === co.hex.toLowerCase() && "is-active")}
                title={co.label}
                onClick={() => updateMascot({ color: co.hex })}
              >
                <span className="fb-studio-color-blob" style={{ background: co.hex }} />
              </button>
            ))}
          </div>
        )}

        {tab === "cheeks" && (
          <div className="fb-studio-cheeks-list">
            {MASCOT_CHEEKS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                className={cx("fb-studio-cheek-row", cfg.cheeks === ch.id && "is-active")}
                onClick={() => updateMascot({ cheeks: ch.id })}
              >
                <MascotSvg size={28} cheeks={ch.id} />
                <span>{ch.label}</span>
                {cfg.cheeks === ch.id && <Check size={13} />}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Bar (Back / Continue Ctrl+Enter) */}
      <div className="fb-studio-footer">
        <button type="button" className="fb-studio-back-btn" onClick={closeMascotCustomizer}>
          <X size={13} />
          <span>닫기</span>
        </button>
        <button
          type="button"
          className="fb-studio-done-btn"
          onClick={() => {
            closeMascotCustomizer();
            notice(`"${cfg.name}" 캐릭터가 적용되었습니다!`);
          }}
        >
          <span>Continue</span>
          <kbd>CTRL</kbd>
          <span>+</span>
          <kbd>↵</kbd>
        </button>
      </div>
    </div>,
    document.body,
  );
}
