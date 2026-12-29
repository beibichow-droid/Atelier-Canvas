import React from 'react';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';

export interface ViewfinderGenerationOverlayProps {
    label?: string;
    /** 0–100；有值时显示百分比 */
    progress?: number | null;
    isDark?: boolean;
    hasUnderlyingContent?: boolean;
    onCancel?: (e: React.MouseEvent) => void;
    className?: string;
}

const ACCENT = '#D97757';

// 全局只注入一次；四角取景框只做 translate 呼吸，中心对焦框只做 scale/opacity，全部走合成层
const STYLE_ID = 'vfo-style';
if (typeof document !== 'undefined' && !document.getElementById(STYLE_ID)) {
    const el = document.createElement('style');
    el.id = STYLE_ID;
    el.textContent =
        // 取景框：四角同步向内收 4px 再放开
        '@keyframes vfo-frame{0%,100%{transform:translate(0,0)}50%{transform:translate(var(--fx),var(--fy))}}' +
        '.vfo-corner{position:absolute;width:14px;height:14px;animation:vfo-frame 3.2s ease-in-out infinite;will-change:transform}' +
        // 对焦框：放大虚焦 → 收紧过头 → 回弹锁定 → 停留，循环
        '@keyframes vfo-focus{0%{transform:scale(1.35);opacity:0}18%{opacity:.9}34%{transform:scale(.88);opacity:1}46%{transform:scale(1.04)}56%,88%{transform:scale(1);opacity:1}100%{transform:scale(1);opacity:0}}' +
        '.vfo-reticle{animation:vfo-focus 2.6s cubic-bezier(.3,.7,.4,1) infinite;will-change:transform,opacity}' +
        // 锁定时中心点亮一下
        '@keyframes vfo-dot{0%,50%{opacity:.25}58%,86%{opacity:1}100%{opacity:.25}}' +
        '.vfo-dot{animation:vfo-dot 2.6s linear infinite}' +
        '@media (prefers-reduced-motion:reduce){.vfo-corner,.vfo-reticle,.vfo-dot{animation:none;opacity:1}}';
    document.head.appendChild(el);
}

// 四个角：位置 + 显示哪两条边 + 呼吸时朝内的方向
const CORNERS = [
    { pos: 'left-3.5 top-3.5', edge: 'border-l border-t', fx: '4px', fy: '4px' },
    { pos: 'right-3.5 top-3.5', edge: 'border-r border-t', fx: '-4px', fy: '4px' },
    { pos: 'left-3.5 bottom-3.5', edge: 'border-l border-b', fx: '4px', fy: '-4px' },
    { pos: 'right-3.5 bottom-3.5', edge: 'border-r border-b', fx: '-4px', fy: '-4px' },
];

// 对焦框的四个小角
const TICKS = [
    'left-0 top-0 border-l-[1.5px] border-t-[1.5px]',
    'right-0 top-0 border-r-[1.5px] border-t-[1.5px]',
    'left-0 bottom-0 border-l-[1.5px] border-b-[1.5px]',
    'right-0 bottom-0 border-r-[1.5px] border-b-[1.5px]',
];

/**
 * 「取景」生成动画：节点变成相机取景器，四角轻轻呼吸，中心对焦框反复对焦锁定。
 */
export const ViewfinderGenerationOverlay: React.FC<ViewfinderGenerationOverlayProps> = ({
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
    const frame = isDark ? 'rgba(232,228,220,.32)' : 'rgba(61,57,41,.3)';

    return (
        <div
            className={`absolute inset-0 z-0 ${className}`}
            aria-live="polite"
            aria-busy
        >
            {!hasUnderlyingContent ? (
                <div
                    className={`absolute inset-0 ${isDark ? 'bg-[#1f1e1d]' : 'bg-[#f5f4ef]'}`}
                    aria-hidden
                />
            ) : null}
            {CORNERS.map((c) => (
                <span
                    key={c.pos}
                    className={`vfo-corner ${c.pos} ${c.edge}`}
                    style={{ borderColor: frame, ['--fx' as string]: c.fx, ['--fy' as string]: c.fy } as React.CSSProperties}
                    aria-hidden
                />
            ))}
            <div className="absolute inset-0 flex items-center justify-center">
                <div
                    className={`relative z-10 flex flex-col items-center gap-3 ${
                        onCancel ? 'pointer-events-auto' : 'pointer-events-none'
                    }`}
                >
                    <span className="relative flex h-7 w-7 items-center justify-center" aria-hidden>
                        <span className="vfo-reticle absolute inset-0">
                            {TICKS.map((t) => (
                                <span key={t} className={`absolute h-2 w-2 ${t}`} style={{ borderColor: ACCENT }} />
                            ))}
                        </span>
                        <span className="vfo-dot h-[3px] w-[3px] rounded-full" style={{ background: ACCENT }} />
                    </span>
                    <div className="flex items-center gap-2 text-[11px] tracking-[0.14em] whitespace-nowrap">
                        <span style={{ color: ink }}>{tUi(label.replace(/(\.\.\.|…)$/, ''))}</span>
                        {pct != null ? (
                            <span className="tabular-nums tracking-normal" style={{ color: ACCENT }}>
                                {pct}%
                            </span>
                        ) : null}
                        {onCancel ? (
                            <>
                                <span style={{ color: mute }} aria-hidden>·</span>
                                <button
                                    type="button"
                                    className="transition-opacity opacity-80 hover:opacity-100"
                                    style={{ color: mute }}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onCancel(e);
                                    }}
                                    onPointerDown={(e) => e.stopPropagation()}
                                >
                                    {tUi("取消")}</button>
                            </>
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
};
