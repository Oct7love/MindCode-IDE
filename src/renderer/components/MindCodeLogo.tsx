/**
 * MindCode 标识：深色圆角底块上的一笔几何 M，左半浅色、右半品牌靛蓝。
 * 纯矢量、无滤镜与渐变，16px 到 38px 都清晰。颜色是品牌色，不随主题变化。
 */
import React from "react";

interface MindCodeLogoProps {
  size?: number;
  className?: string;
}

export const MindCodeLogo: React.FC<MindCodeLogoProps> = ({ size = 18, className }) => (
  <svg
    className={className}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    role="img"
    aria-label="MindCode"
  >
    <rect
      x="1.5"
      y="1.5"
      width="21"
      height="21"
      rx="5.5"
      fill="#161924"
      stroke="rgba(124,134,255,0.38)"
    />
    <path
      d="M6.75 16.75V7.5L12 13.25"
      stroke="#ECEEF4"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M12 13.25 17.25 7.5v9.25"
      stroke="#7C86FF"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export default MindCodeLogo;
