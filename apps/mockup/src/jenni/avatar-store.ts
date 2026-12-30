import { notice } from "@just-demo/ui";
import { createStore } from "../app/store";
import type { CommentAuthorRole } from "./comments-store";

const STORAGE_KEY = "vibe:avatars-v1";

export type AvatarMap = Record<CommentAuthorRole, string>;

export const DEFAULT_AVATARS: AvatarMap = {
  user: "/favicon.jpg",
  resource: "/avatar-resource.jpg",
  reference: "/avatar-reference.jpg",
  research: "/avatar-research.jpg",
};

const ROLE_LABELS: Record<CommentAuthorRole, string> = {
  user: "내(You)",
  resource: "리소스 매니저",
  reference: "레퍼런스 매니저",
  research: "리서치 매니저",
};

function loadAvatars(): AvatarMap {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AVATARS };
    const parsed = JSON.parse(raw) as Partial<AvatarMap>;
    return {
      user: parsed.user || DEFAULT_AVATARS.user,
      resource: parsed.resource || DEFAULT_AVATARS.resource,
      reference: parsed.reference || DEFAULT_AVATARS.reference,
      research: parsed.research || DEFAULT_AVATARS.research,
    };
  } catch {
    return { ...DEFAULT_AVATARS };
  }
}

export const avatarStore = createStore<AvatarMap>(loadAvatars());

export function setRoleAvatar(role: CommentAuthorRole, dataUrl: string) {
  const next: AvatarMap = { ...avatarStore.get(), [role]: dataUrl };
  avatarStore.set(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota errors */
  }
}

function fileToSquareDataUrl(file: File, maxSize = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read failed"));
    reader.onload = () => {
      const rawUrl = String(reader.result || "");
      const img = new Image();
      img.onload = () => {
        try {
          const side = Math.min(img.naturalWidth || maxSize, img.naturalHeight || maxSize);
          const sx = Math.max(0, ((img.naturalWidth || side) - side) / 2);
          const sy = Math.max(0, ((img.naturalHeight || side) - side) / 2);
          const outSize = Math.min(maxSize, side || maxSize);
          const canvas = document.createElement("canvas");
          canvas.width = outSize;
          canvas.height = outSize;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(rawUrl);
            return;
          }
          ctx.drawImage(img, sx, sy, side, side, 0, 0, outSize, outSize);
          resolve(canvas.toDataURL("image/jpeg", 0.88));
        } catch {
          resolve(rawUrl);
        }
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

/** Opens a native file picker to change the avatar image for the given role. */
export function pickRoleAvatar(role: CommentAuthorRole) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.style.display = "none";
  document.body.appendChild(input);
  const cleanup = () => {
    window.setTimeout(() => input.remove(), 0);
  };
  input.onchange = async () => {
    const file = input.files?.[0];
    cleanup();
    if (!file) return;
    try {
      const dataUrl = await fileToSquareDataUrl(file);
      setRoleAvatar(role, dataUrl);
      notice(`${ROLE_LABELS[role]} 아이콘 이미지를 변경했습니다.`);
    } catch {
      notice("이미지를 불러오지 못했습니다.");
    }
  };
  input.oncancel = cleanup;
  input.click();
}
