import React from "react";
import type { ModelFamily } from "@shared/models/catalog";

interface ModelGlyphProps {
  family: ModelFamily;
  size?: number;
}

/**
 * 模型家族的标记：抽象几何形，不使用任何厂商的商标图形。
 * claude 是圆内接菱形，gpt 是同心双环。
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
    ) : (
      <circle cx="12" cy="12" r="3.5" />
    )}
  </svg>
);
