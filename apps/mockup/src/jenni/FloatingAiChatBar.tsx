import { Sparkles } from "lucide-react";
import { settings, useStore } from "../app/store";
import { jenniUi } from "./store";

/**
 * Jenni AI-style compact floating "AI 채팅" launcher button.
 * Docked unobtrusively at the bottom-right corner whenever the right AI Chat panel is closed.
 */
export function FloatingAiChatBar() {
  const s = useStore(settings);
  const j = useStore(jenniUi);

  const isChatOpenOnRight = s.rightOpen && j.rightPanelMode !== "review" && j.rightPanelMode !== "comments";
  if (isChatOpenOnRight) return null;

  const openRightChat = () => {
    settings.set({ rightOpen: true });
    jenniUi.set({
      rightPanelMode: "chat",
      chatFocusNonce: jenniUi.get().chatFocusNonce + 1,
    });
  };

  return (
    <button
      type="button"
      className="jenni-ai-launcher-btn"
      aria-label="AI 채팅 열기"
      title="AI 채팅 패널 열기"
      onClick={openRightChat}
    >
      <Sparkles size={14} className="jenni-ai-launcher-ico" />
      <span>AI 채팅</span>
    </button>
  );
}
