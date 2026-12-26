/**
 * 用户消息：上方是发送时引用的上下文（小标签），下面是唯一的一层正文块。
 */
import React, { memo } from "react";
import type { Message } from "../../stores";
import { MarkdownRenderer } from "../MarkdownRenderer";
import { contextIcon } from "./aiIcons";
import { ImagePreview } from "./ImagePreview";

interface UserMessageBlockProps {
  message: Message;
  /** 引用的内容和上一条用户消息一样时不再重复显示标签 */
  hideRefs?: boolean;
}

export const UserMessageBlock: React.FC<UserMessageBlockProps> = memo(({ message, hideRefs }) => (
  <div className="unified-msg unified-msg-user">
    {!hideRefs && message.contexts && message.contexts.length > 0 && (
      <div className="unified-msg-refs">
        {message.contexts.map((ctx) => {
          const Icon = contextIcon(ctx.type);
          return (
            <span key={ctx.id} className="unified-msg-ref" title={ctx.data?.path || ctx.label}>
              <Icon size={11} />
              <span className="unified-msg-ref-label">{ctx.label}</span>
            </span>
          );
        })}
      </div>
    )}
    <div className="unified-msg-body">
      {message.images && message.images.length > 0 && (
        <div className="unified-msg-images">
          {message.images.map((image) => (
            <div key={image.id} className="unified-msg-image">
              <ImagePreview src={image.data} blobUrl={image.blobUrl} alt={image.name || "图片"} />
            </div>
          ))}
        </div>
      )}
      <div className="unified-msg-content">
        <MarkdownRenderer content={message.content} />
      </div>
    </div>
  </div>
));

UserMessageBlock.displayName = "UserMessageBlock";
