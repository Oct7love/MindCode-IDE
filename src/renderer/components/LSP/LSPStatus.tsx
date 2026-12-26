/**
 * LSP 状态指示器
 * 一个状态圆点（语言名就在它左边，不再重复）；悬停时列出语言服务提供的能力。
 */

import React, { useState, useEffect } from "react";
import { lspClients } from "../../services/lspProviders";
import type { LSPClientState, ServerCapabilities } from "../../../core/lsp/types";
import { McIcons } from "../McIcons";
import "./LSPStatus.css";

interface LSPStatusProps {
  currentLanguage?: string;
}

const STATE_TEXT: Record<LSPClientState, string> = {
  running: "语言服务运行中",
  starting: "语言服务启动中…",
  error: "语言服务出错",
  stopped: "语言服务未启动",
};

const CAPABILITIES: { key: keyof ServerCapabilities; label: string }[] = [
  { key: "completionProvider", label: "补全" },
  { key: "hoverProvider", label: "悬停提示" },
  { key: "definitionProvider", label: "跳转到定义" },
  { key: "referencesProvider", label: "查找引用" },
  { key: "documentSymbolProvider", label: "文档符号" },
  { key: "documentFormattingProvider", label: "格式化" },
];

export const LSPStatus: React.FC<LSPStatusProps> = ({ currentLanguage = "typescript" }) => {
  const [state, setState] = useState<LSPClientState>("stopped");
  const [capabilities, setCapabilities] = useState<ServerCapabilities | null>(null);
  const [hover, setHover] = useState(false);

  useEffect(() => {
    // 获取客户端状态
    const client = lspClients.get(currentLanguage);
    if (client) {
      setState(client.getState());
      const info = client.getInfo();
      setCapabilities(info.capabilities ?? null);
    } else {
      setState("stopped");
      setCapabilities(null);
    }

    // 定期更新状态
    const interval = setInterval(() => {
      const client = lspClients.get(currentLanguage);
      if (client) {
        setState(client.getState());
        const info = client.getInfo();
        setCapabilities(info.capabilities ?? null);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [currentLanguage]);

  return (
    <div
      className="lsp-status"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <span
        className={`lsp-status-dot lsp-status-dot--${state}`}
        role="img"
        aria-label={STATE_TEXT[state]}
        title={STATE_TEXT[state]}
      />

      {hover && state === "running" && (
        <div className="lsp-status-tooltip">
          <div className="lsp-tooltip-title">语言服务能力</div>
          <div className="lsp-tooltip-capabilities">
            {CAPABILITIES.map(({ key, label }) => {
              const supported = Boolean(capabilities?.[key]);
              return (
                <div key={key} className={supported ? "cap-active" : "cap-inactive"}>
                  {supported ? <McIcons.Check size={12} /> : <McIcons.Close size={12} />}
                  <span>{label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
