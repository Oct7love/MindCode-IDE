import React, { useState, useRef, useEffect, useCallback, memo } from "react";
import { McIcons } from "../McIcons";
import type { Conversation } from "../../stores";
import { useAIStore } from "../../stores";
import { isImeKey } from "../../utils/keyboard";
import { replyPreview } from "./replyText";
import "./ConversationList.css";

interface ConversationListProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  /** 这个对话正在生成回复 */
  isGenerating: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onRename: (title: string) => void;
}

const ConversationItem: React.FC<ConversationItemProps> = memo(
  ({ conversation, isActive, isGenerating, onSelect, onDelete, onRename }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [editTitle, setEditTitle] = useState(conversation.title);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
      if (isEditing && inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      }
    }, [isEditing]);

    const handleDoubleClick = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        setEditTitle(conversation.title);
        setIsEditing(true);
      },
      [conversation.title],
    );

    const handleSave = useCallback(() => {
      const trimmed = editTitle.trim();
      if (trimmed && trimmed !== conversation.title) {
        onRename(trimmed);
      }
      setIsEditing(false);
    }, [editTitle, conversation.title, onRename]);

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        if (isImeKey(e)) return;
        if (e.key === "Enter") handleSave();
        if (e.key === "Escape") {
          e.stopPropagation(); // 只取消改名，不连列表一起关掉
          setEditTitle(conversation.title);
          setIsEditing(false);
        }
      },
      [handleSave, conversation.title],
    );

    const handleDeleteClick = useCallback(
      (e: React.MouseEvent) => {
        e.stopPropagation();
        onDelete();
      },
      [onDelete],
    );

    const messageCount = conversation.messages.length - 1; // 减去初始消息
    const lastMessage = conversation.messages[conversation.messages.length - 1];
    const preview = replyPreview(lastMessage?.content ?? "").slice(0, 50);

    return (
      <div className={`conv-item ${isActive ? "active" : ""}`} onClick={onSelect}>
        <McIcons.Message size={14} className="conv-item-icon" />
        <div className="conv-item-content">
          {isEditing ? (
            <input
              ref={inputRef}
              className="conv-item-input"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onBlur={handleSave}
              onKeyDown={handleKeyDown}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            // 是按钮，键盘才走得到；点击由整行处理
            <button
              type="button"
              className="conv-item-title"
              onDoubleClick={handleDoubleClick}
              title="双击重命名"
            >
              {conversation.title}
            </button>
          )}
          <div className="conv-item-meta">
            <span className="conv-item-count">{messageCount} 条消息</span>
            <span className="conv-item-time">
              {new Date(conversation.createdAt).toLocaleDateString()}
            </span>
          </div>
          {preview && <div className="conv-item-preview">{preview}</div>}
        </div>
        <button
          className="conv-item-delete mc-icon-button"
          aria-label={`删除 ${conversation.title}`}
          onClick={handleDeleteClick}
          disabled={isGenerating}
          title={isGenerating ? "回复还在生成，停止后才能删除" : "删除对话"}
        >
          <McIcons.Trash size={13} />
        </button>
      </div>
    );
  },
);

export const ConversationList: React.FC<ConversationListProps> = memo(({ isOpen, onClose }) => {
  const {
    conversations,
    activeConversationId,
    switchConversation,
    isLoading,
    deleteConversation,
    renameConversation,
    clearConversation,
  } = useAIStore();
  const panelRef = useRef<HTMLDivElement>(null);

  // ESC 关闭
  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isImeKey(e)) onClose();
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  // 点击外部关闭
  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const timer = setTimeout(() => document.addEventListener("mousedown", handleClick), 10);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleClick);
    };
  }, [isOpen, onClose]);

  const handleSelect = useCallback(
    (id: string) => {
      switchConversation(id);
      onClose();
    },
    [switchConversation, onClose],
  );

  const handleDelete = useCallback(
    (id: string) => {
      if (conversations.length === 1) {
        clearConversation(id);
      } else {
        deleteConversation(id);
      }
    },
    [conversations.length, deleteConversation, clearConversation],
  );

  const handleRename = useCallback(
    (id: string, title: string) => {
      renameConversation(id, title);
    },
    [renameConversation],
  );

  if (!isOpen) return null;

  return (
    <div className="conv-list-overlay">
      <div ref={panelRef} className="conv-list-panel">
        <div className="conv-list-body">
          {conversations.length === 0 ? (
            <div className="conv-list-empty">
              <McIcons.Message size={18} className="conv-list-empty-icon" />
              <span>没有历史对话</span>
            </div>
          ) : (
            conversations.map((conv) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                isActive={conv.id === activeConversationId}
                isGenerating={isLoading && conv.id === activeConversationId}
                onSelect={() => handleSelect(conv.id)}
                onDelete={() => handleDelete(conv.id)}
                onRename={(title) => handleRename(conv.id, title)}
              />
            ))
          )}
        </div>
        <div className="conv-list-footer">
          <span className="conv-list-count">{conversations.length} 个对话</span>
        </div>
      </div>
    </div>
  );
});
