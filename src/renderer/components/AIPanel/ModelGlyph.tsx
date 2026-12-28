import React from "react";
import type { ModelFamily } from "@shared/models/catalog";

interface ModelGlyphProps {
  family: ModelFamily;
  size?: number;
}

/**
 * 模型家族的标记：抽象几何形，不使用任何厂商的商标图形。
 * Claude 菱形、GPT 双环、DeepSeek 波浪、Gemini 四角星。
 */
export const ModelGlyph: React.FC<ModelGlyphProps> = ({ family, size = 14 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.55}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    data-family={family}
  >
    <circle cx="12" cy="12" r="8.25" />
    {family === "claude" ? (
      <path d="M12 6.75L17.25 12 12 17.25 6.75 12z" />
    ) : family === "deepseek" ? (
      <path d="M6.75 12q2.625-5 5.25 0t5.25 0" />
    ) : family === "gemini" ? (
      <path d="M12 6Q12.7 11.3 18 12Q12.7 12.7 12 18Q11.3 12.7 6 12Q11.3 11.3 12 6Z" />
    ) : (
      <circle cx="12" cy="12" r="3.5" />
    )}
  </svg>
);
