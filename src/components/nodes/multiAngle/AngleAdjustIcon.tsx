import React from "react";

interface AngleAdjustIconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

/**
 * qiaodomayi 式角度调整图标：线框立方体 + 右上角旋转箭头（替代 Camera）。
 */
export const AngleAdjustIcon: React.FC<AngleAdjustIconProps> = ({
  size = 18,
  className,
  strokeWidth = 1.75,
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden
  >
    {/* 等轴测线框立方体 */}
    <path d="M4.5 9.5 12 5.5l7.5 4v8L12 21.5l-7.5-4v-8Z" />
    <path d="M4.5 9.5 12 13.5 19.5 9.5" />
    <path d="M12 13.5V21.5" />
    {/* 右上角顺时针旋转弧箭头 */}
    <path d="M13.8 3.6c1.7.15 3.2 1.15 3.95 2.7" />
    <path d="m16.55 4.55 1.35 2.05-2.2.55" />
  </svg>
);
