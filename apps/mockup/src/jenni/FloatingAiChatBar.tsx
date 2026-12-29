import { ChevronsRight, MessageCircle } from "lucide-react";
import { settings, useStore } from "../app/store";
import { jenniUi } from "./store";

/**
 * Clean ghost launcher (`💬 AI 채팅 >>`) positioned directly above the bottom-right
 * word counter whenever the right AI Chat panel is not open.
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
      className="vds-bottom-ai-chat-btn"
      aria-label="AI 채팅 열기"
      title="AI 채팅 열기"
      onClick={openRightChat}
    >
      <MessageCircle size={14} className="vds-bottom-ai-chat-ico" />
      <span>AI 채팅</span>
      <ChevronsRight size={13} className="vds-bottom-ai-chat-chev" />
    </button>
  );
}
