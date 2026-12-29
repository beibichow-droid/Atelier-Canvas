import React from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export interface BlocksGenerationOverlayProps {
    label?: string;
    /** 0–100；有值时显示百分比 */
    progress?: number | null;
    isDark?: boolean;
    hasUnderlyingContent?: boolean;
    onCancel?: (e: React.MouseEvent) => void;
    className?: string;
}

const ACCENT = '#D97757';
const STEP = 18; // 槽位间距 px
const CYCLE_S = 2.4; // 一轮 = 三拍，每拍最左边的积木翻跟头跳到最右边，另外两块左移一格

// 全局只注入一次；每块积木只有一条 transform 动画，走合成层，没有 JS 定时器
const STYLE_ID = 'bko-style';
if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
    const el = document.createElement('style');
    el.id = STYLE_ID;
    const ease = 'animation-timing-function:cubic-bezier(.45,0,.25,1)';
    el.textContent =
        '@keyframes bko-move{' +
        `0%{transform:translate(0,0) rotate(0);${ease}}` +
        `15%{transform:translate(${STEP}px,-15px) rotate(calc(var(--r) / 2))}` +
        `28%{transform:translate(${STEP * 2}px,0) rotate(var(--r)) scale(1.12,.82)}` +
        `33.33%{transform:translate(${STEP * 2}px,0) rotate(var(--r));${ease}}` +
        `52%,66.66%{transform:translate(${STEP}px,0) rotate(var(--r));${ease}}` +
        `85%,100%{transform:translate(0,0) rotate(var(--r))}` +
        '}' +
        `.bko-b{position:absolute;left:0;bottom:0;width:11px;height:11px;transform-origin:50% 50%;animation:bko-move ${CYCLE_S}s infinite;will-change:transform}` +
        '@media (prefers-reduced-motion:reduce){.bko-b{animation:none}}';
    document.head.appendChild(el);
}

/**
 * 「积木」生成动画：圆、方、三角三块积木轮流翻跟头排队，像在慢慢搭出结果。
 */
export const BlocksGenerationOverlay: React.FC<BlocksGenerationOverlayProps> = ({
    label = '生成中...',
    progress,
    isDark = true,
    hasUnderlyingContent = false,
    onCancel,
    className = '',
}) => {
    useUiLanguage();
    const pct =
        typeof progress === 'number' && Number.isFinite(progress)
            ? Math.min(100, Math.max(0, Math.round(progress)))
            : null;
    const ink = isDark ? '#e8e4dc' : '#3d3929';
    const mute = isDark ? '#7a756c' : '#a39e93';

    // 旋转角取整圈/半圈，绕中心转，落地后外形和位置不变；负延迟让三块错开一拍
    const blocks = [
        { r: '360deg', delay: 0, node: <span className="block h-full w-full rounded-full" style={{ background: ACCENT }} /> },
        { r: '180deg', delay: -(CYCLE_S * 2) / 3, node: <span className="block h-full w-full rounded-[2px]" style={{ background: ink }} /> },
        {
            r: '360deg',
            delay: -CYCLE_S / 3,
            node: (
                <svg width="11" height="11" viewBox="0 0 12 12" className="block">
                    <path d="M6 1.2 11.2 10.4H0.8Z" fill={mute} strokeLinejoin="round" stroke={mute} strokeWidth="1.2" />
                </svg>
            ),
        },
    ];

    return (
        <div
            className={`absolute inset-0 z-0 flex items-center justify-center ${className}`}
            aria-live="polite"
            aria-busy
        >
            {!hasUnderlyingContent ? (
                <div
                    className={`absolute inset-0 ${isDark ? 'bg-[#1f1e1d]' : 'bg-[#f5f4ef]'}`}
                    aria-hidden
                />
            ) : null}
            <div
                className={`relative z-10 flex flex-col items-center gap-3 ${
                    onCancel ? 'pointer-events-auto' : 'pointer-events-none'
                }`}
            >
                <div className="relative" style={{ width: STEP * 2 + 11, height: 30 }} aria-hidden>
                    {blocks.map((b, i) => (
                        <span
                            key={i}
                            className="bko-b"
                            style={{ ['--r' as string]: b.r, animationDelay: `${b.delay}s` } as React.CSSProperties}
                        >
                            {b.node}
                        </span>
                    ))}
                    <span
                        className="absolute -bottom-[3px] left-0 right-0 h-px"
                        style={{ background: isDark ? 'rgba(232,228,220,.14)' : 'rgba(61,57,41,.14)' }}
                    />
                </div>
                <div className="flex items-center gap-2 text-[11px] tracking-[0.08em] whitespace-nowrap">
                    <span style={{ color: mute }}>{tUi(label)}</span>
                    {pct != null ? (
                        <span className="tabular-nums" style={{ color: ACCENT }}>
                            {pct}%
                        </span>
                    ) : null}
                    {onCancel ? (
                        <button
                            type="button"
                            className="transition-opacity opacity-70 hover:opacity-100"
                            style={{ color: ink }}
                            onClick={(e) => {
                                e.stopPropagation();
                                onCancel(e);
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                        >
                            {tUi("取消")}</button>
                    ) : null}
                </div>
            </div>
        </div>
    );
};
