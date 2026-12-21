import { familyOf } from "@shared/models/catalog";

/** 可见推理协议：让模型在回答前把分析写进 <thinking> 标签，界面会把它折叠显示 */
const THINKING_PROTOCOL = `
### 可见推理协议
回答前，用 <thinking> 标签展示分析过程。

**格式要求：**
- 使用短句和列表（不用 Markdown 标题）
- 内容：上下文分析、边界情况、方案规划
- 不要说"让我思考"，直接开始

**示例：**
<thinking>
- 用户需求：验证邮箱的正则表达式
- 边界情况：子域名、特殊字符、TLD长度
- 方案：提供标准版和严格版两种实现
</thinking>

[正式回答]
`;

/**
 * Claude 型号不发这段指令：5.x 自带思考，Anthropic 的迁移指南要求删掉“把推理写进回答”
 * 的提示词，否则请求可能被以 reasoning_extraction 类别拒答。
 */
export function thinkingProtocolFor(modelId: string): string {
  return familyOf(modelId) === "claude" ? "" : THINKING_PROTOCOL;
}
