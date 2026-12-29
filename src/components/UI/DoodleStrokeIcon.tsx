import React, { memo } from 'react';

/**
 * 涂鸦 / 手绘工具：粗细变化的笔触轮廓（左细—中粗—右略收尖），填充 currentColor
 * 用闭合包络近似圆笔压感，非均匀描边。
 */
export const DoodleStrokeIcon: React.FC<{ size?: number; className?: string }> = memo(({ size = 18, className }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className ?? 'shrink-0'}
        aria-hidden
    >
        <path
            fill="currentColor"
            d="M3.05 9.32 Q11.5 5.4 20.08 13.92 L20.52 15.98 Q11.95 11.22 3.4 10.46 Z"
        />
    </svg>
));

DoodleStrokeIcon.displayName = 'DoodleStrokeIcon';
