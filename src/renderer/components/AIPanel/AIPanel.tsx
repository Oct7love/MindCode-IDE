/**
 * AI 面板：面板头（对话标题、新建、历史、更多、关闭）+ 待确认的修改 + 对话视图。
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { UnifiedChatView } from "./UnifiedChatView";
import { ConversationList } from "./ConversationList";
import { PendingChanges } from "./PendingChanges";
import { useAIStore } from "../../stores";
import { isImeKey } from "../../utils/keyboard";
import { McIcons } from "../McIcons";
import "./AIPanel.css";

interface AIPanelProps {
  onOpenFolder?: () => void;
  onClose: () => void;
  width: number;
  isResizing?: boolean;
}

/** “更多操作”里需要再点一次确认的两项 */
type Confirming = "clear" | "delete" | null;

export const AIPanel: React.FC<AIPanelProps> = ({ onClose, width, isResizing, onOpenFolder }) => {
  const conversations = useAIStore((state) => state.conversations);
  const activeConversationId = useAIStore((state) => state.activeConversationId);
  const createConversation = useAIStore((state) => state.createConversation);
  const renameConversation = useAIStore((state) => state.renameConversation);
  const clearConversation = useAIStore((state) => state.clearConversation);
  const deleteConversation = useAIStore((state) => state.deleteConversation);
  const isGenerating = useAIStore((state) => state.isLoading);

  const [showHistory, setShowHistory] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [draftTitle, setDraftTitle] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  const conversation = conversations.find((c) => c.id === activeConversationId);
  const title = conversation?.title || "新对话";

  const closeMenu = useCallback((): void => {
    setShowMenu(false);
    setConfirming(null);
  }, []);

  // 点菜单外面或按 Esc 关闭
  useEffect(() => {
    if (!showMenu) return;
    const onMouseDown = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) closeMenu();
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape") closeMenu();
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showMenu, closeMenu]);

  useEffect(() => {
    if (draftTitle === null) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
    // 只在进入重命名时聚焦一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftTitle === null]);

  // 历史和对话各有一套标题栏，互相替换：刚按过的按钮没了，焦点接到新的那一套上，键盘才能接着走
  const shownHistory = useRef(showHistory);
  useEffect(() => {
    if (shownHistory.current === showHistory) return;
    shownHistory.current = showHistory;
    if (document.activeElement !== document.body) return;
    const next = showHistory ? '[aria-label="返回对话"]' : '[data-testid="ai-title"]';
    barRef.current?.querySelector<HTMLElement>(next)?.focus();
  }, [showHistory]);

  const commitRename = (): void => {
    const next = (draftTitle ?? "").trim();
    if (conversation && next && next !== conversation.title) {
      renameConversation(conversation.id, next);
    }
    setDraftTitle(null);
  };

  const keepFromOutsideClose = (e: React.MouseEvent): void => {
    if (showHistory) e.stopPropagation();
  };

  const runConfirmed = (kind: Exclude<Confirming, null>): void => {
    // 回复写的是“当前对话的最后一条消息”：生成到一半清空或删除，回复会落进别的对话
    if (isGenerating) return;
    if (confirming !== kind) {
      setConfirming(kind);
      return;
    }
    if (conversation) {
      if (kind === "clear") clearConversation(conversation.id);
      else deleteConversation(conversation.id);
    }
    closeMenu();
  };

  const closeButton = (
    <button
      type="button"
      className="ai-ctx-btn mc-icon-button"
      title="关闭面板"
      aria-label="关闭面板"
      onClick={onClose}
    >
      <McIcons.Close size={15} />
    </button>
  );

  return (
    <div className="ai-panel" style={{ width }}>
      {/* 面板头在历史列表外面：按下时拦住，否则列表先被“点外面就关”关掉，这次点击就落空了 */}
      <div ref={barRef} className="ai-ctx-bar" onMouseDown={keepFromOutsideClose}>
        {showHistory ? (
          <>
            <button
              type="button"
              className="ai-ctx-btn mc-icon-button"
              title="返回对话"
              aria-label="返回对话"
              onClick={() => setShowHistory(false)}
            >
              <McIcons.ChevronLeft size={15} />
            </button>
            <h3 className="ai-ctx-heading">历史对话</h3>
            <div className="ai-ctx-bar-actions">
              <button
                type="button"
                className="ai-ctx-new"
                onClick={() => {
                  createConversation();
                  setShowHistory(false);
                }}
              >
                <McIcons.Plus size={13} />
                新建
              </button>
              {closeButton}
            </div>
          </>
        ) : (
          <>
            {draftTitle !== null ? (
              <input
                ref={titleInputRef}
                type="text"
                className="ai-ctx-title-input"
                aria-label="对话标题"
                value={draftTitle}
                maxLength={80}
                onChange={(e) => setDraftTitle(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (isImeKey(e)) return;
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") setDraftTitle(null);
                }}
              />
            ) : (
              <button
                type="button"
                className="ai-ctx-title"
                data-testid="ai-title"
                title={`${title}（点击查看历史对话）`}
                onClick={() => setShowHistory(true)}
              >
                <span className="ai-ctx-title-text">{title}</span>
                <McIcons.ChevronDown size={12} />
              </button>
            )}

            <div className="ai-ctx-bar-actions">
              <button
                type="button"
                className="ai-ctx-btn mc-icon-button"
                title="新建对话"
                aria-label="新建对话"
                onClick={createConversation}
              >
                <McIcons.Plus size={15} />
              </button>
              <button
                type="button"
                className="ai-ctx-btn mc-icon-button"
                title="历史对话"
                aria-label="历史对话"
                onClick={() => setShowHistory(true)}
              >
                <McIcons.History size={15} />
              </button>
              <div className="ai-ctx-more" ref={menuRef}>
                <button
                  type="button"
                  className={`ai-ctx-btn mc-icon-button${showMenu ? " active" : ""}`}
                  data-testid="ai-more"
                  title="更多操作"
                  aria-label="更多操作"
                  aria-haspopup="menu"
                  aria-expanded={showMenu}
                  onClick={() => (showMenu ? closeMenu() : setShowMenu(true))}
                >
                  <McIcons.More size={15} />
                </button>
                {showMenu && (
                  <div className="ai-ctx-menu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="ai-ctx-menu-item"
                      onClick={() => {
                        closeMenu();
                        setDraftTitle(title);
                      }}
                    >
                      重命名
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`ai-ctx-menu-item${confirming === "clear" ? " confirming" : ""}`}
                      disabled={isGenerating}
                      title={isGenerating ? "回复还在生成，停止后才能清空" : undefined}
                      onClick={() => runConfirmed("clear")}
                    >
                      {confirming === "clear" ? "确认清空" : "清空对话"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`ai-ctx-menu-item${confirming === "delete" ? " confirming" : ""}`}
                      disabled={isGenerating}
                      title={isGenerating ? "回复还在生成，停止后才能删除" : undefined}
                      onClick={() => runConfirmed("delete")}
                    >
                      {confirming === "delete" ? "确认删除" : "删除对话"}
                    </button>
                  </div>
                )}
              </div>
              {closeButton}
            </div>
          </>
        )}
      </div>

      <PendingChanges />
      <UnifiedChatView isResizing={isResizing} onOpenFolder={onOpenFolder} />
      <ConversationList isOpen={showHistory} onClose={() => setShowHistory(false)} />
    </div>
  );
};
