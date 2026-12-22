export { AIPanel } from "./AIPanel";
export { UnifiedChatView } from "./UnifiedChatView";
export { ContextChip } from "./ContextChip";
export { ContextPicker } from "./ContextPicker";
export { ModelPicker, MODELS, TOOL_CAPABLE_MODELS } from "./ModelPicker";
export { ConversationList } from "./ConversationList";

// Phase 2 新增组件
export { ConfirmDialog } from "./ConfirmDialog";
export { QueueIndicator } from "./QueueIndicator";
export { EmptyState } from "./EmptyState";

// Phase 3 消息组件
export { AssistantMessage } from "./AssistantMessage";
export { MessageActions } from "./MessageActions";

// Phase 4 Composer + 输入组件
export { ChatComposer } from "./ChatComposer";
export { ModeSelector } from "./ModeSelector";

// 新增组件导出
export { ToolBlock } from "./ToolBlock";
export type { ToolStatus } from "./ToolBlock";
export { WriteFileToolBlock } from "./WriteFileToolBlock";
export { DiffBlock } from "./DiffBlock";
export type { DiffLineType } from "./DiffBlock";
export { TypingIndicator } from "./TypingIndicator";
export { CopyFeedback, useCopyFeedback, copyToClipboard } from "./CopyFeedback";

// Copy 功能组件导出
export { CopyButton } from "./CopyButton";
export { CopyMenu } from "./CopyMenu";
export { MessageContextMenu } from "./MessageContextMenu";
export type { ContextMenuPosition } from "./MessageContextMenu";

// Copy Service 导出
export {
  copyToClipboard as copyToClipboardService,
  copyMessage,
  copyCode,
  copyAllCodeBlocks,
  serializeToPlainText,
  serializeToMarkdown,
  extractCodeBlocks,
} from "./utils/copyService";
export type { CopyFormat, CopyResult, ParsedContent } from "./utils/copyService";

// Hooks 导出
export {
  useChatEngine,
  useComposerState,
  useScrollAnchor,
  useCopyWithFeedback,
  useApplyCode,
  useMultiFileChanges,
} from "./hooks";
export type {
  CopyState,
  CopyFeedback as CopyFeedbackState,
  UseCopyWithFeedbackReturn,
  PendingChange,
} from "./hooks";

// Thinking UI 组件导出
export { ThinkingUI, ThinkingHeader, ThoughtSummary, TraceTimeline } from "./ThinkingUI";
export type { ThinkingUIOutput, TraceEvent as ThinkingTraceEvent } from "./ThinkingUI";

// Diff Preview / Multi File Changes 仅保留类型导出（两个旧组件均未被任何界面挂载，避免把旧样式打进包里）
export type { DiffPreviewProps } from "./DiffPreview";
export type { FileChange } from "./MultiFileChanges";

// Apply Service 导出
export { detectFilePath, cleanCodeForApply, getExtensionForLanguage } from "./utils/applyService";

export type { AIMode, ContextItem, ToolCallStatus, QueuedMessage } from "../../stores";
export type { ModelInfo } from "./ModelPicker";
