/**
 * 对话还没开始时的引导：贴着输入框上方的一个品牌标记、一句提问和几条可点的建议。
 * 点击建议只是把文字填进输入框，由用户决定是否发送。
 *
 * 类名用 ai-empty-*：调试面板等处另有各自的 .empty-state，避免互相影响。
 */
import React, { memo } from "react";
import type { AIMode } from "../../stores";
import { McIcons, type McIconProps } from "../McIcons";
import { MindCodeLogo } from "../MindCodeLogo";
import "./EmptyState.css";

interface EmptyStateProps {
  onOpenFolder?: () => void;
  mode: AIMode;
  hasWorkspace: boolean;
  /** 把建议的文字交给外层（填进输入框并聚焦） */
  onPick: (prompt: string) => void;
}

interface Suggestion {
  Icon: React.FC<McIconProps>;
  prompt: string;
}

interface Guide {
  lead: string;
  /** 没打开文件夹时换成这一句；不写就用 lead */
  leadWithoutProject?: string;
  suggestions: Suggestion[];
}

const GUIDES: Record<AIMode, Guide> = {
  chat: {
    lead: "想了解这个项目的什么？",
    leadWithoutProject: "想聊点什么？",
    suggestions: [
      { Icon: McIcons.File, prompt: "解释当前文件在做什么" },
      { Icon: McIcons.Search, prompt: "找出这段代码里可能的问题" },
      { Icon: McIcons.Folder, prompt: "这个项目的入口在哪里" },
    ],
  },
  agent: {
    lead: "交给 Agent 做什么？",
    leadWithoutProject: "先打开一个文件夹，Agent 才能读写代码",
    suggestions: [
      { Icon: McIcons.Check, prompt: "给当前文件补上单元测试" },
      { Icon: McIcons.Bug, prompt: "按报错信息定位并修复问题" },
      { Icon: McIcons.Pencil, prompt: "把这个函数重构得更易读" },
    ],
  },
  plan: {
    lead: "要规划哪件事？",
    suggestions: [
      { Icon: McIcons.ListChecks, prompt: "为这个功能拆出实施步骤" },
      { Icon: McIcons.Diff, prompt: "评估这次改动会影响哪些文件" },
    ],
  },
  debug: {
    lead: "哪里出了问题？",
    suggestions: [
      { Icon: McIcons.Warning, prompt: "分析这段报错的原因" },
      { Icon: McIcons.Terminal, prompt: "帮我给这段逻辑加上诊断日志" },
    ],
  },
};

export const EmptyState: React.FC<EmptyStateProps> = memo((props) => {
  const { mode, hasWorkspace, onPick, onOpenFolder } = props;
  const guide = GUIDES[mode] ?? GUIDES.chat;
  const lead = hasWorkspace ? guide.lead : (guide.leadWithoutProject ?? guide.lead);
  const suggestions = hasWorkspace
    ? guide.suggestions
    : [
        { Icon: McIcons.Folder, prompt: "帮我设计一个项目目录结构" },
        { Icon: McIcons.Warning, prompt: "解释一段报错信息" },
      ];
  return (
    <div className="ai-empty">
      <div className="ai-empty-head">
        <span className="ai-empty-mark">
          <MindCodeLogo size={28} />
        </span>
        <p className="ai-empty-lead">{lead}</p>
      </div>
      {!hasWorkspace && mode === "agent" && onOpenFolder ? (
        <div className="ai-empty-actions">
          <button type="button" className="mc-button" onClick={onOpenFolder}>
            <McIcons.Folder size={14} />
            打开文件夹
          </button>
          <span>也可以直接提问</span>
        </div>
      ) : (
        <div className="ai-empty-suggestions">
          {suggestions.map(({ Icon, prompt }) => (
            <button
              key={prompt}
              type="button"
              className="ai-empty-suggestion"
              onClick={() => onPick(prompt)}
            >
              <Icon size={14} />
              <span>{prompt}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

EmptyState.displayName = "EmptyState";
