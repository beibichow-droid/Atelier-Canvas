import React from 'react';

/** 专业摄像机 + 三脚架（线框；路径占满 viewBox，与 Lucide 18px 图标视觉一致） */
export const DirectorTripodCameraIcon: React.FC<{
    size?: number;
    className?: string;
    strokeWidth?: number;
}> = ({ size = 24, className = '', strokeWidth = 2 }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-hidden
    >
        <path d="M3.5 21h17" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" />
        <path
            d="M12 21v-3.5M8 21l2-4.5M16 21l-2-4.5"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
        />
        <rect x="4.5" y="7" width="14.5" height="8.5" rx="1.25" stroke="currentColor" strokeWidth={strokeWidth} />
        <path
            d="M8 7V5.25h8V7"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
        />
        <circle cx="11.75" cy="11.25" r="2.5" stroke="currentColor" strokeWidth={strokeWidth} />
        <path
            d="M16.25 9.75h2.75l1.35 1.85v3.2l-1.35 1.85h-2.75"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
        />
    </svg>
);
