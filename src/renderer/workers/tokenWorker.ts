/**
 * Token 计算 Web Worker
 * 异步计算 token 数量，避免阻塞 UI
 */

// Worker 消息类型
interface TokenRequest {
  id: number;
  text: string;
  model?: string;
}
interface TokenResponse {
  id: number;
  count: number;
  error?: string;
}

// 简单的 token 估算（用于 Worker 环境）
function estimateTokens(text: string, _model?: string): number {
  const chineseChars = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const otherChars = text.length - chineseChars;
  return Math.ceil(chineseChars / 1.5 + otherChars / 4);
}

// Worker 消息处理
self.onmessage = (e: MessageEvent<TokenRequest>) => {
  const { id, text, model } = e.data;
  try {
    const count = estimateTokens(text, model);
    self.postMessage({ id, count } as TokenResponse);
  } catch (error: unknown) {
    self.postMessage({
      id,
      count: 0,
      error: error instanceof Error ? error.message : String(error),
    } as TokenResponse);
  }
};

export {}; // 标记为模块
